package com.billiard.manage;

import com.billiard.manage.common.Store;
import com.billiard.manage.booking.BookingService;
import com.billiard.manage.consumption.OrderService;
import com.fasterxml.jackson.databind.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.*;
import org.springframework.context.annotation.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

@SpringBootTest
@AutoConfigureMockMvc(printOnlyOnFailure = false, print = org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint.NONE)
@ActiveProfiles("test")
class StoreFlowTest {
    @org.springframework.test.context.DynamicPropertySource
    static void properties(org.springframework.test.context.DynamicPropertyRegistry registry) {
        var staff = Store.id();
        var admin = Store.id();
        registry.add("app.staff-password", () -> staff);
        registry.add("app.admin-password", () -> admin);
    }

    @TestConfiguration
    static class TimeConfig {
        @Bean @Primary
        TestClock controlled() { return new TestClock(); }
    }

    static class TestClock extends Clock {
        private volatile LocalDateTime time;
        public ZoneId getZone() { return ZoneId.of("Asia/Shanghai"); }
        public Clock withZone(ZoneId zone) { return Clock.fixed(instant(), zone); }
        public Instant instant() { return time.atZone(getZone()).toInstant(); }
        void set(String value) { time = LocalDateTime.parse("2026-12-28T" + value); }
        void advance(int minutes) { time = time.plusMinutes(minutes); }
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired TestClock clock;
    @Autowired Store store;
    @Autowired BookingService bookings;
    @Autowired OrderService orders;
    @Value("${app.staff-password}") String staffPassword;
    @Value("${app.admin-password}") String adminPassword;

    private String staff, boss, first, second;
    private static final String CLOCK_IN = "/staff/attendance/clock-in";
    private static final String CLOSE_DAY = "/staff/business-days/close-and-clock-out";
    private static final String RESERVE = "/customer/reservations";
    private static final String QUEUE = "/staff/reservations/";
    private static final String ORDER = "/staff/consumptions/";
    private static final Map<String, Boolean> CONFIRM = Map.of("lightsOff", true, "allTablesCleared", true, "noTablesInUse", true);

    @BeforeEach
    void prepare() throws Exception {
        clock.set("10:00");
        boolean isolated = Boolean.TRUE.equals(db.execute((org.springframework.jdbc.core.ConnectionCallback<Boolean>) c ->
                c.getMetaData().getURL().startsWith("jdbc:h2:mem:star") ||
                "rising_star_ephemeral_test".equals(c.getCatalog())));
        assertThat(isolated).as("Only use the disposable test schema").isTrue();
        for (String table : List.of("command_receipt","audit_log","table_occupancy","consumption_order","refund_order",
                "payment_order","booking","attendance_record","business_day","customer")) {
            db.update("DELETE FROM " + table);
        }
        db.update("UPDATE store_config SET deposit_amount=20");
        db.update("UPDATE billiard_table SET reservation_paused=FALSE");
        staff = post("", "/auth/login", Map.of("username","staff01","password",staffPassword)).get("accessToken").asText();
        boss = post("", "/auth/login", Map.of("username","admin01","password",adminPassword)).get("accessToken").asText();
        first = post("", "/auth/wx-login", Map.of("code","1234")).get("accessToken").asText();
        second = post("", "/auth/wx-login", Map.of("code","5678")).get("accessToken").asText();
    }

    private JsonNode call(String token, String method, String path, Object body, int status, String key) throws Exception {
        var req = request(HttpMethod.valueOf(method), "/api/v1" + path).contentType(MediaType.APPLICATION_JSON)
                .header("Idempotency-Key", key).content(json.writeValueAsBytes(body));
        if (!token.isBlank()) req.header("Authorization", "Bearer " + token);
        var res = mvc.perform(req).andReturn().getResponse();
        var data = json.readTree(res.getContentAsByteArray());
        assertThat(res.getStatus()).as("%s %s %s", method, path, data).isEqualTo(status);
        return status == 200 ? data.get("data") : data.get("code");
    }

    private JsonNode call(String token, String method, String path, Object body, int status) throws Exception {
        return call(token, method, path, body, status, Store.id());
    }

    private JsonNode post(String token, String path, Object body) throws Exception {
        return call(token, "POST", path, body, 200);
    }

    private JsonNode get(String token, String path) throws Exception {
        return call(token, "GET", path, Map.of(), 200);
    }

    private JsonNode reserve(String actor, String table) throws Exception {
        return post(actor, RESERVE, Map.of("tableId", table));
    }

    private JsonNode pay(String actor, JsonNode b) throws Exception {
        return post(actor, "/dev/payments/" + b.get("paymentNo").asText() + "/simulate-success", Map.of());
    }

    private void tick() {
        store.maintenance(() -> {
            bookings.expire();
            orders.expire();
        });
    }

    @Test
    void validBookingSurvivesPauseAndInvalidGroupArrivalRollsBack() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var booking = pay(first,reserve(first,"1"));
        String id = booking.get("bookingId").asText();
        post(staff,"/staff/tables/1/pause",Map.of());
        assertThat(get(first,"/customer/tables").get("items").get(1).get("canReserve").asBoolean()).isFalse();
        call(staff,"POST",QUEUE+id+"/open-session",Map.of("tableId","1","type","GROUP","oldSystemOpened",true),422);
        assertThat(get(first,RESERVE+"/"+id).get("status").asText()).isEqualTo("ACTIVE");
        assertThat(get(staff,"/staff/tables").get("items").get(0).get("refId").asText()).isEqualTo(id);
        post(first,RESERVE+"/"+id+"/cancel",Map.of());
        call(second,"POST",RESERVE,Map.of("tableId","1"),409);
        post(staff,"/staff/tables/1/resume",Map.of());
        reserve(second,"1");
    }

    @Test
    void sameAccountCannotWinTwoTablesAndClosedDayRejectsLateRefund() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var a = reserve(first,"1");
        var b = reserve(first,"2");
        pay(first,a);
        assertThat(pay(first,b).get("status").asText()).isEqualTo("PAY_CONFLICT");
        clock.advance(30);
        tick();
        String path = QUEUE+a.get("bookingId").asText();
        var arrival = post(staff,path+"/open-session",Map.of("tableId","1","type","REGULAR"));
        String order = ORDER+arrival.get("consumptionOrderId").asText();
        post(staff,order+"/close",Map.of("actualAmount","100"));
        call(staff,"PATCH",order+"/amount",Map.of("field","actualAmount","amount","90","reason","录错"),200);
        post(staff,CLOSE_DAY,CONFIRM);
        call(staff,"POST",path+"/refund-deposit",Map.of(),409);
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("90.00");
    }

    @Test
    void rotationRejectsConsumedCredentials() throws Exception {
        var login = post("", "/auth/wx-login", Map.of("code", "5467"));
        var old = Map.of("refreshToken", login.get("refreshToken").asText());
        var fresh = post("", "/auth/refresh", old);
        assertThat(fresh.get("refreshToken")).isNotEqualTo(login.get("refreshToken"));
        call("", "POST", "/auth/refresh", old, 401);
    }

    @Test
    void midnightCutsBookingsButDoesNotCloseSessions() throws Exception {
        call(first, "POST", RESERVE, Map.of("tableId","1"),409);
        post(staff, CLOCK_IN, Map.of());
        clock.set("23:50");
        var b = pay(first, reserve(first,"1"));
        assertThat(b.get("expiresAt").asText()).isEqualTo("2026-12-29T00:00:00+08:00");
        var order = post(staff, ORDER+"regular", Map.of("tableId","2"));
        clock.advance(10);
        tick();
        assertThat(get(first, RESERVE+"/"+b.get("bookingId").asText()).get("status").asText()).isEqualTo("TIMED_OUT");
        call(first, "POST", RESERVE, Map.of("tableId","1"),409);
        call(staff, "POST", CLOSE_DAY, CONFIRM,409);
        String close = ORDER+order.get("id").asText()+"/close";
        assertThat(call(staff,"POST",close,Map.of(),422).asText()).isEqualTo("AMOUNT_REQUIRED");
        post(staff, close, Map.of("actualAmount","125.50"));
        post(staff,CLOSE_DAY,CONFIRM);
        var summary = get(boss,"/admin/overview");
        assertThat(summary.get("totalActual").asText()).isEqualTo("125.50");
        assertThat(summary.get("businessDayId")).isEqualTo(order.get("businessDayId"));
    }

    @Test
    void concurrentPaymentsHaveOneWinnerAndOneRefund() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var a = reserve(first,"1");
        var b = reserve(second,"1");
        var barrier = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var one = pool.submit(() -> { barrier.await(); return pay(first,a); });
            var two = pool.submit(() -> { barrier.await(); return pay(second,b); });
            var results = List.of(one.get(10, TimeUnit.SECONDS),two.get(10, TimeUnit.SECONDS));
            assertThat(results).extracting(r -> r.get("status").asText()).containsExactlyInAnyOrder("ACTIVE","PAY_CONFLICT");
        }
        pay(first,a);
        pay(second,b);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order",Integer.class)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM table_occupancy",Integer.class)).isEqualTo(1);
        call(staff,"POST",CLOSE_DAY,CONFIRM,409);
    }

    @Test
    void privacyAuthorizationAndSuccessfulArrival() throws Exception {
        call(boss,"POST",ORDER+"regular",Map.of("tableId","1"),403);
        call(staff,"GET","/admin/overview",Map.of(),403);
        call("","GET","/staff/tables",Map.of(),401);
        post(staff,CLOCK_IN,Map.of());
        var booking = pay(first,reserve(first,"1"));
        String id = booking.get("bookingId").asText();
        call(second,"GET",RESERVE+"/"+id,Map.of(),404);
        call(first,"POST",RESERVE,Map.of("tableId","2"),409);
        assertThat(get(staff, "/staff/reservations").toString()).contains("100****1234").doesNotContain("10000001234");
        assertThat(get(staff, QUEUE+id+"/phone").get("phone").asText()).isEqualTo("10000001234");
        var open = Map.of("tableId","1","type","REGULAR");
        var arrival = post(staff,QUEUE+id+"/open-session",open);
        assertThat(arrival.get("refundStatus").asText()).isEqualTo("SUCCESS");
        call(staff,"POST",QUEUE+id+"/open-session",open,409);
        post(staff,ORDER+arrival.get("consumptionOrderId").asText()+"/close",Map.of("actualAmount","0"));
        call(staff,"POST",CLOSE_DAY,Map.of(),422);
        post(staff,CLOSE_DAY,CONFIRM);
    }

    @Test
    void lateRefundRequiresSeparateActionAndManualCorrection() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var booking = pay(first,reserve(first,"1"));
        String path = QUEUE+booking.get("bookingId").asText();
        clock.advance(31);
        tick();
        post(staff,path+"/deposit-revenue",Map.of("amount","20"));
        var other = pay(second,reserve(second,"1"));
        var open = Map.of("tableId","1","type","REGULAR");
        call(staff,"POST",path+"/open-session",open,409);
        post(second,RESERVE+"/"+other.get("bookingId").asText()+"/cancel",Map.of());
        var arrival = post(staff,path+"/open-session",open);
        assertThat(arrival.get("refundStatus").isNull()).isTrue();
        post(staff,path+"/refund-deposit",Map.of());
        post(staff,path+"/refund-deposit",Map.of());
        assertThat(get(boss,"/admin/overview").get("pendingCorrections").asInt()).isEqualTo(1);
        post(staff,path+"/deposit-revenue",Map.of("amount","0"));
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("0.00");
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order",Integer.class)).isEqualTo(2);
    }

    @Test
    void groupFaceAndHistoricalActualAreIndependent() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var group = post(staff,ORDER+"group",Map.of("tableId","2","packageId","dy2","faceAmount","55","oldSystemOpened",true));
        String id = group.get("id").asText();
        assertThat(group.get("actualAmount").isNull()).isTrue();
        assertThat(get(boss,"/admin/overview").get("groupFace").asText()).isEqualTo("55.00");
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("0.00");
        clock.advance(125);
        tick();
        tick();
        post(staff,CLOSE_DAY,CONFIRM);
        call(staff,"PATCH",ORDER+id+"/amount",Map.of("amount","0","field","faceAmount","reason","更正"),409);
        String change = "/admin/consumptions/"+id+"/group-actual-amount";
        for (String amount : List.of("37","38.50")) call(boss,"PATCH",change,Map.of("actualAmount",amount),200);
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("38.50");
        assertThat(get(boss,"/admin/reports/tables").get(0).get("seconds").asLong()).isEqualTo(7200);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM audit_log WHERE action_type='GROUP_ACTUAL'",Integer.class)).isEqualTo(2);
    }

    @Test
    void paymentDeadlineConfigurationAndIdempotency() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        String key = Store.id();
        var a = call(first,"POST",RESERVE,Map.of("tableId","1"),200,key);
        assertThat(call(first,"POST",RESERVE,Map.of("tableId","1"),200,key)).isEqualTo(a);
        call(first,"POST",RESERVE,Map.of("tableId","2"),409,key);
        call(boss,"PUT","/admin/config/deposit",Map.of("amount","28"),200);
        assertThat(reserve(second,"1").get("depositAmount").asText()).isEqualTo("28.00");
        clock.advance(15);
        var late = pay(first,a);
        assertThat(late.get("depositAmount").asText()).isEqualTo("20.00");
        assertThat(late.get("status").asText()).isEqualTo("PAY_CONFLICT");
        assertThat(late.get("refundStatus").asText()).isEqualTo("SUCCESS");
        post(staff,CLOSE_DAY,CONFIRM);
    }
}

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

@SpringBootTest(properties = {"springdoc.api-docs.enabled=true", "springdoc.swagger-ui.enabled=true"})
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
    @Autowired com.billiard.manage.businessday.DayService days;
    @Autowired BookingService bookings;
    @Autowired OrderService orders;
    @Value("${app.staff-password}") String staffPassword;
    @Value("${app.admin-password}") String adminPassword;

    @Autowired com.billiard.manage.payment.RefundWorker refunds;
    private String staff, boss, first, second;
    private static final String CLOCK_IN = "/staff/attendance/clock-in";
    private static final String CLOSE_DAY = "/staff/business-days/close-and-clock-out";
    private static final String RESERVE = "/customer/reservations";
    private static final String QUEUE = "/staff/reservations/";
    private static final String ORDER = "/staff/consumptions/";
    private static final Map<String, Boolean> CONFIRM = Map.of("lightsOff", true, "allTablesCleared", true, "noTablesInUse", true);

    private org.springframework.web.socket.WebSocketSession counter;

    private void connectCounter() throws Exception {
        counter = CounterFixture.connection(post(staff, "/auth/ws-ticket", Map.of()).get("ticket").asText());
        socket.afterConnectionEstablished(counter);
    }

    @org.junit.jupiter.api.AfterEach
    void disconnectCounter() {
        if (counter != null) socket.afterConnectionClosed(counter, org.springframework.web.socket.CloseStatus.NORMAL);
    }

    @BeforeEach
    void prepare() throws Exception {
        clock.set("10:00");
        boolean isolated = Boolean.TRUE.equals(db.execute((org.springframework.jdbc.core.ConnectionCallback<Boolean>) c ->
                c.getMetaData().getURL().startsWith("jdbc:h2:mem:star") ||
                "rising_star_ephemeral_test".equals(c.getCatalog())));
        assertThat(isolated).as("Only use the disposable test schema").isTrue();
        db.update("DELETE FROM booking_appeal");
        db.update("DELETE FROM table_type_price");
        db.update("DELETE FROM table_transfer");
        db.update("DELETE FROM consumption_order WHERE source_group_id IS NOT NULL");
        for (String table : List.of("command_receipt","audit_log","table_occupancy","consumption_order","refund_order",
                "payment_order","booking","attendance_record","business_day","customer")) {
            db.update("DELETE FROM " + table);
        }
        db.update("DELETE FROM group_package WHERE id NOT IN ('dy2','mt3')");
        db.update("UPDATE store_config SET deposit_amount=20,refund_mode='SUCCESS'");
        db.update("DELETE FROM billiard_table WHERE code='TEST-12'");
        db.update("UPDATE billiard_table SET reservation_paused=FALSE,enabled=TRUE,maintenance=FALSE");
        prepareTokens();
        connectCounter();
    }

    private void prepareTokens() throws Exception {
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

    private void closeAtMidnight() throws Exception {
        var day = get(staff, "/staff/business-days/current").get("day");
        var midnight = LocalDate.parse(day.get("businessDate").asText()).plusDays(1).atStartOfDay();
        if (store.now().isBefore(midnight)) clock.time = midnight;
        post(staff,CLOSE_DAY,CONFIRM);
    }

    private void tick() {
        store.maintenance(() -> {
            days.rollover();
            bookings.expire();
            orders.expire();
        });
    }

    @Test
    void bookingRequiresLiveCounterAndDaytimeEvenWithAnOpenShift() throws Exception {
        clock.set("09:59:59");
        post(staff, CLOCK_IN, Map.of());
        var home = get(first, "/customer/home").get("store");
        assertThat(home.path("bookingHint").asText()).contains("致电");
        assertThat(home.path("counterOnline").asBoolean()).isTrue();
        assertThat(home.path("bookingWindowOpen").asBoolean()).isFalse();
        assertThat(call(first,"POST",RESERVE,Map.of("tableId","1"),409).asText()).isEqualTo("BUSINESS_DAY_NOT_OPEN");
        disconnectCounter();
        assertThat(get(first,"/customer/home").at("/store/bookingHint").asText()).contains("已打烊");
        clock.set("10:00");
        assertThat(get(first,"/customer/map").path("accepting").asBoolean()).isFalse();
        assertThat(call(first,"POST",RESERVE,Map.of("tableId","1"),409).asText()).isEqualTo("BUSINESS_DAY_NOT_OPEN");
        connectCounter();
        var pending = reserve(first,"1");
        disconnectCounter();
        var conflict = pay(first,pending);
        assertThat(conflict.path("status").asText()).isEqualTo("PAY_CONFLICT");
        assertThat(conflict.path("refundStatus").asText()).isEqualTo("SUCCESS");
        connectCounter();
        var active = pay(first,reserve(first,"1"));
        disconnectCounter();
        assertThat(get(first,RESERVE+"/"+active.path("bookingId").asText()).path("status").asText()).isEqualTo("ACTIVE");
    }

    @Test
    void groupConversionAtTenUsesNewDayEvenIfSchedulerWasLate() throws Exception {
        var day = post(staff,CLOCK_IN,Map.of()).path("id").asText();
        clock.advance(22*60);
        var group = openGroup("1","dy2");
        call(staff,"PATCH",ORDER+group.path("id").asText()+"/continuation",CONTINUE,200);
        clock.advance(121);
        tick();
        tick();
        assertThat(days.current().id()).isNotEqualTo(day);
        var live = get(staff,ORDER+"live").path("orders");
        assertThat(live.size()).isOne();
        assertThat(live.at("/0/startedAt")).isEqualTo(group.get("plannedEndAt"));
        assertThat(live.at("/0/businessDayId").asText()).isEqualTo(days.current().id());
        assertThat(live.at("/0/dailyNo").asInt()).isOne();
    }

    @Test
    void continuousShiftRollsExactlyOnceAndPreservesLiveOrdersAndDailyNumbers() throws Exception {
        var yesterday = post(staff, CLOCK_IN, Map.of()).path("id").asText();
        var original = post(staff,ORDER+"regular",Map.of("tableId","1"));
        var path = ORDER + original.path("id").asText();
        clock.advance(1439);
        tick();
        assertThat(days.current().id()).isEqualTo(yesterday);
        assertThat(get(first,"/customer/tables").path("accepting").asBoolean()).isFalse();
        clock.advance(1);
        tick();
        tick();
        var current = get(staff,"/staff/business-days/current");
        assertThat(current.path("onDuty").asBoolean()).isTrue();
        assertThat(current.at("/day/businessDate").asText()).isEqualTo("2026-12-29");
        assertThat(days.history()).hasSize(2);
        assertThat(days.byId(yesterday).closedAt()).isEqualTo(store.now());
        assertThat(days.attendance(yesterday).getFirst().clockOutAt()).isEqualTo(store.now());
        assertThat(days.attendance(days.current().id()).getFirst().clockInAt()).isEqualTo(store.now());
        assertThat(reserve(first,"3").path("dailyNo").asInt()).isOne();
        assertThat(post(staff,ORDER+"regular",Map.of("tableId","4")).path("dailyNo").asInt()).isOne();
        post(staff,path+"/transfer",Map.of("fromTableId","1","toTableId","2"));
        var live = get(staff,ORDER+"live");
        assertThat(live.path("orders").size()).isEqualTo(2);
        assertThat(live.at("/orders/0/startedAt")).isEqualTo(original.path("startedAt"));
        assertThat(live.at("/transfers/0/toTableId").asText()).isEqualTo("2");
        var closed = post(staff,path+"/close",Map.of("actualAmount","80"));
        assertThat(closed.path("businessDayId").asText()).isEqualTo(yesterday);
        assertThat(get(staff,ORDER+"live").path("orders").size()).isOne();
        assertThat(get(staff,"/staff/consumptions?businessDayId="+yesterday).at("/items/0/actualAmount").asText()).isEqualTo("80.00");
        assertThat(get(staff,"/staff/consumptions").path("total").asInt()).isOne();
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
        call(first,"POST",RESERVE,Map.of("tableId","2"),409);
        pay(first,a);
        clock.advance(30);
        tick();
        String path = QUEUE+a.get("bookingId").asText();
        var arrival = post(staff,path+"/open-session",Map.of("tableId","1","type","REGULAR"));
        String order = ORDER+arrival.get("consumptionOrderId").asText();
        post(staff,order+"/close",Map.of("actualAmount","100"));
        call(staff,"PATCH",order+"/amount",Map.of("field","actualAmount","amount","90","reason","录错"),200);
        closeAtMidnight();
        call(staff,"POST",path+"/refund-deposit",Map.of(),409);
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("110.00");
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
        closeAtMidnight();
        var summary = get(boss,"/admin/overview");
        assertThat(summary.get("totalActual").asText()).isEqualTo("145.50");
        assertThat(summary.get("businessDayId")).isEqualTo(order.get("businessDayId"));
    }

    @Test
    void concurrentPaymentHoldsHaveOneWinner() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var tokens = new java.util.ArrayList<String>();
        for (int i = 0; i < 50; i++) {
            tokens.add(post("", "/auth/wx-login", Map.of("code", Integer.toString(2000 + i))).get("accessToken").asText());
        }
        var barrier = new CyclicBarrier(tokens.size());
        var body = Map.of("tableId","1");
        try (var pool = Executors.newFixedThreadPool(tokens.size())) {
            var results = tokens.stream().map(token -> pool.submit(() -> {
                barrier.await(20, TimeUnit.SECONDS);
                return rawReserveStatus(token, body);
            })).toList();
            int winners = 0;
            for (var result : results) {
                int status = result.get(30, TimeUnit.SECONDS);
                assertThat(status).isIn(200,409);
                if (status == 200) winners++;
            }
            assertThat(winners).isOne();
        }
        assertThat(db.queryForObject("SELECT COUNT(*) FROM table_occupancy",Integer.class)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order",Integer.class)).isZero();
        assertThat(call(staff,"POST",CLOSE_DAY,CONFIRM,409).asText()).isEqualTo("BUSINESS_DAY_NOT_ENDED");
    }

    private int rawReserveStatus(String token, Object body) throws Exception {
        return mvc.perform(request(HttpMethod.POST,"/api/v1"+RESERVE)
                .contentType(MediaType.APPLICATION_JSON).header("Authorization","Bearer "+token)
                .header("Idempotency-Key",Store.id()).content(json.writeValueAsBytes(body)))
                .andReturn().getResponse().getStatus();
    }

    @Test
    void mahjongSharesBookingRulesAndSnapshotsOnlyTheConfirmedDeposit() throws Exception {
        String room = "/customer/tables/MJ";
        String config = "/admin/config/deposit";
        assertThat(get(first, room).path("state").asText()).isEqualTo("CLOSED");
        post(staff, CLOCK_IN, Map.of());
        call(staff, "PUT", config, Map.of("amount", "30"), 403);
        call(boss, "PUT", config, Map.of("amount", "0"), 422);
        call(boss, "PUT", config, Map.of("amount", "35.50"), 200);
        assertThat(get(first, "/customer/map").at("/store/depositAmount").asText()).isEqualTo("35.50");
        assertThat(get(first, "/customer/tables/01").path("depositAmount").asText()).isEqualTo("35.50");
        assertThat(call(first, "POST", RESERVE, Map.of("tableId", "MJ", "expectedDepositAmount", "20.00"), 409)
                .asText()).isEqualTo("DEPOSIT_CHANGED");
        assertThat(get(first, room).path("canReserve").asBoolean()).isTrue();
        var pending = post(first, RESERVE, Map.of("tableId", "MJ", "expectedDepositAmount", "35.50"));
        assertThat(pending.path("typeCode").asText()).isEqualTo("MAHJONG");
        assertThat(get(second, room).path("pendingPayment").asBoolean()).isTrue();
        call(second, "POST", RESERVE, Map.of("tableId", "MJ"), 409);
        call(first, "POST", RESERVE, Map.of("tableId", "1"), 409);
        call(staff, "POST", ORDER + "regular", Map.of("tableId", "MJ"), 409);
        call(boss, "PUT", config, Map.of("amount", "28"), 200);
        var active = pay(first, pending);
        assertThat(active.path("depositAmount").asText()).isEqualTo("35.50");
        assertThat(active.path("status").asText()).isEqualTo("ACTIVE");
        var id = active.get("bookingId").asText();
        var order = post(staff, QUEUE + id + "/open-session", Map.of("tableId", "MJ", "type", "REGULAR"));
        assertThat(order.path("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(db.queryForObject("SELECT amount FROM refund_order WHERE booking_id=?", String.class, id))
                .isEqualTo("35.50");
        assertThat(get(second, room).path("state").asText()).isEqualTo("OCCUPIED");
        post(staff, ORDER + order.path("consumptionOrderId").asText() + "/close", Map.of("actualAmount", "80"));
        assertThat(get(boss, "/admin/overview").path("totalActual").asText()).isEqualTo("80.00");
        assertThat(reserve(second, "MJ").get("depositAmount").asText()).isEqualTo("28.00");
        clock.advance(5);
        assertThat(get(second, room).path("state").asText()).isEqualTo("FREE");
    }

    @Test
    void mahjongGroupSessionUsesTheSameCountdownLedgerAndAvailabilitySwitches() throws Exception {
        post(staff, CLOCK_IN, Map.of());
        String path = "/admin/tables/MJ";
        call(boss, "PATCH", path, Map.of("code", "12"), 422);
        var booking = pay(first, reserve(first, "MJ"));
        var opened = post(staff, QUEUE + booking.path("bookingId").asText() + "/open-session",
                Map.of("tableId", "MJ", "type", "GROUP", "packageId", "dy2", "faceAmount", "55.00"));
        String id = opened.get("consumptionOrderId").asText();
        assertThat(get(second, "/customer/tables/MJ").path("occupiedUntilLabel").asText()).isEqualTo("12:00");
        call(boss, "PATCH", path, Map.of("enabled", false), 409);
        clock.advance(120);
        tick();
        assertThat(get(second, "/customer/tables/MJ").path("state").asText()).isEqualTo("FREE");
        call(boss, "PATCH", "/admin/consumptions/" + id + "/group-actual-amount", Map.of("actualAmount", "39"), 200);
        var report = get(boss, "/admin/reports/tables").get(0);
        assertThat(report.path("seconds").asInt()).isEqualTo(7200);
        assertThat(report.path("groupActual").asText()).isEqualTo("39.00");
        call(boss, "PATCH", path, Map.of("reservationPaused", true), 200);
        call(first, "POST", RESERVE, Map.of("tableId", "MJ"), 409);
        var walkIn = post(staff, ORDER + "group", Map.of("tableId", "MJ", "packageId", "mt3"));
        assertThat(walkIn.path("plannedMinutes").asInt()).isEqualTo(180);
        post(staff, ORDER + walkIn.get("id").asText() + "/close", Map.of());
        assertThat(get(first, "/customer/tables/MJ").path("state").asText()).isEqualTo("PAUSED");
    }

    @Test
    void customerPortalCounterAndOwnerShareOneLedger() throws Exception {
        var day = post(staff, CLOCK_IN, Map.of()).get("id").asText();
        var table = get(first, "/customer/tables/03");
        assertThat(table.path("canReserve").asBoolean()).isTrue();
        var pending = reserve(first, "03");
        var id = pending.get("bookingId").asText();
        assertThat(get(first, "/customer/home").at("/active/bookingId").asText()).isEqualTo(id);
        assertThat(get(second, "/customer/tables/03").path("pendingPayment").asBoolean()).isTrue();
        assertThat(get(boss, "/admin/reservations?businessDayId=" + day).at("/items/0/status").asText())
                .isEqualTo("WAIT_PAY");
        assertThat(pay(first, pending).path("status").asText()).isEqualTo("ACTIVE");
        assertThat(get(staff, "/staff/reservations?status=ACTIVE").at("/items/0/bookingId").asText()).isEqualTo(id);
        var opened = post(staff, QUEUE + id + "/open-session",
                Map.of("type", "REGULAR", "tableId", table.get("id").asText()));
        assertThat(get(first, RESERVE + "/" + id).path("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(get(second, "/customer/tables/03").path("state").asText()).isEqualTo("OCCUPIED");
        post(staff, ORDER + opened.get("consumptionOrderId").asText() + "/close", Map.of("actualAmount", "138.50"));
        assertThat(get(first, "/customer/tables/03").path("state").asText()).isEqualTo("FREE");
        assertThat(get(boss, "/admin/overview?businessDayId=" + day).path("totalActual").asText()).isEqualTo("138.50");
        assertThat(db.queryForObject("""
                SELECT COUNT(*) FROM booking b
                JOIN payment_order p ON p.booking_id=b.id
                JOIN refund_order r ON r.booking_id=b.id AND r.payment_no=p.payment_no
                JOIN consumption_order o ON o.booking_id=b.id AND o.business_day_id=b.business_day_id
                WHERE b.id=? AND b.status='FULFILLED' AND p.paid_at IS NOT NULL
                  AND p.amount=r.amount AND r.status='SUCCESS' AND o.actual_amount=138.50 AND o.ended_at IS NOT NULL
                """, Integer.class, id)).isOne();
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
        closeAtMidnight();
    }

    @Test
    void lateRefundRequiresSeparateActionAndAutomaticallyOffsetsRevenue() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var booking = pay(first,reserve(first,"1"));
        String path = QUEUE+booking.get("bookingId").asText();
        clock.advance(31);
        tick();
        assertThat(get(boss,"/admin/overview").get("depositRevenue").asText()).isEqualTo("20.00");
        var other = pay(second,reserve(second,"1"));
        var open = Map.of("tableId","1","type","REGULAR");
        call(staff,"POST",path+"/open-session",open,409);
        post(second,RESERVE+"/"+other.get("bookingId").asText()+"/cancel",Map.of());
        var arrival = post(staff,path+"/open-session",open);
        assertThat(arrival.get("refundStatus").isNull()).isTrue();
        post(staff,path+"/refund-deposit",Map.of());
        post(staff,path+"/refund-deposit",Map.of());
        assertThat(get(boss,"/admin/overview").get("pendingCorrections").asInt()).isZero();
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
        closeAtMidnight();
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
        assertThat(reserve(second,"2").get("depositAmount").asText()).isEqualTo("28.00");
        clock.advance(5);
        var late = pay(first,a);
        assertThat(late.get("depositAmount").asText()).isEqualTo("20.00");
        assertThat(late.get("status").asText()).isEqualTo("PAY_CONFLICT");
        assertThat(late.get("refundStatus").asText()).isEqualTo("SUCCESS");
        closeAtMidnight();
    }

    @Test
    void adminControlsAvailabilityIndependentlyOfOnlineReservations() throws Exception {
        String path = "/admin/tables/1";
        var pause = Map.of("reservationPaused", true);
        var disable = Map.of("enabled", false);
        call(staff, "PATCH", path, pause, 403);
        call(boss, "POST", "/staff/tables/1/pause", Map.of(), 403);
        call(boss, "PATCH", path, Map.of("canReserve", true), 400);
        var table = post(boss, "/admin/tables", Map.of("code","TEST-12","type","金腿",
                "mapX",10,"mapY",20,"reservationPaused",true));
        assertThat(table.get("reservationPaused").asBoolean()).isTrue();
        assertThat(table.get("status").asText()).isEqualTo("FREE");
        call(boss, "PATCH", path, pause, 200);
        assertThat(call(boss,"PATCH",path,disable,200).get("status").asText()).isEqualTo("DISABLED");
        post(staff,CLOCK_IN,Map.of());
        call(staff,"POST",ORDER+"regular",Map.of("tableId","1"),409);
        var enabled = call(boss,"PATCH",path,Map.of("enabled",true),200);
        assertThat(enabled.get("reservationPaused").asBoolean()).isTrue();
        assertThat(enabled.get("canReserve").asBoolean()).isFalse();
        assertThat(call(first,"POST",RESERVE,Map.of("tableId","1"),409).asText()).isEqualTo("TABLE_RESERVATION_PAUSED");
        var regular = post(staff,ORDER+"regular",Map.of("tableId","1"));
        assertThat(call(boss,"PATCH",path,disable,409).asText()).isEqualTo("TABLE_NOT_AVAILABLE");
        post(staff,ORDER+regular.get("id").asText()+"/close",Map.of("actualAmount","8"));
        var group = post(staff,ORDER+"group",Map.of("tableId","1","packageId","mt3","faceAmount","88","oldSystemOpened",true));
        call(boss,"PATCH",path,disable,409);
        post(staff,ORDER+group.get("id").asText()+"/close",Map.of());
        assertThat(call(boss,"PATCH",path,Map.of("reservationPaused",false),200).get("canReserve").asBoolean()).isTrue();
        var waiting = reserve(second,"1");
        assertThat(get(boss,"/admin/tables").get("items").get(0).get("pendingPayment").asBoolean()).isTrue();
        call(first,"POST",RESERVE,Map.of("tableId","1"),409);
        call(staff,"POST",ORDER+"regular",Map.of("tableId","1"),409);
        post(second,RESERVE+"/"+waiting.get("bookingId").asText()+"/cancel",Map.of());
        var active = pay(first,reserve(first,"1"));
        call(boss,"PATCH",path,Map.of("enabled",false,"reservationPaused",true),409);
        assertThat(get(boss,"/admin/tables").get("items").get(0).get("reservationPaused").asBoolean()).isFalse();
        assertThat(call(boss,"PATCH",path,pause,200).get("status").asText()).isEqualTo("RESERVED");
        var arrival = post(staff,QUEUE+active.get("bookingId").asText()+"/open-session",Map.of("tableId","1","type","REGULAR"));
        post(staff,ORDER+arrival.get("consumptionOrderId").asText()+"/close",Map.of("actualAmount","10"));
        assertThat(pay(second,waiting).get("status").asText()).isEqualTo("PAY_CONFLICT");
    }

    @Test
    void closedCorrectionsChangeOriginalDayOnlyAndReplayOnce() throws Exception {
        String day = post(staff,CLOCK_IN,Map.of()).get("id").asText();
        String id = post(staff,ORDER+"regular",Map.of("tableId","1")).get("id").asText();
        post(staff,ORDER+id+"/close",Map.of("actualAmount","90"));
        String path = "/admin/corrections";
        String filter = "?businessDayId="+day;
        var input = Map.of("businessDayId",day,"targetId",id,"field","actualAmount",
                "expectedAmount","90.00","amount","85.50","reason","核对收款单");
        call(staff,"POST",path,input,403);
        call(first,"GET",path+filter,Map.of(),403);
        assertThat(call(boss,"POST",path,input,409).asText()).isEqualTo("BUSINESS_DAY_NOT_CLOSED");
        closeAtMidnight();
        clock.advance(600);
        prepareTokens();
        String today = post(staff,CLOCK_IN,Map.of()).get("id").asText();
        var invalid = new HashMap<>(input);
        invalid.put("field","faceAmount");
        call(boss,"POST",path,invalid,422);
        invalid = new HashMap<>(input);
        invalid.put("reason"," ");
        call(boss,"POST",path,invalid,422);
        invalid = new HashMap<>(input);
        invalid.put("businessDayId",today);
        call(boss,"POST",path,invalid,409);
        String key = Store.id();
        var change = call(boss,"POST",path,input,200,key);
        assertThat(call(boss,"POST",path,input,200,key)).isEqualTo(change);
        assertThat(call(boss,"POST",path,input,409).asText()).isEqualTo("VERSION_CONFLICT");
        assertThat(change.get("actor").asText()).isEqualTo("admin01");
        assertThat(change.get("occurredAt").asText()).startsWith("2026-12-29");
        assertThat(change.get("oldAmount").asText()).isEqualTo("90.00");
        assertThat(change.get("newAmount").asText()).isEqualTo("85.50");
        assertThat(change.get("reason").asText()).isEqualTo("核对收款单");
        var history = get(boss,path+filter+"&targetId="+id);
        assertThat(history.get("total").asInt()).isOne();
        assertThat(history.get("items").get(0)).isEqualTo(change);
        assertThat(get(boss,path+"?businessDayId="+today).get("total").asInt()).isZero();
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("0.00");
        assertThat(get(boss,"/admin/overview"+filter).get("totalActual").asText()).isEqualTo("85.50");
        assertThat(get(boss,"/admin/reports/ledger"+filter).get("items").get(0).get("actualAmount").asText()).isEqualTo("85.50");
        assertThat(get(boss,"/admin/reports/tables"+filter).get(0).get("actualAmount").asText()).isEqualTo("85.50");
        assertThat(get(boss,"/admin/attendance"+filter).get(0).get("clockOutAt").isNull()).isFalse();
        assertThat(get(boss,"/admin/business-days").get("items").get(1).get("status").asText()).isEqualTo("CLOSED");
    }

    @Test
    void groupAndDepositAdjustmentsKeepChannelsAndAuditSeparate() throws Exception {
        String day = post(staff,CLOCK_IN,Map.of()).get("id").asText();
        String booking = pay(first,reserve(first,"1")).get("bookingId").asText();
        String group = post(staff,ORDER+"group",Map.of("tableId","2","packageId","dy2",
                "faceAmount","58","oldSystemOpened",true)).get("id").asText();
        clock.advance(31);
        tick();
        post(staff,QUEUE+booking+"/deposit-revenue",Map.of("amount","20"));
        var arrival = post(staff,QUEUE+booking+"/open-session",Map.of("tableId","1","type","REGULAR"));
        post(staff,QUEUE+booking+"/refund-deposit",Map.of());
        post(staff,ORDER+arrival.get("consumptionOrderId").asText()+"/close",Map.of("actualAmount","30"));
        post(staff,ORDER+group+"/close",Map.of());
        closeAtMidnight();
        // Simulate a pre-upgrade historical row whose manual revenue was not offset.
        db.update("UPDATE booking SET deposit_revenue=20 WHERE id=?",booking);
        String path = "/admin/corrections";
        var deposit = new HashMap<>(Map.of("businessDayId",day,"targetId",booking,"field","depositRevenue",
                "expectedAmount","20","amount","21","reason","通融退款"));
        call(boss,"POST",path,deposit,422);
        deposit.put("amount","10");
        assertThat(call(boss,"POST",path,deposit,422).asText()).isEqualTo("DEPOSIT_REFUNDED");
        deposit.put("amount","0");
        assertThat(post(boss,path,deposit).get("type").asText()).isEqualTo("DEPOSIT");
        assertThat(get(boss,"/admin/overview").get("pendingCorrections").asInt()).isZero();
        post(boss,path,Map.of("businessDayId",day,"targetId",group,"field","faceAmount",
                "expectedAmount","58","amount","60","reason","价格录错"));
        var actual = Map.of("businessDayId",day,"targetId",group,"field","actualAmount",
                "expectedAmount","0","amount","42","reason","补差价");
        call(boss,"POST",path,actual,422);
        call(boss,"PATCH","/admin/consumptions/"+group+"/group-actual-amount",Map.of("actualAmount","0"),200);
        post(boss,path,actual);
        var channels = get(boss,"/admin/reports/channels");
        assertThat(channels.get(0).get("key").asText()).isEqualTo("DEPOSIT");
        assertThat(channels.get(0).get("actualAmount").asText()).isEqualTo("0.00");
        assertThat(channels.get(1).get("key").asText()).isEqualTo("DOUYIN");
        assertThat(channels.get(1).get("faceAmount").asText()).isEqualTo("60.00");
        assertThat(channels.get(1).get("actualAmount").asText()).isEqualTo("42.00");
        assertThat(channels.get(2).get("key").asText()).isEqualTo("REGULAR");
        assertThat(get(boss,"/admin/reports/tables").get(0).get("orderCount").asInt()).isOne();
        assertThat(get(boss,path+"?businessDayId="+day+"&size=1").get("total").asInt()).isEqualTo(4);
        assertThat(get(boss,path+"?businessDayId="+day+"&targetId="+group).get("total").asInt()).isEqualTo(3);
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("72.00");
    }

    private static final String OFFERS = "/staff/group-packages";
    private static final Map<String, Boolean> CONTINUE = Map.of("continueAsRegular", true);

    private JsonNode openGroup(String table, String offer) throws Exception {
        return post(staff, ORDER+"group", Map.of("tableId",table,"packageId",offer));
    }

    @Test
    void missingPricesKeepTransferredRevenueVisibleWithoutInventingTableAmounts() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var order = post(staff,ORDER+"regular",Map.of("tableId","1"));
        String path = ORDER+order.get("id").asText();
        clock.advance(10);
        post(staff,path+"/transfer",Map.of("fromTableId","1","toTableId","2"));
        clock.advance(20);
        post(staff,path+"/close",Map.of("actualAmount","39.99"));
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("39.99");
        var byTable = get(boss,"/admin/reports/tables");
        assertThat(byTable.at("/0/seconds").asInt()).isEqualTo(600);
        assertThat(byTable.at("/1/seconds").asInt()).isEqualTo(1200);
        assertThat(byTable.at("/2/key").asText()).isEqualTo("UNALLOCATED");
        assertThat(byTable.at("/2/actualAmount").asText()).isEqualTo("39.99");
        call(staff,"PATCH",path+"/amount",Map.of("field","actualAmount","expectedAmount","41",
                "amount","45","reason","录入错误"),409);
    }

    @Test
    void maintenanceSearchAndFullDepositAreEnforcedAcrossClients() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        String path = "/staff/tables/1/maintenance";
        call(staff,"PATCH",path,Map.of("paused",true),200);
        call(first,"POST",RESERVE,Map.of("tableId","1"),409);
        call(staff,"POST",ORDER+"regular",Map.of("tableId","1"),409);
        assertThat(get(first,"/customer/map").at("/tables/0/canReserve").asBoolean()).isFalse();
        post(staff,"/staff/tables/1/pause",Map.of());
        call(staff,"PATCH",path,Map.of("paused",false),200);
        call(first,"POST",RESERVE,Map.of("tableId","1"),409);
        post(staff,"/staff/tables/1/resume",Map.of());
        var b = pay(first,reserve(first,"1"));
        call(staff,"PATCH",path,Map.of("paused",true),409);
        var filter = Map.of("status","CURRENT","period","2026-12","phone",b.get("phoneLast4").asText(),
                "tableId","1","page",1,"size",10);
        assertThat(post(staff,QUEUE+"search",filter).at("/items/0/bookingId")).isEqualTo(b.get("bookingId"));
        clock.advance(31);
        assertThat(post(staff,QUEUE+"search",filter).get("total").asInt()).isZero();
        assertThat(post(staff,QUEUE+"search",Map.of("period","2026-12-28","status","ALL","page",1,"size",10))
                .at("/items/0/status").asText()).isEqualTo("TIMED_OUT");
        call(staff,"POST",QUEUE+b.get("bookingId").asText()+"/deposit-revenue",Map.of("amount","10","reason","partial"),422);
        assertThat(get(boss,"/admin/overview").get("depositRevenue").asText()).isEqualTo("20.00");
        assertThat(get(boss,"/admin/reports/tables")).isEmpty();
    }

    @Test
    void voidReleasesOnlyTheCurrentTableAndPreservesTheBookingRefund() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        String booking = pay(first,reserve(first,"1")).get("bookingId").asText();
        String id = post(staff,QUEUE+booking+"/open-session",Map.of("tableId","1","type","REGULAR"))
                .get("consumptionOrderId").asText();
        String path = ORDER+id+"/void";
        call(staff,"POST",ORDER+id+"/transfer",Map.of("fromTableId","1","toTableId","MJ"),422);
        post(staff,ORDER+id+"/transfer",Map.of("fromTableId","1","toTableId","3"));
        call(staff,"POST",path,Map.of("tableId","1","reason","误开"),409);
        call(staff,"POST",path,Map.of("tableId","3","reason"," "),422);
        var action = Map.of("tableId","3","reason","误开");
        String key = Store.id();
        var result = call(staff,"POST",path,action,200,key);
        assertThat(result.get("status").asText()).isEqualTo("VOIDED");
        assertThat(call(staff,"POST",path,action,200,key)).isEqualTo(result);
        call(staff,"POST",ORDER+id+"/close",Map.of("actualAmount","10"),409);
        assertThat(get(first,RESERVE+"/"+booking).get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(get(boss,"/admin/overview").get("orderCount").asInt()).isZero();
        assertThat(get(boss,"/admin/reports/ledger").get("total").asInt()).isZero();
        post(staff,ORDER+"regular",Map.of("tableId","3"));
    }

    @Test
    void applicableTypeAndHourlyPriceUseImmutableSnapshots() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        String id = post(staff,"/staff/group-packages",Map.of("channel","MEITUAN","name","星牌","minutes",90,
                "faceAmount","49.00","applicableType","星牌斯诺克")).get("id").asText();
        call(staff,"POST",ORDER+"group",Map.of("tableId","MJ","packageId",id),422);
        String group = openGroup("1",id).get("id").asText();
        call(staff,"PATCH","/staff/group-packages/"+id,Map.of("applicableType","金腿"),200);
        call(staff,"POST",ORDER+group+"/transfer",Map.of("fromTableId","1","toTableId","4"),422);
        post(staff,ORDER+group+"/transfer",Map.of("fromTableId","1","toTableId","2"));
        post(staff,ORDER+group+"/void",Map.of("tableId","2","reason","选错套餐"));
        call(boss,"PATCH","/admin/consumptions/"+group+"/group-actual-amount",Map.of("actualAmount","45"),409);
        call(boss,"PUT","/admin/tables/1/hourly-rate",Map.of("amount","40"),200);
        call(boss,"PUT","/admin/tables/3/hourly-rate",Map.of("amount","20"),200);
        String key = post(staff,ORDER+"regular",Map.of("tableId","2")).get("id").asText();
        clock.advance(10);
        call(boss,"PUT","/admin/tables/2/hourly-rate",Map.of("amount","80"),200);
        post(staff,ORDER+key+"/transfer",Map.of("fromTableId","2","toTableId","3"));
        clock.advance(10);
        post(staff,ORDER+key+"/close",Map.of("actualAmount","10"));
        assertThat(get(boss,"/admin/reports/ledger?tableId=2").at("/items/0/actualAmount").asText()).isEqualTo("6.67");
        assertThat(get(boss,"/admin/reports/ledger?tableId=3").at("/items/0/actualAmount").asText()).isEqualTo("3.33");
        call(staff,"POST",ORDER+key+"/void",Map.of("tableId","3","reason","误开"),409);
    }

    @Test
    void transfersPreserveOneBillAndAttributeTimeToEachTable() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        call(boss,"PUT","/admin/tables/1/hourly-rate",Map.of("amount","40"),200);
        var booking = pay(first,reserve(first,"1"));
        String id = post(staff,QUEUE+booking.get("bookingId").asText()+"/open-session",
                Map.of("tableId","1","type","REGULAR")).get("consumptionOrderId").asText();
        var move = Map.of("fromTableId","1","toTableId","2");
        String path = ORDER+id+"/transfer";
        call(boss,"POST",path,move,403);
        call(staff,"PATCH",ORDER+id+"/continuation",CONTINUE,422);
        var other = pay(second,reserve(second,"2"));
        call(staff,"POST",path,move,409);
        post(second,RESERVE+"/"+other.get("bookingId").asText()+"/cancel",Map.of());
        call(boss,"PATCH","/admin/tables/2",Map.of("enabled",false),200);
        call(staff,"POST",path,move,409);
        call(boss,"PATCH","/admin/tables/2",Map.of("enabled",true,"reservationPaused",true),200);
        clock.advance(10);
        String key = Store.id();
        var result = call(staff,"POST",path,move,200,key);
        assertThat(call(staff,"POST",path,move,200,key)).isEqualTo(result);
        assertThat(result.get("bookingId")).isEqualTo(booking.get("bookingId"));
        assertThat(result.get("tableId").asText()).isEqualTo("2");
        call(staff,"POST",path,move,409);
        clock.advance(5);
        post(staff,path,Map.of("fromTableId","2","toTableId","1"));
        clock.advance(3);
        post(staff,ORDER+id+"/close",Map.of("actualAmount","25"));
        call(staff,"POST",path,move,409);
        var report = get(boss,"/admin/reports/tables");
        assertThat(report.get(0).get("seconds").asInt()).isEqualTo(780);
        assertThat(report.get(0).get("actualAmount").asText()).isEqualTo("18.06");
        assertThat(report.get(0).get("regularActual").asText()).isEqualTo("18.06");
        assertThat(report.get(1).get("actualAmount").asText()).isEqualTo("6.94");
        assertThat(report.get(0).get("groupActual").asText()).isEqualTo("0.00");
        assertThat(report.get(1).get("seconds").asInt()).isEqualTo(300);
        assertThat(report.get(1).get("orderCount").asInt()).isOne();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM table_transfer",Integer.class)).isEqualTo(2);
    }

    @Test
    void dailyNumbersArePermanentAndStaffCanReadClosedBusinessDays() throws Exception {
        var day = post(staff,CLOCK_IN,Map.of()).get("id").asText();
        var booked = pay(first,reserve(first,"1"));
        assertThat(booked.get("dailyNo").asInt()).isOne();
        post(first,RESERVE+"/"+booked.get("bookingId").asText()+"/cancel",Map.of());
        var secondBooking = reserve(first,"2");
        assertThat(secondBooking.get("dailyNo").asInt()).isEqualTo(2);
        var wrong = post(staff,ORDER+"regular",Map.of("tableId","3"));
        assertThat(wrong.get("dailyNo").asInt()).isOne();
        post(staff,ORDER+wrong.get("id").asText()+"/void",Map.of("tableId","3","reason","误开"));
        var valid = post(staff,ORDER+"regular",Map.of("tableId","3"));
        assertThat(valid.get("dailyNo").asInt()).isEqualTo(2);
        post(staff,ORDER+valid.get("id").asText()+"/close",Map.of("actualAmount","10"));
        closeAtMidnight();
        var history = get(staff,"/staff/business-days");
        assertThat(history.at("/0/id").asText()).isEqualTo(day);
        assertThat(history.at("/0/status").asText()).isEqualTo("CLOSED");
        clock.advance(600);
        post(staff,CLOCK_IN,Map.of());
        assertThat(reserve(first,"1").get("dailyNo").asInt()).isOne();
        assertThat(openGroup("2","dy2").get("dailyNo").asInt()).isOne();
        String query = "?businessDayId="+day+"&size=1";
        assertThat(get(staff,"/staff/consumptions"+query).at("/items/0/dailyNo").asInt()).isEqualTo(2);
        assertThat(get(staff,"/staff/consumptions"+query+"&page=2").at("/items/0/status").asText()).isEqualTo("VOIDED");
        assertThat(get(staff,"/staff/reservations"+query+"&status=CANCELLED").at("/items/0/dailyNo").asInt()).isOne();
        assertThat(get(boss,"/admin/reports/ledger"+query).at("/items/0/dailyNo").asInt()).isEqualTo(2);
    }

    @Test
    void movedGroupContinuesOnceOnCurrentTableAcrossMidnight() throws Exception {
        var day = post(staff,CLOCK_IN,Map.of());
        clock.set("23:00");
        var order = openGroup("1","dy2");
        String id = order.get("id").asText();
        String path = ORDER+id+"/continuation";
        call(boss,"PATCH",path,CONTINUE,403);
        call(staff,"PATCH",path,CONTINUE,200);
        clock.advance(20);
        var moved = post(staff,ORDER+id+"/transfer",Map.of("fromTableId","1","toTableId","2"));
        assertThat(moved.get("plannedEndAt")).isEqualTo(order.get("plannedEndAt"));
        assertThat(moved.get("continueAsRegular").asBoolean()).isTrue();
        clock.advance(100);
        call(staff,"PATCH",path,Map.of("continueAsRegular",false),409);
        call(staff,"POST",ORDER+id+"/close",Map.of(),409);
        clock.advance(4);
        tick();
        tick();
        call(staff,"POST",CLOSE_DAY,CONFIRM,409);
        var rows = get(staff,"/staff/consumptions").get("items");
        assertThat(rows.size()).isEqualTo(2);
        var next = rows.get(0);
        assertThat(moved.get("dailyNo")).isEqualTo(order.get("dailyNo"));
        assertThat(next.get("dailyNo").asInt()).isEqualTo(2);
        assertThat(next.get("sourceGroupId").asText()).isEqualTo(id);
        assertThat(next.get("type").asText()).isEqualTo("REGULAR");
        assertThat(next.get("tableId").asText()).isEqualTo("2");
        assertThat(next.get("businessDayId")).isEqualTo(day.get("id"));
        assertThat(next.get("startedAt")).isEqualTo(order.get("plannedEndAt"));
        assertThat(rows.get(1).get("endedAt")).isEqualTo(order.get("plannedEndAt"));
        post(staff,ORDER+next.get("id").asText()+"/close",Map.of("actualAmount","15"));
        closeAtMidnight();
        assertThat(get(boss,"/admin/overview").get("totalActual").asText()).isEqualTo("15.00");
        assertThat(get(boss,"/admin/reports/tables").get(1).get("seconds").asInt()).isEqualTo(6240);
    }

    @Test
    void deletingOfferHidesItPermanentlyButKeepsExistingSessionsAndAudit() throws Exception {
        call(staff,"DELETE",OFFERS+"/mt3",Map.of(),409);
        post(staff,CLOCK_IN,Map.of());
        var input = Map.of("name","测试券","channel","MEITUAN","minutes",60,"faceAmount","39","applicableType","星牌斯诺克");
        var id = post(staff,OFFERS,input).get("id").asText();
        var path = OFFERS+"/"+id;
        var session = openGroup("1",id);
        call(boss,"DELETE",path,Map.of(),403);
        call(first,"DELETE",path,Map.of(),403);
        var key = Store.id();
        var result = call(staff,"DELETE",path,Map.of(),200,key);
        assertThat(result.path("id").asText()).isEqualTo(id);
        assertThat(call(staff,"DELETE",path,Map.of(),200,key)).isEqualTo(result);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM audit_log WHERE action_type='PACKAGE_DELETE'",Integer.class)).isOne();
        assertThat(get(staff,OFFERS).toString()).doesNotContain(id);
        assertThat(get(staff,OFFERS+"?includeDisabled=true").toString()).doesNotContain(id);
        assertThat(call(staff,"DELETE",path,Map.of(),404).asText()).isEqualTo("PACKAGE_NOT_FOUND");
        call(staff,"PATCH",path,Map.of("enabled",true),404);
        assertThat(call(staff,"POST",ORDER+"group",Map.of("tableId","2","packageId",id),422).asText()).isEqualTo("PACKAGE_INVALID");
        assertThat(get(staff,ORDER+"live").at("/orders/0/plannedEndAt")).isEqualTo(session.get("plannedEndAt"));
        var closed = post(staff,ORDER+session.get("id").asText()+"/close",Map.of());
        assertThat(closed.path("packageName").asText()).isEqualTo("测试券");
        assertThat(closed.path("faceAmount").asText()).isEqualTo("39.00");
        var disabled = post(staff,OFFERS,input).get("id").asText();
        call(staff,"PATCH",OFFERS+"/"+disabled,Map.of("enabled",false),200);
        call(staff,"DELETE",OFFERS+"/"+disabled,Map.of(),200);
        assertThat(get(staff,OFFERS+"?includeDisabled=true").toString()).doesNotContain(disabled);
    }

    @Test
    void onlyOnDutyStaffCanMaintainOffersAndExistingSnapshotsSurviveChanges() throws Exception {
        var input = Map.of("name","活动","channel","MEITUAN","minutes",60,"faceAmount","39","applicableType","星牌斯诺克");
        call(boss,"POST",OFFERS,input,403);
        call(staff,"POST",OFFERS,input,409);
        post(staff,CLOCK_IN,Map.of());
        call(staff,"POST",OFFERS,Map.of("name","活动","channel","MEITUAN","minutes",60,"faceAmount","39"),422);
        String offer = post(staff,OFFERS,input).get("id").asText();
        String path = OFFERS+"/"+offer;
        var firstOrder = openGroup("1",offer);
        call(boss,"PATCH",path,Map.of("minutes",20),403);
        call(staff,"PATCH",path,Map.of("minutes",0),422);
        call(staff,"PATCH",path,Map.of("minutes",1.5),422);
        call(staff,"PATCH",path,Map.of("channel","DEPOSIT"),422);
        call(staff,"PATCH",path,Map.of("minutes",30,"faceAmount","19.90"),200);
        var next = openGroup("2",offer);
        assertThat(next.get("plannedMinutes").asInt()).isEqualTo(30);
        assertThat(next.get("faceAmount").asText()).isEqualTo("19.90");
        call(staff,"PATCH",path,Map.of("enabled",false),200);
        assertThat(get(staff,OFFERS).toString()).doesNotContain(offer);
        assertThat(get(staff,OFFERS+"?includeDisabled=true").toString()).contains(offer);
        call(staff,"POST",ORDER+"group",Map.of("tableId","3","packageId",offer,"oldSystemOpened",true),422);
        String a = ORDER+firstOrder.get("id").asText();
        String b = ORDER+next.get("id").asText();
        call(staff,"PATCH",a+"/continuation",CONTINUE,200);
        call(staff,"PATCH",a+"/continuation",Map.of("continueAsRegular",false),200);
        call(staff,"PATCH",b+"/continuation",CONTINUE,200);
        assertThat(post(staff,b+"/close",Map.of()).get("continueAsRegular").asBoolean()).isFalse();
        clock.advance(31);
        tick();
        var old = orders.get(firstOrder.get("id").asText());
        assertThat(old.endedAt()).isNull();
        assertThat(old.faceAmount()).isEqualByComparingTo("39");
        clock.advance(29);
        tick();
        assertThat(get(staff,"/staff/consumptions").get("total").asInt()).isEqualTo(2);
        closeAtMidnight();
        call(staff,"PATCH",path,Map.of("enabled",true),409);
    }

    @Test
    void lateGuestWithOccupiedTableUsesSeparateWalkInWithoutRefund() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var booking = pay(first,reserve(first,"1"));
        String id = booking.get("bookingId").asText();
        clock.advance(31);
        tick();
        post(staff,ORDER+"regular",Map.of("tableId","1"));
        call(staff,"POST",QUEUE+id+"/open-session",Map.of("tableId","2","type","REGULAR"),409);
        assertThat(post(staff,ORDER+"regular",Map.of("tableId","2")).get("bookingId").isNull()).isTrue();
        call(staff,"POST",QUEUE+id+"/refund-deposit",Map.of(),409);
        assertThat(get(first,RESERVE+"/"+id).get("status").asText()).isEqualTo("TIMED_OUT");
    }

    @Test
    void paymentHoldExpiresOrCancelsAndHistoryIsPrivate() throws Exception {
        post(staff,CLOCK_IN,Map.of());
        var hold = reserve(first,"1");
        assertThat(hold.get("payDeadline").asText()).isEqualTo("2026-12-28T10:05:00+08:00");
        assertThat(get(boss,"/admin/tables").get("items").get(0).get("pendingPayment").asBoolean()).isTrue();
        call(staff,"POST",ORDER+"regular",Map.of("tableId","1"),409);
        call(second,"POST",RESERVE,Map.of("tableId","1"),409);
        clock.advance(5);
        tick();
        var next = reserve(second,"1");
        assertThat(pay(first,hold).get("status").asText()).isEqualTo("PAY_CONFLICT");
        assertThat(get(boss,"/admin/tables").get("items").get(0).get("refId")).isEqualTo(next.get("bookingId"));
        post(second,RESERVE+"/"+next.get("bookingId").asText()+"/cancel",Map.of());
        var history = get(first,RESERVE+"?page=1&size=1");
        assertThat(history.get("total").asInt()).isOne();
        assertThat(history.get("items").get(0).get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(history.toString()).doesNotContain(next.get("bookingId").asText());
        assertThat(get(second,RESERVE).get("items").get(0).get("status").asText()).isEqualTo("PAY_CLOSED");
        assertThat(call(staff,"POST",CLOSE_DAY,CONFIRM,409).asText()).isEqualTo("BUSINESS_DAY_NOT_ENDED");
        assertThat(get(boss,"/admin/overview").get("depositRevenue").asText()).isEqualTo("0.00");
        closeAtMidnight();
    }

    @Test
    void ownerSeesAllStatesAndBothOperatorsCanHandleAppeals() throws Exception {
        String day = post(staff, CLOCK_IN, Map.of()).get("id").asText();
        String list = "/admin/reservations?businessDayId=" + day;
        var pending = reserve(first, "1");
        assertThat(get(boss, list).at("/items/0/status").asText()).isEqualTo("WAIT_PAY");
        post(first, RESERVE + "/" + pending.get("bookingId").asText() + "/cancel", Map.of());
        var paid = pay(first, reserve(first, "1"));
        var other = pay(second, reserve(second, "2"));
        clock.advance(31);
        var page = get(boss, list);
        assertThat(page.get("total").asInt()).isEqualTo(3);
        assertThat(page.toString()).contains("PAY_CLOSED", "TIMED_OUT", "1234").doesNotContain("100****", "10000001234");
        assertThat(get(boss, list + "&status=PAY_CLOSED").get("total").asInt()).isOne();
        assertThat(get(boss, "/staff/reservations").toString()).doesNotContain("100****");
        call(first, "GET", list, Map.of(), 403);
        call(staff, "GET", list, Map.of(), 403);
        String path = RESERVE + "/" + paid.get("bookingId").asText() + "/appeals";
        var reason = Map.of("reason","OVERDUE_DISPUTE");
        String a = post(first,path,reason).get("appealId").asText();
        String b = post(second,RESERVE + "/" + other.get("bookingId").asText() + "/appeals",reason).get("appealId").asText();
        String appeals = "/admin/appeals";
        assertThat(get(staff,"/staff/appeals?status=PENDING&size=1").get("total").asInt()).isEqualTo(2);
        assertThat(get(boss, appeals + "?businessDayId=" + day).get("items")).hasSize(2);
        assertThat(get(boss, list).toString()).contains("PENDING", a, b);
        assertThat(get(boss, appeals + "/" + a).get("phoneLast4").asText()).isEqualTo("1234");
        call(first,"GET",appeals,Map.of(),403);
        call(staff,"PATCH","/staff/appeals/"+a,Map.of("result","REJECTED","note","已核实"),200);
        assertThat(call(first,"POST",path,reason,409).asText()).isEqualTo("APPEAL_REJECTED");
        closeAtMidnight();
        var accept = Map.of("result","ACCEPTED","note","核对到店时间");
        call(staff,"PATCH","/staff/appeals/"+b,accept,409);
        call(staff,"PATCH",appeals+"/"+b,accept,403);
        String key = Store.id();
        var approval = call(boss,"PATCH",appeals+"/"+b,accept,200,key);
        assertThat(approval.get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(approval.get("resolvedBy").asText()).isEqualTo("admin01");
        assertThat(call(boss,"PATCH",appeals+"/"+b,accept,200,key)).isEqualTo(approval);
        call(boss,"PATCH",appeals+"/"+b,accept,409);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order",Integer.class)).isOne();
        assertThat(get(boss,"/admin/overview?businessDayId="+day).get("depositRevenue").asText()).isEqualTo("20.00");
    }

    @Test
    void acceptedAppealWaitsForRefundSuccessBeforeClearingRevenue() throws Exception {
        post(staff, CLOCK_IN, Map.of());
        var paid = pay(first, reserve(first, "1"));
        clock.advance(31);
        String path = RESERVE + "/" + paid.get("bookingId").asText() + "/appeals";
        var a = post(first,path,Map.of("reason","OVERDUE_DISPUTE"));
        db.update("UPDATE store_config SET refund_mode='REFUNDING'");
        var decision = call(staff,"PATCH","/staff/appeals/"+a.get("appealId").asText(),Map.of("result","ACCEPTED"),200);
        assertThat(decision.get("refundStatus").asText()).isEqualTo("REFUNDING");
        assertThat(get(boss,"/admin/overview").get("depositRevenue").asText()).isEqualTo("20.00");
        var task = get(boss, "/admin/refund-tasks").get(0);
        refunds.process();
        assertThat(get(boss, "/admin/refund-tasks").at("/0/attempts").asInt()).isOne();
        var retryPath = "/admin/refund-tasks/" + task.get("refundId").asText() + "/retry";
        call(staff, "POST", retryPath, Map.of(), 403);
        call(boss, "POST", retryPath, Map.of(), 409);
        db.update("UPDATE refund_task SET attempts=10");
        clock.advance(1);
        assertThat(get(boss, "/admin/refund-tasks/summary").get("stalled").asInt()).isOne();
        post(boss, retryPath, Map.of());
        db.update("UPDATE store_config SET refund_mode='SUCCESS'");
        clock.advance(1);
        refunds.process();
        refunds.process();
        assertThat(get(boss, "/admin/refund-tasks").size()).isZero();
        assertThat(get(boss,"/admin/overview").get("depositRevenue").asText()).isEqualTo("0.00");
        assertThat(db.queryForObject("SELECT id FROM refund_order",String.class)).isEqualTo(task.get("refundId").asText());
    }

    @Test
    void lastLiveConnectionControlsBookingEvenWithMultipleTabs() throws Exception {
        post(staff, CLOCK_IN, Map.of());
        var firstTab = counter;
        connectCounter();
        socket.afterConnectionClosed(firstTab, org.springframework.web.socket.CloseStatus.NORMAL);
        socket.heartbeat();
        org.mockito.Mockito.verify(counter).sendMessage(org.mockito.Mockito.isA(org.springframework.web.socket.PingMessage.class));
        assertThat(get(first,"/customer/home").at("/store/accepting").asBoolean()).isTrue();
        org.mockito.Mockito.when(counter.isOpen()).thenReturn(false);
        assertThat(get(first,"/customer/home").at("/store/accepting").asBoolean()).isFalse();
        socket.heartbeat();
        org.mockito.Mockito.verify(counter).close(org.springframework.web.socket.CloseStatus.POLICY_VIOLATION);
    }

    @Test
    void revokedStaffCannotReuseBearerOrSocketTicket() throws Exception {
        var ticket = post(staff, "/auth/ws-ticket", Map.of()).get("ticket").asText();
        assertThat(socket.online()).isTrue();
        post(boss, "/auth/accounts/staff01/credentials", Map.of("currentPassword", adminPassword));
        assertThat(socket.online()).isFalse();
        call(staff, "GET", "/auth/me", Map.of(), 401);
        call(boss, "GET", "/auth/me", Map.of(), 200);
        var rejected = CounterFixture.connection(ticket);
        socket.afterConnectionEstablished(rejected);
        org.mockito.Mockito.verify(rejected).close(org.springframework.web.socket.CloseStatus.POLICY_VIOLATION);
    }

    @Test
    void apiDocsExposeManagementRoutesAndOnlySandboxCanReset() throws Exception {
        var result = mvc.perform(request(HttpMethod.GET, "/v3/api-docs")).andReturn().getResponse();
        assertThat(result.getStatus()).isEqualTo(200);
        var paths = json.readTree(result.getContentAsByteArray()).get("paths");
        assertThat(paths.path("/api/v1/admin/reservations").at("/get/summary").asText()).contains("全部预约");
        assertThat(paths.path("/api/v1/staff/appeals/{id}").at("/patch/summary").asText()).contains("驳回");
        assertThat(paths.has("/api/v1/admin/appeals/{id}")).isTrue();
        assertThat(paths.path("/api/v1/staff/consumptions/live").at("/get/summary").asText()).contains("跨日");
        boolean memory = Boolean.TRUE.equals(db.execute((org.springframework.jdbc.core.ConnectionCallback<Boolean>)
                c -> c.getMetaData().getURL().startsWith("jdbc:h2:mem:")));
        assertThat(paths.has("/api/v1/dev/reset")).isEqualTo(memory);
        assertThat(paths.has("/api/v1/dev/clock")).isEqualTo(memory);
        assertThat(paths.has("/api/v1/dev/payments/{paymentNo}/simulate-success")).isTrue();
    }

    @Autowired com.billiard.manage.notification.StaffSocket socket;

    @Test
    void disconnectRequiresFreshTicketAndOnlyPaidBookingTriggersNotification() throws Exception {
        post(staff, CLOCK_IN, Map.of());
        String ticket = post(staff, "/auth/ws-ticket", Map.of()).get("ticket").asText();
        var old = CounterFixture.connection(ticket);
        socket.afterConnectionEstablished(old);
        socket.afterConnectionClosed(old, org.springframework.web.socket.CloseStatus.NORMAL);
        var reused = CounterFixture.connection(ticket);
        socket.afterConnectionEstablished(reused);
        org.mockito.Mockito.verify(reused).close(org.springframework.web.socket.CloseStatus.POLICY_VIOLATION);
        var fresh = CounterFixture.connection(post(staff, "/auth/ws-ticket", Map.of()).get("ticket").asText());
        socket.afterConnectionEstablished(fresh);
        try {
            var hold = reserve(first, "1");
            org.mockito.Mockito.verify(fresh, org.mockito.Mockito.never()).sendMessage(org.mockito.Mockito.any());
            pay(first, hold);
            org.mockito.Mockito.verify(fresh).sendMessage(org.mockito.Mockito.argThat(m ->
                    m.getPayload().toString().contains("RESERVATION_CREATED")));
            org.mockito.Mockito.verify(old, org.mockito.Mockito.never()).sendMessage(org.mockito.Mockito.any());
        } finally {
            socket.afterConnectionClosed(fresh, org.springframework.web.socket.CloseStatus.NORMAL);
        }
    }

}

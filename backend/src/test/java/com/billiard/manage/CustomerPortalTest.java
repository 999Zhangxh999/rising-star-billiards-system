package com.billiard.manage;

import com.billiard.manage.common.AdjustableClock;
import com.billiard.manage.common.Store;
import com.fasterxml.jackson.databind.*;
import java.time.*;
import java.util.*;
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

/**
 * 顾客端（84 屏原型）后端验收：与工作区 Node 实现 server/test 的场景一一对应。
 * 复用仓库的幂等写入网关 Store.write、业务日/桌台/支付/消费服务与 H2 测试库。
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:portal;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1")
@AutoConfigureMockMvc(printOnlyOnFailure = false, print = org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint.NONE)
@ActiveProfiles("test")
class CustomerPortalTest {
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

    static class TestClock extends Clock implements AdjustableClock {
        private volatile LocalDateTime time;
        public ZoneId getZone() { return ZoneId.of("Asia/Shanghai"); }
        public Clock withZone(ZoneId zone) { return Clock.fixed(instant(), zone); }
        public Instant instant() { return time.atZone(getZone()).toInstant(); }
        public void setTime(LocalDateTime value) { time = value; }
        public void advance(Duration duration) { time = time.plus(duration); }
        public void reset() { time = LocalDate.now(getZone()).atTime(15, 0); }
        public long offsetSeconds() { return Duration.between(LocalDateTime.now(getZone()), time).getSeconds(); }
        void set(String value) { time = LocalDateTime.parse("2026-12-28T" + value); }
        void at(String value) { time = LocalDateTime.parse(value); }
        void advanceMinutes(int minutes) { time = time.plusMinutes(minutes); }
        void advanceSeconds(int seconds) { time = time.plusSeconds(seconds); }
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired TestClock clock;
    @Value("${app.staff-password}") String staffPassword;
    @Value("${app.admin-password}") String adminPassword;

    private String staff, boss, first, second;

    @Autowired com.billiard.manage.notification.StaffSocket socket;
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
        clock.set("19:00");
        boolean isolated = Boolean.TRUE.equals(db.execute((org.springframework.jdbc.core.ConnectionCallback<Boolean>) c ->
                c.getMetaData().getURL().startsWith("jdbc:h2:mem:portal")));
        assertThat(isolated).as("Only use the disposable test schema").isTrue();
        for (String table : List.of("command_receipt", "audit_log", "booking_appeal", "table_occupancy",
                "consumption_order", "refund_order", "payment_order", "booking", "attendance_record",
                "business_day", "customer")) {
            db.update("DELETE FROM " + table);
        }
        db.update("UPDATE store_config SET deposit_amount=20, refund_mode='SUCCESS'");
        db.update("UPDATE billiard_table SET reservation_paused=FALSE, enabled=TRUE");
        db.update("DELETE FROM billiard_table WHERE code='TEST-12'");
        prepareTokens();
        connectCounter();
    }

    private void prepareTokens() throws Exception {
        staff = raw("", "POST", "/auth/login", Map.of("username", "staff01", "password", staffPassword), 200, Store.id())
                .get("data").get("accessToken").asText();
        boss = raw("", "POST", "/auth/login", Map.of("username", "admin01", "password", adminPassword), 200, Store.id())
                .get("data").get("accessToken").asText();
        first = raw("", "POST", "/auth/wx-login", Map.of("code", "1234"), 200, Store.id())
                .get("data").get("accessToken").asText();
        second = raw("", "POST", "/auth/wx-login", Map.of("code", "5678"), 200, Store.id())
                .get("data").get("accessToken").asText();
    }

    private JsonNode raw(String token, String method, String path, Object body, int status, String key) throws Exception {
        var req = request(HttpMethod.valueOf(method), "/api/v1" + path).contentType(MediaType.APPLICATION_JSON)
                .header("Idempotency-Key", key).content(json.writeValueAsBytes(body));
        if (!token.isBlank()) req.header("Authorization", "Bearer " + token);
        var res = mvc.perform(req).andReturn().getResponse();
        var tree = json.readTree(res.getContentAsByteArray());
        assertThat(res.getStatus()).as("%s %s %s", method, path, tree).isEqualTo(status);
        return tree;
    }

    private JsonNode call(String token, String method, String path, Object body, int status, String key) throws Exception {
        var tree = raw(token, method, path, body, status, key);
        return status == 200 ? tree.get("data") : tree.get("code");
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
        return post(actor, "/customer/reservations", Map.of("tableId", table));
    }

    private JsonNode pay(String actor, JsonNode ticket) throws Exception {
        return post(actor, "/dev/payments/" + ticket.get("paymentNo").asText() + "/simulate-success", Map.of());
    }

    private JsonNode table(JsonNode map, String code) {
        for (JsonNode item : map.get("tables")) {
            if (code.equals(item.get("code").asText())) return item;
        }
        throw new AssertionError("table not found: " + code);
    }

    private void clockIn() throws Exception {
        post(staff, "/staff/attendance/clock-in", Map.of());
    }

    @Test
    void homeMapPolicyAndPhoneAuthorizationGate() throws Exception {
        clockIn();
        var home = get(first, "/customer/home");
        assertThat(home.get("store").get("name").asText()).isEqualTo("明日之星台球俱乐部");
        assertThat(home.get("store").get("status").asText()).isEqualTo("OPEN");
        assertThat(home.get("store").get("statusText").asText()).isEqualTo("营业中");
        assertThat(home.get("store").get("depositAmount").asText()).isEqualTo("20.00");
        assertThat(home.get("store").get("holdMinutes").asInt()).isEqualTo(30);
        assertThat(home.get("store").get("payMinutes").asInt()).isEqualTo(5);
        assertThat(home.get("notice").size()).isEqualTo(4);
        assertThat(home.get("bookingRules").size()).isEqualTo(3);
        assertThat(home.get("user").get("phoneAuthorized").asBoolean()).isTrue();
        assertThat(home.get("user").get("phoneMasked").asText()).isEqualTo("100****1234");
        assertThat(home.get("active").isNull()).isTrue();

        var map = get(first, "/customer/map");
        assertThat(map.get("tables").size()).isEqualTo(12);
        var room = table(map, "MJ");
        assertThat(room.path("typeCode").asText()).isEqualTo("MAHJONG");
        assertThat(room.path("typeLabel").asText()).isEqualTo("麻将室");
        assertThat(room.path("ballKind").asText()).isEqualTo("MAHJONG");
        assertThat(room.path("canReserve").asBoolean()).isTrue();
        assertThat(map.get("accepting").asBoolean()).isTrue();
        assertThat(map.get("canReserve").asBoolean()).isTrue();
        assertThat(map.get("dateLabel").asText()).isEqualTo("12月28日");
        assertThat(map.toString()).doesNotContain("赛台");
        assertThat(table(map, "01").get("state").asText()).isEqualTo("FREE");
        assertThat(table(map, "01").get("typeLabel").asText()).isEqualTo("星牌斯诺克");
        assertThat(table(map, "01").get("ballKind").asText()).isEqualTo("SNOOKER");
        assertThat(table(map, "03").get("typeLabel").asText()).isEqualTo("脸谱斯诺克");
        assertThat(table(map, "04").get("typeLabel").asText()).isEqualTo("金腿中式八球");
        assertThat(table(map, "06").get("typeLabel").asText()).isEqualTo("银腿中式八球");
        assertThat(table(map, "09").get("typeLabel").asText()).isEqualTo("普台中式八球");
        assertThat(table(map, "09").get("typeCode").asText()).isEqualTo("PUTAI");
        assertThat(table(map, "06").get("ballKind").asText()).isEqualTo("CHINESE_EIGHT");
        assertThat(table(map, "06").get("action").asText()).isEqualTo("RESERVE");

        var detail = get(first, "/customer/tables/06");
        assertThat(detail.get("code").asText()).isEqualTo("06");
        assertThat(detail.get("typeLabel").asText()).isEqualTo("银腿中式八球");
        assertThat(detail.get("depositAmount").asText()).isEqualTo("20.00");
        assertThat(detail.get("holdMinutes").asInt()).isEqualTo(30);
        assertThat(detail.get("payMinutes").asInt()).isEqualTo(5);
        assertThat(detail.get("bookingRules").size()).isEqualTo(3);

        // 未授权手机号：能逛不能订
        db.update("UPDATE customer SET phone_authorized=FALSE WHERE id='wx-1234'");
        var gated = get(first, "/customer/map");
        assertThat(gated.get("canReserve").asBoolean()).isFalse();
        assertThat(table(gated, "03").get("blockReason").asText()).isEqualTo("PHONE_NOT_AUTHORIZED");
        assertThat(table(gated, "03").get("action").asText()).isEqualTo("AUTHORIZE_PHONE");
        assertThat(call(first, "POST", "/customer/reservations", Map.of("tableId", "3"), 422).asText())
                .isEqualTo("PHONE_NOT_AUTHORIZED");
        assertThat(call(first, "POST", "/customer/phone/authorize", Map.of("code", "123"), 422).asText())
                .isEqualTo("PHONE_CODE_INVALID");

        var authorized = post(first, "/customer/phone/authorize", Map.of("code", "13800008629"));
        assertThat(authorized.get("user").get("phoneAuthorized").asBoolean()).isTrue();
        assertThat(authorized.get("user").get("phoneMasked").asText()).isEqualTo("138****8629");
        assertThat(authorized.get("user").get("phoneLast4").asText()).isEqualTo("8629");
        assertThat(authorized.toString()).doesNotContain("13800008629");
        assertThat(table(get(first, "/customer/map"), "03").get("canReserve").asBoolean()).isTrue();

        assertThat(call(first, "PATCH", "/customer/me", Map.of("nickname", " "), 422).asText()).isEqualTo("NICKNAME_INVALID");
        assertThat(call(first, "PATCH", "/customer/me", Map.of("nickname", "林同学"), 200).get("user").get("nickname").asText())
                .isEqualTo("林同学");
        assertThat(get(first, "/customer/me").get("user").get("nickname").asText()).isEqualTo("林同学");

        // 权限与统一响应包
        var anonymous = raw("", "GET", "/customer/home", Map.of(), 401, Store.id());
        List<String> names = new ArrayList<>();
        anonymous.fieldNames().forEachRemaining(names::add);
        assertThat(names).containsExactlyInAnyOrder("code", "message", "data", "traceId");
        assertThat(anonymous.get("code").asText()).isEqualTo("AUTH_TOKEN_INVALID");
        assertThat(call(staff, "GET", "/customer/home", Map.of(), 403).asText()).isEqualTo("FORBIDDEN");
        assertThat(call(first, "GET", "/customer/tables/NOPE", Map.of(), 404).asText()).isEqualTo("TABLE_NOT_FOUND");
    }

    @Test
    void bookingLifecycleIdempotencyAndTicketViews() throws Exception {
        clockIn();
        String key = Store.id();
        var created = call(first, "POST", "/customer/reservations", Map.of("tableId", "3"), 200, key);
        String id = created.get("bookingId").asText();
        assertThat(created.get("status").asText()).isEqualTo("WAIT_PAY");
        assertThat(created.get("statusText").asText()).isEqualTo("支付中");
        assertThat(created.get("depositState").asText()).isEqualTo("UNPAID");
        assertThat(created.get("depositStateText").asText()).isEqualTo("待支付");
        assertThat(created.get("depositAmount").asText()).isEqualTo("20.00");
        assertThat(created.get("ticketNo").asText()).endsWith("-03");
        assertThat(created.get("paymentNo").asText()).startsWith("PAY");
        assertThat(created.get("payDeadline").asText()).isEqualTo("2026-12-28T19:05:00+08:00");
        assertThat(created.get("payRemainingSeconds").asInt()).isBetween(299, 300);
        assertThat(created.get("payRemainingLabel").asText()).isIn("04:59", "05:00");
        assertThat(created.get("canPay").asBoolean()).isTrue();
        assertThat(created.get("canCancel").asBoolean()).isFalse();
        assertThat(created.get("expiresAt").isNull()).isTrue();
        assertThat(created.get("remainingSeconds").isNull()).isTrue();
        assertThat(created.get("typeLabel").asText()).isEqualTo("脸谱斯诺克");
        assertThat(created.get("name").asText()).isEqualTo("球友1234");
        assertThat(created.get("phoneLast4").asText()).isEqualTo("1234");
        // 待支付立即占台
        assertThat(table(get(first, "/customer/map"), "03").get("state").asText()).isEqualTo("HELD");

        // 幂等：同键同体重放返回同一结果；同键异体 409；缺少键 422
        var again = call(first, "POST", "/customer/reservations", Map.of("tableId", "3"), 200, key);
        assertThat(again.get("bookingId").asText()).isEqualTo(id);
        var reused = call(first, "POST", "/customer/reservations", Map.of("tableId", "4"), 409, key);
        assertThat(reused.asText()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        var noKey = request(HttpMethod.POST, "/api/v1/customer/reservations").contentType(MediaType.APPLICATION_JSON)
                .header("Authorization", "Bearer " + first).content("{\"tableId\":\"3\"}");
        var noKeyRes = mvc.perform(noKey).andReturn().getResponse();
        assertThat(noKeyRes.getStatus()).isEqualTo(422);
        assertThat(json.readTree(noKeyRes.getContentAsByteArray()).get("code").asText()).isEqualTo("IDEMPOTENCY_KEY_REQUIRED");
        // 在锁定的球台上完成支付
        var active = pay(first, created);
        assertThat(active.get("status").asText()).isEqualTo("ACTIVE");

        // 支付成功：保留 30 分钟
        assertThat(active.get("statusText").asText()).isEqualTo("待到店");
        assertThat(active.get("expiresAt").asText()).isEqualTo("2026-12-28T19:30:00+08:00");
        assertThat(active.get("arriveBy").asText()).isEqualTo("19:30");
        assertThat(active.get("remainingSeconds").asInt()).isEqualTo(1800);
        assertThat(active.get("remainingLabel").asText()).isEqualTo("30:00");
        assertThat(active.get("depositState").asText()).isEqualTo("PAID");
        assertThat(active.get("canCancel").asBoolean()).isTrue();
        assertThat(active.get("canPay").asBoolean()).isFalse();
        assertThat(active.get("paidAt").asText()).isEqualTo("2026-12-28T19:00:00+08:00");

        var mine = get(first, "/customer/map");
        assertThat(table(mine, "03").get("state").asText()).isEqualTo("HELD");
        assertThat(table(mine, "03").get("stateText").asText()).isEqualTo("已保留");
        assertThat(table(mine, "03").get("action").asText()).isEqualTo("VIEW_TICKET");
        assertThat(table(mine, "03").get("canReserve").asBoolean()).isFalse();
        assertThat(table(mine, "06").get("action").asText()).isEqualTo("VIEW_ACTIVE");
        assertThat(mine.get("canReserve").asBoolean()).isFalse();
        assertThat(mine.get("myActive").get("tableCode").asText()).isEqualTo("03");
        assertThat(mine.get("myActive").get("ticketNo").asText()).isEqualTo(created.get("ticketNo").asText());
        assertThat(mine.get("myActive").get("remainingLabel").asText()).isEqualTo("30:00");

        var others = get(second, "/customer/map");
        assertThat(table(others, "03").get("state").asText()).isEqualTo("RESERVED");
        assertThat(table(others, "03").get("stateText").asText()).isEqualTo("已预约");
        assertThat(table(others, "03").get("reserverName").isNull()).isTrue();
        assertThat(table(others, "03").get("arriveBy").asText()).isEqualTo("19:30");
        assertThat(table(others, "03").get("blockReason").asText()).isEqualTo("TABLE_RESERVED");
        assertThat(table(others, "03").get("remainingSeconds").asInt()).isEqualTo(1800);

        var activeRoute = get(first, "/customer/reservations/active");
        assertThat(activeRoute.get("booking").get("bookingId").asText()).isEqualTo(id);
        assertThat(get(second, "/customer/reservations/active").get("booking").isNull()).isTrue();

        // 有效期内取消：押金原路退回、球台释放、重复取消幂等
        var cancelled = post(first, "/customer/reservations/" + id + "/cancel", Map.of());
        assertThat(cancelled.get("status").asText()).isEqualTo("CANCELLED");
        assertThat(cancelled.get("statusText").asText()).isEqualTo("已取消");
        assertThat(cancelled.get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(cancelled.get("refundStatusText").asText()).isEqualTo("已原路退回");
        assertThat(cancelled.get("depositState").asText()).isEqualTo("REFUNDED");
        assertThat(cancelled.get("depositStateText").asText()).isEqualTo("押金已退回");
        assertThat(cancelled.get("cancelledAt").asText()).isEqualTo("2026-12-28T19:00:00+08:00");
        assertThat(cancelled.get("canCancel").asBoolean()).isFalse();
        assertThat(table(get(first, "/customer/map"), "03").get("state").asText()).isEqualTo("FREE");
        var againCancel = post(first, "/customer/reservations/" + id + "/cancel", Map.of());
        assertThat(againCancel.get("status").asText()).isEqualTo("CANCELLED");
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order WHERE booking_id=?", Integer.class, id)).isOne();
        assertThat(get(first, "/customer/appeals").get("total").asInt()).isZero();

        // 我的票根：筛选 / 分页 / 越权
        var all = get(first, "/customer/reservations");
        assertThat(all.get("total").asInt()).isOne();
        var cancelledTab = get(first, "/customer/reservations?tab=cancelled");
        assertThat(cancelledTab.get("total").asInt()).isOne();
        assertThat(cancelledTab.get("tab").asText()).isEqualTo("CANCELLED");
        assertThat(get(first, "/customer/reservations?tab=ACTIVE").get("total").asInt()).isZero();
        assertThat(call(first, "GET", "/customer/reservations?tab=NOPE", Map.of(), 422).asText()).isEqualTo("TAB_INVALID");
        assertThat(call(first, "GET", "/customer/reservations?page=0", Map.of(), 422).asText()).isEqualTo("INVALID_PAGE");
        assertThat(call(first, "GET", "/customer/reservations?page=abc", Map.of(), 422).asText()).isEqualTo("INVALID_PAGE");
        assertThat(call(second, "GET", "/customer/reservations/" + id, Map.of(), 404).asText()).isEqualTo("BOOKING_NOT_FOUND");
        assertThat(call(first, "GET", "/customer/reservations/NOPE", Map.of(), 404).asText()).isEqualTo("BOOKING_NOT_FOUND");
        assertThat(post(first, "/customer/reservations/" + id + "/cancel", Map.of()).get("status").asText()).isEqualTo("CANCELLED");
        assertThat(get(second, "/customer/reservations").get("total").asInt()).isZero();
    }

    @Test
    void payDeadlineAndHoldCapAtMidnightAndTimeoutForfeitsDeposit() throws Exception {
        clockIn();
        clock.set("23:50");
        var created = reserve(first, "3");
        assertThat(created.get("payDeadline").asText()).isEqualTo("2026-12-28T23:55:00+08:00");
        assertThat(created.get("payDeadlineLabel").asText()).isEqualTo("23:55");
        assertThat(created.get("payRemainingSeconds").asInt()).isEqualTo(300);
        assertThat(created.get("payRemainingLabel").asText()).isEqualTo("05:00");

        var paid = pay(first, created);
        assertThat(paid.get("status").asText()).isEqualTo("ACTIVE");
        assertThat(paid.get("expiresAt").asText()).isEqualTo("2026-12-29T00:00:00+08:00");
        assertThat(paid.get("remainingSeconds").asInt()).isEqualTo(600);
        assertThat(paid.get("remainingLabel").asText()).isEqualTo("10:00");
        assertThat(paid.get("arriveBy").asText()).isEqualTo("00:00");

        clock.at("2026-12-28T23:59:59");
        var lastSecond = get(first, "/customer/reservations/" + created.get("bookingId").asText());
        assertThat(lastSecond.get("status").asText()).isEqualTo("ACTIVE");
        assertThat(lastSecond.get("remainingSeconds").asInt()).isOne();
        assertThat(lastSecond.get("remainingLabel").asText()).isEqualTo("00:01");

        clock.advanceSeconds(2);
        var expired = get(first, "/customer/reservations/" + created.get("bookingId").asText());
        assertThat(expired.get("status").asText()).isEqualTo("TIMED_OUT");
        assertThat(expired.get("statusText").asText()).isEqualTo("已超时");
        assertThat(expired.get("depositState").asText()).isEqualTo("FORFEITED");
        assertThat(expired.get("depositStateText").asText()).isEqualTo("押金已扣除");
        assertThat(expired.get("timedOutAt").asText()).isEqualTo("2026-12-29T00:00:00+08:00");
        assertThat(expired.get("remainingSeconds").isNull()).isTrue();
        assertThat(expired.get("canCancel").asBoolean()).isFalse();
        assertThat(expired.get("canAppeal").asBoolean()).isTrue();
        assertThat(expired.get("appealReasons").toString()).isEqualTo("[\"OVERDUE_DISPUTE\"]");
        assertThat(call(first, "POST", "/customer/reservations/" + created.get("bookingId").asText() + "/cancel",
                Map.of(), 409).asText()).isEqualTo("BOOKING_EXPIRED");

        // 次日未开班：球台恢复为暂不可约、门店休息中
        var map = get(second, "/customer/map");
        assertThat(map.get("accepting").asBoolean()).isFalse();
        assertThat(table(map, "03").get("state").asText()).isEqualTo("CLOSED");
        assertThat(table(map, "03").get("blockReason").asText()).isEqualTo("STORE_CLOSED");
        assertThat(get(second, "/customer/home").get("store").get("statusText").asText()).isEqualTo("休息中");
        assertThat(call(second, "POST", "/customer/reservations", Map.of("tableId", "3"), 409).asText())
                .isEqualTo("BUSINESS_DAY_NOT_OPEN");
    }

    @Test
    void conflictReasonsRefundAndTableOccupancy() throws Exception {
        clockIn();
        String third = raw("", "POST", "/auth/wx-login", Map.of("code", "9012"), 200, Store.id())
                .get("data").get("accessToken").asText();
        // 旧支付回调必须退款，不得释放后来者的占用。
        var firstTry = reserve(first, "5");
        assertThat(call(second, "POST", "/customer/reservations", Map.of("tableId","5"), 409).asText())
                .isEqualTo("TABLE_NOT_AVAILABLE");
        post(first, "/customer/payments/" + firstTry.get("paymentNo").asText() + "/cancel", Map.of());
        var otherTry = reserve(second, "5");
        var winner = pay(second, otherTry);
        assertThat(winner.get("status").asText()).isEqualTo("ACTIVE");
        var loser = pay(first, firstTry);
        assertThat(loser.get("status").asText()).isEqualTo("PAY_CONFLICT");
        assertThat(loser.get("statusText").asText()).isEqualTo("未订到台");
        assertThat(loser.get("conflictReason").asText()).isEqualTo("PAY_TIMEOUT");
        assertThat(loser.get("conflictText").asText()).isEqualTo("支付超时，本次预约未成立");
        assertThat(loser.get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(loser.get("depositState").asText()).isEqualTo("REFUNDED");
        assertThat(loser.get("expiresAt").isNull()).isTrue();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order WHERE booking_id=?",
                Integer.class, firstTry.get("bookingId").asText())).isOne();
        // 重复回调幂等：不重复退款
        assertThat(pay(first, firstTry).get("status").asText()).isEqualTo("PAY_CONFLICT");
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order WHERE booking_id=?",
                Integer.class, firstTry.get("bookingId").asText())).isOne();

        var hold = reserve(first, "6");
        assertThat(call(first, "POST", "/customer/reservations", Map.of("tableId","7"), 409).asText())
                .isEqualTo("USER_HAS_ACTIVE_BOOKING");
        var active = pay(first, hold);
        assertThat(active.get("status").asText()).isEqualTo("ACTIVE");
        assertThat(call(first, "POST", "/customer/reservations", Map.of("tableId", "4"), 409).asText())
                .isEqualTo("USER_HAS_ACTIVE_BOOKING");
        assertThat(table(get(second, "/customer/map"), "06").get("state").asText()).isEqualTo("RESERVED");

        // 暂停预约期间支付冲突（third 尚无有效预约）
        var pausedTry = reserve(third, "8");
        post(first, "/dev/staff/tables/8/pause", Map.of());
        var paused = pay(third, pausedTry);
        assertThat(paused.get("conflictReason").asText()).isEqualTo("TABLE_PAUSED");
        assertThat(paused.get("conflictText").asText()).isEqualTo("该球台已暂停预约");
        assertThat(paused.get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(post(first, "/dev/staff/tables/8/resume", Map.of()).get("reservationPaused").asBoolean()).isFalse();

        // 支付超时：5 分钟后先被关闭，再支付回调按超时冲突
        var lateTry = reserve(third, "9");
        clock.advanceMinutes(16);
        assertThat(get(third, "/customer/reservations/" + lateTry.get("bookingId").asText()).get("status").asText())
                .isEqualTo("PAY_CLOSED");
        var late = pay(third, lateTry);
        assertThat(late.get("conflictReason").asText()).isEqualTo("PAY_TIMEOUT");
        assertThat(late.get("conflictText").asText()).isEqualTo("支付超时，本次预约未成立");
        assertThat(late.get("refundStatus").asText()).isEqualTo("SUCCESS");

        // 收银台取消支付：WAIT_PAY → PAY_CLOSED；再支付算超时冲突；已成立不可取消支付
        var cancelledPay = reserve(third, "10");
        var closed = post(third, "/customer/payments/" + cancelledPay.get("paymentNo").asText() + "/cancel", Map.of());
        assertThat(closed.get("status").asText()).isEqualTo("PAY_CLOSED");
        assertThat(closed.get("statusText").asText()).isEqualTo("支付已关闭");
        assertThat(closed.get("depositStateText").asText()).isEqualTo("未支付");
        assertThat(closed.get("canPay").asBoolean()).isFalse();
        assertThat(pay(third, cancelledPay).get("conflictReason").asText()).isEqualTo("PAY_TIMEOUT");
        assertThat(call(first, "POST", "/customer/payments/" + active.get("paymentNo").asText() + "/cancel",
                Map.of(), 409).asText()).isEqualTo("BOOKING_ALREADY_PAID");
        assertThat(call(first, "POST", "/customer/payments/NOPE/cancel", Map.of(), 404).asText()).isEqualTo("PAYMENT_NOT_FOUND");

        // 现场开台占用：不可预约；地图显示已占用与开台时间
        var session = post(first, "/dev/staff/sessions", Map.of("tableCode", "11"));
        assertThat(session.get("tableCode").asText()).isEqualTo("11");
        assertThat(call(third, "POST", "/customer/reservations", Map.of("tableId", "11"), 409).asText()).isEqualTo("TABLE_NOT_AVAILABLE");
        var map = get(third, "/customer/map");
        assertThat(table(map, "11").get("state").asText()).isEqualTo("OCCUPIED");
        assertThat(table(map, "11").get("stateText").asText()).isEqualTo("已占用");
        assertThat(table(map, "11").get("occupiedSinceLabel").asText()).isEqualTo("19:16");
        assertThat(table(map, "11").get("blockReason").asText()).isEqualTo("TABLE_IN_USE");
        assertThat(table(map, "11").get("action").asText()).isEqualTo("NONE");
        assertThat(table(map, "05").get("state").asText()).isEqualTo("RESERVED");
        assertThat(table(map, "05").get("reserverName").isNull()).isTrue();
        assertThat(table(map, "03").get("state").asText()).isEqualTo("FREE");
    }

    @Test
    void pauseOccupiedAndHeldTableRules() throws Exception {
        clockIn();
        var held = pay(first, reserve(first, "8"));
        assertThat(held.get("status").asText()).isEqualTo("ACTIVE");
        post(first, "/dev/staff/tables/8/pause", Map.of());
        // 暂停预约不影响已有预约
        var map = get(first, "/customer/map");
        assertThat(table(map, "08").get("state").asText()).isEqualTo("HELD");
        assertThat(table(map, "08").get("reservationPaused").asBoolean()).isTrue();
        assertThat(call(second, "POST", "/customer/reservations", Map.of("tableId", "8"), 409).asText())
                .isEqualTo("TABLE_RESERVATION_PAUSED");
        // 已保留的预约仍可取消退款；取消后暂停生效
        assertThat(post(first, "/customer/reservations/" + held.get("bookingId").asText() + "/cancel", Map.of())
                .get("status").asText()).isEqualTo("CANCELLED");
        var paused = get(first, "/customer/map");
        assertThat(table(paused, "08").get("state").asText()).isEqualTo("PAUSED");
        assertThat(table(paused, "08").get("stateText").asText()).isEqualTo("暂停预约");
        assertThat(table(paused, "08").get("blockReason").asText()).isEqualTo("TABLE_PAUSED");
        // 暂停期间仍可现场开台，开台占用优先于暂停展示
        post(first, "/dev/staff/sessions", Map.of("tableCode", "08"));
        assertThat(table(get(first, "/customer/map"), "08").get("state").asText()).isEqualTo("OCCUPIED");
        post(first, "/dev/staff/sessions/08/close", Map.of());
        assertThat(table(get(first, "/customer/map"), "08").get("state").asText()).isEqualTo("PAUSED");
        assertThat(call(first, "POST", "/dev/staff/sessions/08/close", Map.of(), 409).asText()).isEqualTo("NO_ACTIVE_SESSION");
        post(first, "/dev/staff/tables/8/resume", Map.of());
        assertThat(table(get(first, "/customer/map"), "08").get("state").asText()).isEqualTo("FREE");
    }

    @Test
    void appealFlowAcceptRejectAndWindow() throws Exception {
        clockIn();
        var active = pay(second, reserve(second, "6"));
        String bookingId = active.get("bookingId").asText();
        clock.advanceMinutes(31);
        var timedOut = get(second, "/customer/reservations/" + bookingId);
        assertThat(timedOut.get("status").asText()).isEqualTo("TIMED_OUT");
        assertThat(timedOut.get("canAppeal").asBoolean()).isTrue();

        assertThat(call(second, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "NOPE"), 422).asText()).isEqualTo("APPEAL_REASON_INVALID");
        assertThat(call(second, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE", "description", "x".repeat(201)), 422).asText())
                .isEqualTo("APPEAL_DESCRIPTION_TOO_LONG");
        assertThat(call(first, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE"), 404).asText()).isEqualTo("BOOKING_NOT_FOUND");

        String key = Store.id();
        var appeal = call(second, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE", "description", "我已到店"), 200, key);
        assertThat(appeal.get("status").asText()).isEqualTo("PENDING");
        assertThat(appeal.get("statusText").asText()).isEqualTo("处理中");
        assertThat(appeal.get("reasonText").asText()).isEqualTo("对超时扣款有异议");
        assertThat(appeal.get("description").asText()).isEqualTo("我已到店");
        assertThat(appeal.get("ticketNo").asText()).endsWith("-06");
        assertThat(call(second, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE"), 409, key).get("bookingId")).isNull();
        assertThat(call(second, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE"), 409).asText()).isEqualTo("APPEAL_EXISTS");

        var withAppeal = get(second, "/customer/reservations/" + bookingId);
        assertThat(withAppeal.get("canAppeal").asBoolean()).isFalse();
        assertThat(withAppeal.get("appealReasons").size()).isZero();
        assertThat(withAppeal.get("appeal").get("status").asText()).isEqualTo("PENDING");
        assertThat(get(second, "/customer/appeals").get("total").asInt()).isOne();
        assertThat(get(second, "/customer/appeals").get("items").get(0).get("appealId").asText())
                .isEqualTo(appeal.get("appealId").asText());

        assertThat(call(first, "POST", "/dev/staff/appeals/" + appeal.get("appealId").asText() + "/resolve",
                Map.of("result", "MAYBE"), 422).asText()).isEqualTo("APPEAL_RESULT_INVALID");
        var resolved = post(first, "/dev/staff/appeals/" + appeal.get("appealId").asText() + "/resolve",
                Map.of("result", "ACCEPTED", "note", "核对到店，退还押金"));
        assertThat(resolved.get("status").asText()).isEqualTo("ACCEPTED");
        assertThat(resolved.get("statusText").asText()).isEqualTo("已通过");
        assertThat(resolved.get("resolutionNote").asText()).isEqualTo("核对到店，退还押金");
        assertThat(resolved.get("resolvedAt").asText()).isNotBlank();
        var refunded = get(second, "/customer/reservations/" + bookingId);
        assertThat(refunded.get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(refunded.get("depositState").asText()).isEqualTo("REFUNDED");
        assertThat(refunded.get("depositStateText").asText()).isEqualTo("押金已退回");
        assertThat(db.queryForObject("SELECT deposit_revenue FROM booking WHERE id=?", java.math.BigDecimal.class, bookingId))
                .isEqualByComparingTo("0.00");
        assertThat(db.queryForObject("SELECT reason FROM refund_order WHERE booking_id=?", String.class, bookingId))
                .isEqualTo("APPEAL");
        assertThat(call(first, "POST", "/dev/staff/appeals/" + appeal.get("appealId").asText() + "/resolve",
                Map.of("result", "REJECTED"), 409).asText()).isEqualTo("APPEAL_ALREADY_RESOLVED");

        // 驳回后不可再次申诉
        var another = pay(second, reserve(second, "7"));
        String otherId = another.get("bookingId").asText();
        clock.advanceMinutes(31);
        var secondAppeal = post(second, "/customer/reservations/" + otherId + "/appeals", Map.of("reason", "OVERDUE_DISPUTE"));
        var rejected = post(first, "/dev/staff/appeals/" + secondAppeal.get("appealId").asText() + "/resolve",
                Map.of("result", "REJECTED"));
        assertThat(rejected.get("status").asText()).isEqualTo("REJECTED");
        assertThat(rejected.get("statusText").asText()).isEqualTo("未通过");
        var stillForfeited = get(second, "/customer/reservations/" + otherId);
        assertThat(stillForfeited.get("depositState").asText()).isEqualTo("FORFEITED");
        assertThat(stillForfeited.get("canAppeal").asBoolean()).isFalse();
        assertThat(call(second, "POST", "/customer/reservations/" + otherId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE"), 409).asText()).isEqualTo("APPEAL_REJECTED");

        // 超过 7 天申诉期
        clock.advanceMinutes(8 * 24 * 60);
        var closedWindow = get(second, "/customer/reservations/" + otherId);
        assertThat(closedWindow.get("canAppeal").asBoolean()).isFalse();
        assertThat(call(second, "POST", "/customer/reservations/" + otherId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE"), 409).asText()).isEqualTo("APPEAL_WINDOW_CLOSED");
        assertThat(call(first, "POST", "/dev/staff/appeals/NOPE/resolve", Map.of("result", "ACCEPTED"), 404).asText())
                .isEqualTo("APPEAL_NOT_FOUND");
    }

    @Test
    void sandboxRefundConfirmationOffsetsAnApprovedDisputeOnlyOnce() throws Exception {
        clockIn();
        var booking = pay(first, reserve(first, "1"));
        String id = booking.get("bookingId").asText();
        clock.advanceMinutes(31);
        var appeal = post(first, "/customer/reservations/" + id + "/appeals", Map.of("reason","OVERDUE_DISPUTE"));
        post(first,"/dev/refund-mode",Map.of("mode","REFUNDING"));
        call(boss,"PATCH","/admin/appeals/" + appeal.get("appealId").asText(),Map.of("result","ACCEPTED"),200);
        assertThat(get(boss,"/admin/overview").get("depositRevenue").asText()).isEqualTo("20.00");
        for (int i=0; i<2; i++) post(first, "/dev/refunds/" + id + "/simulate-success", Map.of());
        assertThat(get(boss,"/admin/overview").get("depositRevenue").asText()).isEqualTo("0.00");
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order", Integer.class)).isOne();
    }

    @Test
    void refundNotReceivedAppealAndRefundingMode() throws Exception {
        clockIn();
        assertThat(call(first, "POST", "/dev/refund-mode", Map.of("mode", "NOPE"), 422).asText()).isEqualTo("REFUND_MODE_INVALID");
        assertThat(post(first, "/dev/refund-mode", Map.of("mode", "REFUNDING")).get("refundMode").asText()).isEqualTo("REFUNDING");

        var booked = pay(first, reserve(first, "3"));
        String bookingId = booked.get("bookingId").asText();
        assertThat(call(first, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "OVERDUE_DISPUTE"), 409).asText()).isEqualTo("APPEAL_NOT_ALLOWED");
        assertThat(call(first, "POST", "/customer/reservations/" + bookingId + "/appeals",
                Map.of("reason", "REFUND_NOT_RECEIVED"), 409).asText()).isEqualTo("APPEAL_NOT_ALLOWED");

        var cancelled = post(first, "/customer/reservations/" + bookingId + "/cancel", Map.of());
        assertThat(cancelled.get("status").asText()).isEqualTo("CANCELLED");
        assertThat(cancelled.get("refundStatus").asText()).isEqualTo("REFUNDING");
        assertThat(cancelled.get("refundStatusText").asText()).isEqualTo("原路退回中");
        assertThat(cancelled.get("depositState").asText()).isEqualTo("REFUNDING");
        assertThat(cancelled.get("depositStateText").asText()).isEqualTo("押金退回中");
        assertThat(cancelled.get("canAppeal").asBoolean()).isTrue();
        assertThat(cancelled.get("appealReasons").toString()).isEqualTo("[\"REFUND_NOT_RECEIVED\"]");

        var appeal = post(first, "/customer/reservations/" + bookingId + "/appeals", Map.of("reason", "REFUND_NOT_RECEIVED"));
        assertThat(appeal.get("reasonText").asText()).isEqualTo("退款未到账");
        post(first, "/dev/staff/appeals/" + appeal.get("appealId").asText() + "/resolve", Map.of("result", "ACCEPTED"));
        var confirmed = get(first, "/customer/reservations/" + bookingId);
        assertThat(confirmed.get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(confirmed.get("depositState").asText()).isEqualTo("REFUNDED");
        assertThat(db.queryForObject("SELECT COUNT(*) FROM refund_order WHERE booking_id=?", Integer.class, bookingId)).isOne();
        assertThat(post(first, "/dev/refund-mode", Map.of("mode", "SUCCESS")).get("refundMode").asText()).isEqualTo("SUCCESS");
    }

    @Test
    void verifyByTailAmbiguousTableAndLateFulfilment() throws Exception {
        clockIn();
        var secondBooking = pay(second, reserve(second, "6"));
        String secondId = secondBooking.get("bookingId").asText();

        assertThat(call(first, "POST", "/dev/staff/verify", Map.of("tail", "12a4"), 422).asText()).isEqualTo("TAIL_INVALID");
        assertThat(call(first, "POST", "/dev/staff/verify", Map.of("tail", "0000"), 404).asText()).isEqualTo("BOOKING_NOT_FOUND");

        // 同尾号两笔待到店：要求指定球台
        var third = raw("", "POST", "/auth/wx-login", Map.of("code", "9012"), 200, Store.id())
                .get("data").get("accessToken").asText();
        db.update("UPDATE customer SET phone='13900004102' WHERE id='wx-5678'");
        db.update("UPDATE customer SET phone='13800004102' WHERE id='wx-9012'");
        clock.advanceSeconds(1);
        var thirdBooking = pay(third, reserve(third, "5"));
        String thirdId = thirdBooking.get("bookingId").asText();
        var ambiguous = raw(first, "POST", "/dev/staff/verify", Map.of("tail", "4102"), 409, Store.id());
        assertThat(ambiguous.get("code").asText()).isEqualTo("AMBIGUOUS_BOOKING");
        assertThat(ambiguous.get("data").get("candidates").size()).isEqualTo(2);
        assertThat(ambiguous.get("data").get("candidates").get(0).get("tableCode").asText()).isEqualTo("06");
        assertThat(ambiguous.get("data").get("candidates").get(0).get("bookingId").asText()).isEqualTo(secondId);
        assertThat(ambiguous.get("data").get("candidates").get(1).get("bookingId").asText()).isEqualTo(thirdId);

        var verified = post(first, "/dev/staff/verify", Map.of("tail", "4102", "tableCode", "06"));
        assertThat(verified.get("bookingId").asText()).isEqualTo(secondId);
        assertThat(verified.get("status").asText()).isEqualTo("FULFILLED");
        assertThat(verified.get("statusText").asText()).isEqualTo("已验券");
        assertThat(verified.get("fulfilledAt").asText()).isEqualTo("2026-12-28T19:00:01+08:00");
        assertThat(verified.get("fulfilledAtLabel").asText()).isEqualTo("19:00");
        assertThat(verified.get("refundStatus").asText()).isEqualTo("SUCCESS");
        assertThat(verified.get("depositState").asText()).isEqualTo("REFUNDED");
        assertThat(table(get(first, "/customer/map"), "06").get("state").asText()).isEqualTo("FREE");
        // 已验券不可重复验；另一笔同尾号预约不受影响
        assertThat(call(first, "POST", "/dev/staff/verify", Map.of("tail", "4102", "tableCode", "06"), 404).asText())
                .isEqualTo("BOOKING_NOT_FOUND");
        assertThat(get(third, "/customer/reservations/" + thirdId).get("status").asText()).isEqualTo("ACTIVE");

        // 超时：正常验券找不到，迟到通融验券扣留押金
        clock.advanceMinutes(31);
        assertThat(call(first, "POST", "/dev/staff/verify", Map.of("tail", "4102"), 404).asText()).isEqualTo("BOOKING_NOT_FOUND");
        var late = post(first, "/dev/staff/verify", Map.of("tail", "4102", "late", true));
        assertThat(late.get("bookingId").asText()).isEqualTo(thirdId);
        assertThat(late.get("status").asText()).isEqualTo("FULFILLED_LATE");
        assertThat(late.get("statusText").asText()).isEqualTo("已验券（迟到）");
        assertThat(late.get("depositState").asText()).isEqualTo("FORFEITED");
        assertThat(late.get("depositStateText").asText()).isEqualTo("押金已扣除");
        assertThat(late.get("refundStatus").isNull()).isTrue();
        assertThat(late.get("fulfilledAt").asText()).isNotBlank();
        assertThat(db.queryForObject("SELECT deposit_revenue FROM booking WHERE id=?", java.math.BigDecimal.class, thirdId))
                .isEqualByComparingTo("20.00");
    }

    @Test
    void devLifecycleClockAndResetSeed() throws Exception {
        // 时钟接口
        assertThat(call(first, "POST", "/dev/clock", Map.of("now", "not-a-time"), 422).asText()).isEqualTo("CLOCK_INVALID");
        var moved = post(first, "/dev/clock", Map.of("now", "2026-12-28T19:00:00"));
        assertThat(moved.get("serverTime").asText()).isEqualTo("2026-12-28T19:00:00+08:00");
        assertThat(moved.get("previousServerTime").asText()).isEqualTo("2026-12-28T19:00:00+08:00");
        var advanced = post(first, "/dev/clock", Map.of("advanceSeconds", 90));
        assertThat(advanced.get("serverTime").asText()).isEqualTo("2026-12-28T19:01:30+08:00");
        assertThat(advanced.get("offsetSeconds").asLong()).isNotZero();
        assertThat(get(first, "/dev/time").get("serverTime").asText()).isEqualTo("2026-12-28T19:01:30+08:00");
        assertThat(post(first, "/dev/clock", Map.of("now", "19:30")).get("serverTime").asText())
                .isEqualTo("2026-12-28T19:30:00+08:00");

        // 重置为原型演示数据（时钟恢复真实时间）
        var reset = post(first, "/dev/reset", Map.of());
        assertThat(reset.get("reset").asBoolean()).isTrue();
        var map = get(first, "/customer/map");
        assertThat(map.get("accepting").asBoolean()).isTrue();
        for (String code : List.of("01", "02", "05", "07", "11")) {
            assertThat(table(map, code).get("state").asText()).as(code).isEqualTo("OCCUPIED");
            assertThat(table(map, code).get("occupiedSinceLabel").asText()).isNotBlank();
        }
        assertThat(table(map, "04").get("state").asText()).isEqualTo("RESERVED");
        assertThat(table(map, "04").get("reserverName").isNull()).isTrue();
        assertThat(table(map, "09").get("reserverName").isNull()).isTrue();
        assertThat(table(map, "10").get("reserverName").isNull()).isTrue();
        assertThat(table(map, "08").get("state").asText()).isEqualTo("PAUSED");
        assertThat(table(map, "03").get("state").asText()).isEqualTo("FREE");
        assertThat(table(map, "06").get("state").asText()).isEqualTo("FREE");
        assertThat(table(map, "03").get("canReserve").asBoolean()).isTrue();

        // 小林的历史票根：已验券、已超时（押金扣除）、已取消（押金退回）
        var tickets = get(first, "/customer/reservations");
        assertThat(tickets.get("total").asInt()).isEqualTo(3);
        assertThat(tickets.get("items").findValuesAsText("status")).containsExactly("FULFILLED", "TIMED_OUT", "CANCELLED");
        assertThat(tickets.get("items").get(0).get("depositState").asText()).isEqualTo("REFUNDED");
        assertThat(tickets.get("items").get(1).get("depositState").asText()).isEqualTo("FORFEITED");
        assertThat(tickets.get("items").get(1).get("canAppeal").asBoolean()).isTrue();
        assertThat(tickets.get("items").get(2).get("depositState").asText()).isEqualTo("REFUNDED");
        assertThat(tickets.get("items").get(2).get("refundStatusText").asText()).isEqualTo("已原路退回");
        assertThat(get(first, "/customer/reservations?tab=TIMED_OUT").get("total").asInt()).isOne();
        assertThat(get(first, "/customer/reservations?tab=FULFILLED").get("total").asInt()).isOne();
        assertThat(get(first, "/customer/reservations?tab=ACTIVE").get("total").asInt()).isZero();
        assertThat(get(first, "/customer/reservations?tab=ALL&page=2&size=2").get("total").asInt()).isEqualTo(3);
        assertThat(get(first, "/customer/reservations?tab=ALL&page=2&size=2").get("items").size()).isOne();

        // 收班校验：有效预约 / 使用中球台都会阻止收班
        assertThat(call(first, "POST", "/dev/store/close", Map.of(), 409).asText()).isEqualTo("ACTIVE_RESERVATION_EXISTS");
        post(first, "/dev/staff/sessions/01/close", Map.of());
        var session = post(first, "/dev/staff/sessions", Map.of("tableCode", "03"));
        assertThat(session.get("tableCode").asText()).isEqualTo("03");
        assertThat(table(get(first, "/customer/map"), "03").get("state").asText()).isEqualTo("OCCUPIED");
        assertThat(call(first, "POST", "/dev/staff/sessions", Map.of("tableCode", "03"), 409).asText())
                .isEqualTo("TABLE_NOT_AVAILABLE");
        post(first, "/dev/staff/sessions/03/close", Map.of());
        assertThat(table(get(first, "/customer/map"), "03").get("state").asText()).isEqualTo("FREE");

        // 押金配置
        assertThat(post(first, "/dev/store/deposit", Map.of("amount", "28")).get("depositAmount").asText()).isEqualTo("28.00");
        assertThat(get(first, "/customer/tables/03").get("depositAmount").asText()).isEqualTo("28.00");
        assertThat(call(first, "POST", "/dev/store/deposit", Map.of("amount", "0"), 422).asText()).isEqualTo("AMOUNT_INVALID");
        assertThat(post(first, "/dev/store/deposit", Map.of("amount", "20")).get("depositAmount").asText()).isEqualTo("20.00");

        // 无有效预约 / 无使用中球台后可以收班；待支付单随收班关闭
        db.update("DELETE FROM table_occupancy");
        db.update("DELETE FROM consumption_order");
        db.update("UPDATE booking SET status='CANCELLED' WHERE status='ACTIVE'");
        var pending = reserve(first, "06");
        assertThat(pending.get("status").asText()).isEqualTo("WAIT_PAY");
        assertThat(call(first, "POST", "/dev/store/close", Map.of(), 409).asText()).isEqualTo("BUSINESS_DAY_NOT_ENDED");
        clock.advanceMinutes(1440);
        var closed = post(first, "/dev/store/close", Map.of());
        assertThat(closed.get("closedPending").asInt()).isZero();
        assertThat(get(first, "/customer/reservations/" + pending.get("bookingId").asText()).get("status").asText())
                .isEqualTo("PAY_CLOSED");
        assertThat(get(first, "/customer/home").get("store").get("statusText").asText()).isEqualTo("休息中");
        assertThat(call(first, "POST", "/dev/store/close", Map.of(), 409).asText()).isEqualTo("BUSINESS_DAY_NOT_OPEN");
        var reopened = post(first, "/dev/store/open", Map.of());
        assertThat(reopened.get("alreadyOpen").asBoolean()).isFalse();
        assertThat(get(first, "/customer/home").get("store").get("statusText").asText()).isEqualTo("营业中");
        assertThat(post(first, "/dev/store/open", Map.of()).get("alreadyOpen").asBoolean()).isTrue();
    }
}

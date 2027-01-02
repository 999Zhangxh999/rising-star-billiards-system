package com.billiard.manage.customer;

import com.billiard.manage.booking.BookingService;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.AdjustableClock;
import com.billiard.manage.common.BusinessError;
import com.billiard.manage.common.Store;
import java.sql.Date;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.billiard.manage.common.BusinessError.*;

/**
 * 演示 / 模拟接口（仅 dev、test 环境）：对应原型里「吧台 / 门店」一侧的动作。
 *  - 服务端时钟设置与快进（验证 23:58 支付截止 24:00、倒计时到期）
 *  - 开班 / 收班（对应「未打卡不可预约」）
 *  - 吧台验券、现场开台、暂停/恢复预约、处理申诉
 *  - 退款模式（SUCCESS 立即到账 / REFUNDING 原路退回中）、押金配置、重置演示数据
 */
@Service
@org.springframework.context.annotation.Conditional(MemorySandbox.class)
public class PortalDevService {
    private static final List<String> WIPE_TABLES = List.of(
            "booking_appeal", "table_occupancy", "consumption_order", "refund_order", "payment_order",
            "booking", "attendance_record", "business_day", "customer", "audit_log", "command_receipt");

    private final PortalMapper mapper;
    private final PortalService portal;
    private final BookingService bookings;
    private final Store store;
    private final DayService days;
    private final Clock clock;
    private final JdbcTemplate jdbc;

    public PortalDevService(PortalMapper mapper, PortalService portal, BookingService bookings, Store store,
                            DayService days, Clock clock, JdbcTemplate jdbc) {
        this.mapper = mapper;
        this.portal = portal;
        this.bookings = bookings;
        this.store = store;
        this.days = days;
        this.clock = clock;
        this.jdbc = jdbc;
    }

    /* ------------------------------ 时钟 ------------------------------ */

    public Map<String, Object> currentTime() {
        return PortalService.map("serverTime", store.now(), "offsetSeconds", offsetSeconds());
    }

    private long offsetSeconds() {
        return clock instanceof AdjustableClock adjustable ? adjustable.offsetSeconds() : 0;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> setClock(Map<String, Object> input) {
        if (!(clock instanceof AdjustableClock adjustable)) {
            throw new BusinessError(409, "CLOCK_NOT_CONTROLLABLE", "当前环境不支持通过接口调整时钟");
        }
        var before = store.now();
        if (input != null && input.containsKey("now")) {
            Object now = input.get("now");
            if (now == null) adjustable.reset();
            else adjustable.setTime(parseTime(now));
        }
        if (input != null && input.get("advanceSeconds") != null) {
            double seconds;
            Object raw = input.get("advanceSeconds");
            try {
                seconds = raw instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(raw).trim());
            } catch (NumberFormatException e) {
                throw new BusinessError(422, "CLOCK_INVALID", "快进秒数无效");
            }
            if (Double.isNaN(seconds) || Double.isInfinite(seconds)) {
                throw new BusinessError(422, "CLOCK_INVALID", "快进秒数无效");
            }
            adjustable.advance(Duration.ofMillis(Math.round(seconds * 1000)));
        }
        bookings.expire();
        return PortalService.map("previousServerTime", before, "serverTime", store.now(), "offsetSeconds", offsetSeconds());
    }

    /** 支持：epoch 毫秒数、"yyyy-MM-ddTHH:mm[:ss]"（按 +08:00）、带时区的 ISO 时间、"HH:mm[:ss]"（今天）。 */
    private LocalDateTime parseTime(Object raw) {
        if (raw instanceof Number n) {
            double d = n.doubleValue();
            if (Double.isNaN(d) || Double.isInfinite(d)) throw new BusinessError(422, "CLOCK_INVALID", "时间数值无效");
            return LocalDateTime.ofInstant(Instant.ofEpochMilli((long) d), clock.getZone());
        }
        String s = raw == null ? "" : String.valueOf(raw).trim();
        if (s.isEmpty()) throw new BusinessError(422, "CLOCK_INVALID", "时间格式无效");
        try {
            if (s.matches(".*(Z|[+-][0-9]{2}:?[0-9]{2})$")) {
                return OffsetDateTime.parse(s).atZoneSameInstant(clock.getZone()).toLocalDateTime();
            }
            if (s.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9]{2}:[0-9]{2}(:[0-9]{2})?)?")) {
                String v = s.replace(' ', 'T');
                if (v.length() == 10) v += "T00:00:00";
                else if (v.length() == 16) v += ":00";
                return LocalDateTime.parse(v);
            }
            if (s.matches("[0-9]{2}:[0-9]{2}(:[0-9]{2})?")) {
                String v = s.length() == 5 ? s + ":00" : s;
                return LocalDateTime.of(LocalDate.now(clock), LocalTime.parse(v));
            }
        } catch (DateTimeParseException e) {
            throw new BusinessError(422, "CLOCK_INVALID", "时间格式无效");
        }
        throw new BusinessError(422, "CLOCK_INVALID", "时间格式无效，请使用 2026-12-28T23:50:00 或 HH:mm");
    }

    /* ------------------------------ 开班 / 收班 ------------------------------ */

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> openStore() {
        bookings.expire();
        var t = store.now();
        var today = t.toLocalDate();
        var day = days.current();
        if (day != null) {
            if (day.businessDate().equals(today)) {
                return PortalService.map("businessDayId", day.id(), "businessDate", day.businessDate(),
                        "openedAt", day.openedAt(), "alreadyOpen", true, "serverTime", t);
            }
            throw new BusinessError(409, "BUSINESS_DAY_NEED_CLOSE", "上一营业日尚未收班，请先收班");
        }
        var opened = days.clockIn("staff01");
        store.audit("staff01", "OPEN_DAY", opened.id(), null, today.toString(), null);
        return PortalService.map("businessDayId", opened.id(), "businessDate", opened.businessDate(),
                "openedAt", opened.openedAt(), "alreadyOpen", false, "serverTime", t);
    }

    /** 收班：不得有有效预约或使用中球台（与 DayService.close 的校验一致）；待支付单随之关闭。 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> closeStore() {
        bookings.expire();
        var t = store.now();
        var day = days.current();
        if (day == null) throw new BusinessError(409, "BUSINESS_DAY_NOT_OPEN", "当前没有营业中的营业日");
        if (mapper.countActiveInDay(day.id()) > 0) {
            throw new BusinessError(409, "ACTIVE_RESERVATION_EXISTS", "尚有有效预约，不能收班");
        }
        if (mapper.countInUse() > 0) throw new BusinessError(409, "TABLE_IN_USE", "尚有使用中的球台，不能收班");
        int pending = mapper.countPendingInDay(day.id());
        check(!t.isBefore(day.businessDate().plusDays(1).atStartOfDay()),
                "BUSINESS_DAY_NOT_ENDED", "当天24:00前不能收班");
        bookings.closePending(day.id());
        check(mapper.closeDay(day.id(), t) == 1, "BUSINESS_DAY_CLOSED", "已收班");
        mapper.clockOutDay(day.id(), t);
        store.audit("staff01", "CLOSE_DAY", day.id(), null, "CLOSED", "已清台、无使用中球台、确认收班");
        return PortalService.map("businessDayId", day.id(), "closedAt", t, "closedPending", pending, "serverTime", t);
    }

    /* ------------------------------ 现场开台 / 关台 / 暂停 ------------------------------ */

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> openSession(String tableCode) {
        bookings.expire();
        var t = store.now();
        String key = tableCode == null ? "" : tableCode.trim();
        validate(!key.isEmpty(), "TABLE_REQUIRED", "请指定球台");
        var table = mapper.table(key);
        if (table == null) throw new BusinessError(404, "TABLE_NOT_FOUND", "球台不存在");
        check(table.enabled(), "TABLE_NOT_AVAILABLE", "该球台已停用");
        var day = days.current();
        check(day != null && day.accepts(t), "BUSINESS_DAY_NOT_OPEN", "门店未营业，请先开班");
        check(table.kind() == null, "TABLE_NOT_AVAILABLE", "该球台当前不可开台");
        String id = Store.id();
        mapper.insertSession(id, day.id(), table.tableId(), t, store.nextOrderNo(day.id()));
        mapper.takeOccupancy(table.tableId(), "SESSION_REGULAR", id);
        store.audit("staff01", "OPEN_SESSION", table.tableId(), null, null, null);
        return PortalService.map("tableCode", table.tableCode(), "startedAt", t, "plannedEndAt", null, "serverTime", t);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> closeSession(String tableCode) {
        bookings.expire();
        var t = store.now();
        String key = tableCode == null ? "" : tableCode.trim();
        var table = mapper.table(key);
        if (table == null) throw new BusinessError(404, "TABLE_NOT_FOUND", "球台不存在");
        if (table.kind() == null || "BOOKING".equals(table.kind())) {
            throw new BusinessError(409, "NO_ACTIVE_SESSION", "该球台没有现场开台记录");
        }
        check(mapper.endSession(table.refId(), t) == 1, "NO_ACTIVE_SESSION", "该球台没有现场开台记录");
        check(mapper.releaseOccupancy(table.tableId(), table.refId()) == 1, "VERSION_CONFLICT", "原占用已变更");
        store.audit("staff01", "CLOSE_SESSION", table.tableId(), null, null, null);
        return PortalService.map("tableCode", table.tableCode(), "endedAt", t, "serverTime", t);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> pauseTable(String tableCode, boolean paused) {
        var t = store.now();
        var table = mapper.table(tableCode == null ? "" : tableCode.trim());
        if (table == null) throw new BusinessError(404, "TABLE_NOT_FOUND", "球台不存在");
        mapper.setPaused(table.tableId(), paused);
        store.audit("staff01", paused ? "PAUSE" : "RESUME", table.tableId(), !paused, paused, null);
        return PortalService.map("tableCode", table.tableCode(), "reservationPaused", paused, "serverTime", t);
    }

    /* ------------------------------ 门店配置 ------------------------------ */

    public Map<String, Object> setRefundMode(String mode) {
        String m = mode == null ? "" : mode.trim().toUpperCase(Locale.ROOT);
        validate("SUCCESS".equals(m) || "REFUNDING".equals(m), "REFUND_MODE_INVALID", "退款模式只能为 SUCCESS 或 REFUNDING");
        mapper.setRefundMode(m);
        return PortalService.map("refundMode", m);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> setDeposit(String amount) {
        var value = store.configure("admin01", amount == null ? null : amount.trim());
        return PortalService.map("depositAmount", value);
    }

    /* ------------------------------ 吧台验券（dev 模拟） ------------------------------ */

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> verify(String tail, String tableCode, boolean late) {
        var b = bookings.verifyByTail(tail, tableCode, late, "staff01");
        return portal.ticketById(b.id());
    }

    /* ------------------------------ 申诉处理（dev 模拟） ------------------------------ */

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> resolveAppeal(String appealId, String result, String note) {
        var response = portal.resolveAppeal(appealId, result, note, "staff01");
        var booking = mapper.appeal(appealId).bookingId();
        if ("ACCEPTED".equals(response.get("status"))) confirmRefund(booking);
        return response;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> confirmRefund(String bookingId) {
        store.maintenance(() -> {
            if (mapper.confirmRefund(bookingId) == 1) {
                mapper.clearRefundTask(bookingId);
                store.audit("system", "REFUND_CONFIRMED", bookingId, "REFUNDING", "SUCCESS", "仅沙盒模拟到账");
            }
            bookings.offsetRefund(bookingId);
            check(bookings.refunded(bookingId), "REFUND_NOT_FOUND", "没有可确认的退款");
        });
        return PortalService.map("bookingId", bookingId, "refundStatus", "SUCCESS");
    }

    /* ------------------------------ 重置演示数据 ------------------------------ */

    /**
     * 重置为与原型一致的状态分布：
     *  - 01/02/05/07/11 使用中；08 暂停预约；04/09/10 已被其他顾客预约；03/06 空闲可预约
     *  - 小林(1234) 有 3 张历史票根：已验券、已超时（押金已扣除）、已取消（押金已退回）
     * 注意：重置会清空 customer 表，之前用临时四位码登录的会话将失效，请用 1234 / 5678 / 9012 / 5566 重新进入。
     */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> reset() {
        if (clock instanceof AdjustableClock adjustable) adjustable.reset();
        check(Boolean.TRUE.equals(jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<Boolean>)
                c -> c.getMetaData().getURL().startsWith("jdbc:h2:mem:"))), "RESET_FORBIDDEN", "仅限内存沙盒");
        jdbc.update("DELETE FROM table_transfer");
        jdbc.update("DELETE FROM consumption_order WHERE source_group_id IS NOT NULL");
        for (String table : WIPE_TABLES) jdbc.update("DELETE FROM " + table);
        jdbc.update("UPDATE billiard_table SET reservation_paused = CASE WHEN code='08' THEN TRUE ELSE FALSE END, enabled=TRUE");
        jdbc.update("UPDATE store_config SET deposit_amount=20.00, refund_mode='SUCCESS' WHERE id=1");
        var now = store.now();
        seed(now);
        return PortalService.map("reset", true, "serverTime", now);
    }

    private LocalDateTime capToday(LocalDateTime target, LocalDate today) {
        var end = today.plusDays(1).atStartOfDay();
        return target.isBefore(end) ? target : end;
    }

    private void seed(LocalDateTime now) {
        LocalDate today = now.toLocalDate();
        jdbc.update("INSERT INTO customer(id,phone,nickname,phone_authorized) VALUES(?,?,?,TRUE)", "wx-1234", "10000001234", "小林");
        jdbc.update("INSERT INTO customer(id,phone,nickname,phone_authorized) VALUES(?,?,?,TRUE)", "wx-5678", "13900004102", "阿远");
        jdbc.update("INSERT INTO customer(id,phone,nickname,phone_authorized) VALUES(?,?,?,TRUE)", "wx-9012", "13700007756", "老陈");
        jdbc.update("INSERT INTO customer(id,phone,nickname,phone_authorized) VALUES(?,?,?,TRUE)", "wx-5566", "13600005566", "大刘");

        String dayId = "day-" + today;
        LocalDateTime openedAt = now.isBefore(today.atTime(10, 0)) ? now : today.atTime(10, 0);
        jdbc.update("INSERT INTO business_day(id,business_date,opened_by,opened_at,closed_at) VALUES(?,?,?,?,NULL)",
                dayId, Date.valueOf(today), "staff01", openedAt);
        jdbc.update("INSERT INTO attendance_record(business_day_id,staff_id,clock_in_at) VALUES(?,?,?)",
                dayId, "staff01", openedAt);

        Map<String, Integer> sessions = new LinkedHashMap<>();
        sessions.put("01", 42);
        sessions.put("02", 55);
        sessions.put("05", 28);
        sessions.put("07", 35);
        sessions.put("11", 22);
        for (var e : sessions.entrySet()) {
            String tableId = tableIdOf(e.getKey());
            String orderId = "seed-session-" + today + "-" + e.getKey();
            jdbc.update("INSERT INTO consumption_order(id,business_day_id,table_id,type,channel,started_at,opened_by,daily_no) VALUES(?,?,?,'REGULAR','REGULAR',?,?,?)",
                    orderId, dayId, tableId, now.minusMinutes(e.getValue()), "staff01", store.nextOrderNo(dayId));
            jdbc.update("INSERT INTO table_occupancy(table_id,kind,ref_id) VALUES(?,?,?)", tableId, "SESSION_REGULAR", orderId);
        }

        Object[][] others = {
                {"04", "wx-5678", "阿远", 8},
                {"09", "wx-9012", "老陈", 12},
                {"10", "wx-5566", "大刘", 4}};
        for (Object[] o : others) {
            String code = (String) o[0];
            int paidAgo = (Integer) o[3];
            String tableId = tableIdOf(code);
            LocalDateTime paidAt = now.minusMinutes(paidAgo);
            String id = "seed-active-" + today + "-" + code;
            String payNo = "PAY-SEED-" + today + "-" + code;
            jdbc.update("""
                    INSERT INTO booking(id,business_day_id,table_id,customer_id,name,status,created_at,pay_deadline,expires_at,deposit_amount,daily_no)
                    VALUES(?,?,?,?,?,'ACTIVE',?,?,?,20.00,?)
                    """, id, dayId, tableId, o[1], o[2], paidAt.minusMinutes(1), capToday(paidAt.minusMinutes(1).plusMinutes(BookingService.PAY_MINUTES), today), capToday(paidAt.plusMinutes(30), today), store.nextBookingNo(dayId));
            jdbc.update("INSERT INTO payment_order(payment_no,booking_id,amount,status,paid_at) VALUES(?,?,20.00,'SUCCESS',?)",
                    payNo, id, paidAt);
            jdbc.update("INSERT INTO table_occupancy(table_id,kind,ref_id) VALUES(?,?,?)", tableId, "BOOKING", id);
        }

        Object[][] history = {
                {2, "03", "FULFILLED", null, "SUCCESS", "FULFILLED"},
                {4, "06", "TIMED_OUT", "20.00", null, null},
                {6, "03", "CANCELLED", null, "SUCCESS", "CANCELLED"}};
        for (Object[] h : history) {
            int daysAgo = (Integer) h[0];
            String code = (String) h[1];
            String status = (String) h[2];
            String revenue = (String) h[3];
            String refundStatus = (String) h[4];
            String refundReason = (String) h[5];
            LocalDate date = today.minusDays(daysAgo);
            String histDayId = "day-" + date;
            jdbc.update("INSERT INTO business_day(id,business_date,opened_by,opened_at,closed_at) VALUES(?,?,?,?,?)",
                    histDayId, Date.valueOf(date), "staff01", date.atTime(10, 0), date.atTime(23, 59));
            jdbc.update("INSERT INTO attendance_record(business_day_id,staff_id,clock_in_at,clock_out_at) VALUES(?,?,?,?)",
                    histDayId, "staff01", date.atTime(10, 0), date.atTime(23, 59));
            String tableId = tableIdOf(code);
            String id = "seed-history-" + date + "-" + code;
            String payNo = "PAY-SEED-" + date + "-" + code;
            LocalDateTime createdAt = date.atTime(19, 10);
            LocalDateTime paidAt = date.atTime(19, 12);
            LocalDateTime expiresAt = date.atTime(19, 42);
            LocalDateTime timedOutAt = "TIMED_OUT".equals(status) ? expiresAt : null;
            LocalDateTime cancelledAt = "CANCELLED".equals(status) ? date.atTime(19, 20) : null;
            LocalDateTime fulfilledAt = "FULFILLED".equals(status) ? expiresAt : null;
            jdbc.update("""
                    INSERT INTO booking(id,business_day_id,table_id,customer_id,name,status,created_at,pay_deadline,expires_at,
                        timed_out_at,cancelled_at,fulfilled_at,deposit_amount,deposit_revenue,daily_no)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,20.00,?,1)
                    """, id, histDayId, tableId, "wx-1234", "小林", status, createdAt, createdAt.plusMinutes(BookingService.PAY_MINUTES),
                    expiresAt, timedOutAt, cancelledAt, fulfilledAt, revenue == null ? null : new java.math.BigDecimal(revenue));
            jdbc.update("INSERT INTO payment_order(payment_no,booking_id,amount,status,paid_at) VALUES(?,?,20.00,'SUCCESS',?)",
                    payNo, id, paidAt);
            if (refundStatus != null) {
                LocalDateTime refundAt = "CANCELLED".equals(status) ? cancelledAt : fulfilledAt;
                jdbc.update("INSERT INTO refund_order(id,booking_id,payment_no,amount,status,reason,created_at) VALUES(?,?,?,20.00,?,?,?)",
                        "seed-refund-" + date + "-" + code, id, payNo, refundStatus, refundReason, refundAt);
            }
        }
    }

    private String tableIdOf(String code) {
        return jdbc.queryForObject("SELECT id FROM billiard_table WHERE code=?", String.class, code);
    }
}

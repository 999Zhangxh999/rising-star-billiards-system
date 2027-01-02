package com.billiard.manage.customer;

import com.billiard.manage.auth.AuthService;
import com.billiard.manage.booking.BookingService;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.Store;
import com.billiard.manage.payment.PaymentService;
import com.billiard.manage.table.TableService;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import static com.billiard.manage.common.BusinessError.validate;

/**
 * 顾客端查询视图与写入编排（对应 84 屏原型：首页、门店、2.5D 选台地图、球台详情、收银台、票根、押金申诉）。
 *
 * 球台展示状态由「当前事实」实时推导（不落库）：
 *   未开放(enabled=false)            -> CLOSED 暂不可约
 *   被现场开台占用(session)           -> OCCUPIED 已占用
 *   被预约占用(booking)：是我的        -> HELD 已保留 / 是别人的 -> RESERVED 已预约
 *   暂停预约(reservation_paused)      -> PAUSED 暂停预约（已有预约仍保留）
 *   门店未营业 / 不在当日              -> CLOSED 暂不可约
 *   其余                             -> FREE 可预约
 */
@Service
public class PortalService {
    private static final java.time.ZoneId ZONE = java.time.ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter MM_DD = DateTimeFormatter.ofPattern("MMdd");
    private static final Duration APPEAL_WINDOW = Duration.ofDays(PortalPolicy.APPEAL_WINDOW_DAYS);

    private static final Map<String, List<String>> TABS = Map.of(
            "WAIT_PAY", List.of("WAIT_PAY"), "PAY_CLOSED", List.of("PAY_CLOSED"),
            "ALL", List.of("WAIT_PAY", "PAY_CLOSED", "ACTIVE", "FULFILLED", "FULFILLED_LATE", "CANCELLED", "TIMED_OUT", "PAY_CONFLICT"),
            "ACTIVE", List.of("ACTIVE"),
            "FULFILLED", List.of("FULFILLED", "FULFILLED_LATE"),
            "CANCELLED", List.of("CANCELLED"),
            "TIMED_OUT", List.of("TIMED_OUT"),
            "PAY_CONFLICT", List.of("PAY_CONFLICT"));

    private final PortalMapper mapper;
    private final Store store;
    private final DayService days;
    private final TableService tables;
    private final BookingService bookings;
    private final PaymentService payments;
    private final AuthService auth;

    public PortalService(PortalMapper mapper, Store store, DayService days, TableService tables,
                         BookingService bookings, PaymentService payments, AuthService auth) {
        this.mapper = mapper;
        this.store = store;
        this.days = days;
        this.tables = tables;
        this.bookings = bookings;
        this.payments = payments;
        this.auth = auth;
    }

    /* ------------------------------ 小工具 ------------------------------ */

    static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    static String hhmm(LocalDateTime t) {
        return t == null ? null : t.format(HH_MM);
    }

    static String mmdd(LocalDate d) {
        return d.format(MM_DD);
    }

    static String dateLabel(LocalDate d) {
        return d == null ? null : d.getMonthValue() + "月" + d.getDayOfMonth() + "日";
    }

    /** 剩余秒数（向上取整，最小 0）。 */
    static int remainingSeconds(LocalDateTime deadline, LocalDateTime now) {
        if (deadline == null) return 0;
        long ms = Duration.between(now, deadline).toMillis();
        return (int) Math.max(0, Math.ceil(ms / 1000.0));
    }

    /** 剩余时长 mm:ss；超过 1 小时按 h:mm:ss。 */
    static String durationLabel(Integer totalSeconds) {
        if (totalSeconds == null) return null;
        int s = Math.max(0, totalSeconds);
        int h = s / 3600, m = (s % 3600) / 60, sec = s % 60;
        return h > 0 ? h + String.format(":%02d:%02d", m, sec) : String.format("%02d:%02d", m, sec);
    }

    static String codeOf(String customerId) {
        return customerId != null && customerId.startsWith("wx-") ? customerId.substring(3) : customerId;
    }

    static String ticketNo(String tableCode, LocalDate businessDate) {
        return businessDate == null ? null : mmdd(businessDate) + "-" + tableCode;
    }

    static String ticketNo(PortalMapper.TicketRow row) {
        return ticketNo(row.tableCode(), row.businessDate());
    }

    /* ------------------------------ 个人资料 / 手机号授权 ------------------------------ */

    Map<String, Object> profile(String actor) {
        var p = auth.profile(actor);
        boolean authorized = p.phoneAuthorized() && p.phone() != null && !p.phone().isEmpty();
        String phone = p.phone();
        return map("id", p.id(), "role", "CUSTOMER", "code", codeOf(p.id()), "nickname", p.nickname(),
                "phoneAuthorized", authorized,
                "phoneMasked", authorized ? AuthService.maskPhone(phone) : null,
                "phoneLast4", authorized ? phone.substring(phone.length() - 4) : null);
    }

    public Map<String, Object> me(String actor) {
        return map("user", profile(actor), "serverTime", store.now());
    }

    public Map<String, Object> authorizePhone(String actor, String code) {
        auth.authorizePhone(actor, code);
        return map("user", profile(actor), "serverTime", store.now());
    }

    public Map<String, Object> updateNickname(String actor, String nickname) {
        auth.updateNickname(actor, nickname);
        return map("user", profile(actor), "serverTime", store.now());
    }

    /* ------------------------------ 门店 / 首页 / 地图 / 球台详情 ------------------------------ */

    private Map<String, Object> storeView(LocalDateTime now) {
        return storeView(days.availability(days.current(), now));
    }

    private Map<String, Object> storeView(DayService.Availability availability) {
        boolean accepting = availability.accepting();
        return map("name", PortalPolicy.STORE_NAME,
                "counterOnline", availability.counterOnline(),
                "bookingWindowOpen", availability.bookingWindowOpen(),
                "bookingHint", availability.bookingHint(),
                "status", accepting ? "OPEN" : "CLOSED",
                "statusText", accepting ? "营业中" : "休息中",
                "accepting", accepting,
                "depositAmount", store.deposit(),
                "holdMinutes", PortalPolicy.HOLD_MINUTES,
                "payMinutes", PortalPolicy.PAY_MINUTES,
                "address", null, "phone", null, "hours", "10:00–24:00",
                "contactNote", PortalPolicy.STORE_CONTACT_NOTE);
    }

    private String activeIdOf(String actor) {
        var active = mapper.activeTicket(actor);
        return active == null ? null : active.id();
    }

    /** 首页 / 地图顶部「已为你保留 03 号台 剩余 24:36」。 */
    Map<String, Object> activeSummary(String actor, LocalDateTime t) {
        var row = mapper.activeTicket(actor);
        if (row == null) return null;
        int remaining = remainingSeconds("WAIT_PAY".equals(row.status()) ? row.payDeadline() : row.expiresAt(), t);
        var type = PortalPolicy.tableType(row.tableType());
        return map("status", row.status(), "payDeadline", row.payDeadline(), "bookingId", row.id(), "dailyNo", row.dailyNo(), "ticketNo", ticketNo(row), "tableId", row.tableId(),
                "tableCode", row.tableCode(), "typeCode", type.code(), "typeLabel", type.label(), "ballKind", type.ballKind(),
                "expiresAt", row.expiresAt(), "arriveBy", hhmm(row.expiresAt()),
                "remainingSeconds", remaining, "remainingLabel", durationLabel(remaining),
                "depositAmount", row.depositAmount());
    }

    public Map<String, Object> home(String actor) {
        var t = store.now();
        bookings.expire();
        int queueCount = mapper.countActiveUnexpired(t) + mapper.countInUse();
        return map("store", storeView(t), "user", profile(actor), "active", activeSummary(actor, t),
                "notice", PortalPolicy.notices(), "bookingRules", PortalPolicy.bookingRules(),
                "queueCount", queueCount, "serverTime", t);
    }

    public Map<String, Object> storePage(String actor) {
        var t = store.now();
        bookings.expire();
        return map("store", storeView(t), "notice", PortalPolicy.notices(),
                "bookingRules", PortalPolicy.bookingRules(), "serverTime", t);
    }

    /** 2.5D 选台地图：每张台的展示状态、谁在打（占用起止）、仅本人可见自己的预约称呼。 */
    private Map<String, Object> tableItem(PortalMapper.TableRow row, String actor, LocalDateTime t,
                                          boolean accepting, boolean phoneAuthorized, String myActiveId) {
        var type = PortalPolicy.tableType(row.tableType());
        String kind = row.kind();
        String state;
        String reserverName = null;
        LocalDateTime reserverExpires = null;
        boolean pending = false;
        if (!row.enabled()) {
            state = "CLOSED";
        } else if (kind != null && !"BOOKING".equals(kind)) {
            state = "OCCUPIED";
        } else if (kind != null) {
            var b = mapper.ticket(row.refId());
            boolean mine = b != null && b.customerId().equals(actor);
            state = mine ? "HELD" : "RESERVED";
            pending = b != null && "WAIT_PAY".equals(b.status());
            reserverName = mine ? b.name() : null;
            reserverExpires = b == null ? null : b.expiresAt();
        } else if (row.reservationPaused()) {
            state = "PAUSED";
        } else if (!accepting) {
            state = "CLOSED";
        } else {
            state = "FREE";
        }

        boolean canReserve = false;
        String blockReason = null;
        switch (state) {
            case "FREE" -> {
                if (!accepting) blockReason = "STORE_CLOSED";
                else if (!phoneAuthorized) blockReason = "PHONE_NOT_AUTHORIZED";
                else if (myActiveId != null) blockReason = "HAS_ACTIVE_BOOKING";
                else canReserve = true;
            }
            case "CLOSED" -> blockReason = row.enabled() ? "STORE_CLOSED" : "TABLE_CLOSED";
            case "OCCUPIED" -> blockReason = "TABLE_IN_USE";
            case "RESERVED" -> blockReason = "TABLE_RESERVED";
            case "PAUSED" -> blockReason = "TABLE_PAUSED";
            case "HELD" -> blockReason = "MY_ACTIVE_BOOKING";
            default -> { }
        }

        String action = "NONE";
        if ("FREE".equals(state) && canReserve) action = "RESERVE";
        else if ("FREE".equals(state) && "PHONE_NOT_AUTHORIZED".equals(blockReason)) action = "AUTHORIZE_PHONE";
        else if ("FREE".equals(state) && "HAS_ACTIVE_BOOKING".equals(blockReason)) action = "VIEW_ACTIVE";
        else if ("HELD".equals(state)) action = "VIEW_TICKET";

        boolean reserved = "RESERVED".equals(state);
        return map("id", row.tableId(), "code", row.tableCode(), "typeCode", type.code(), "typeLabel", type.label(),
                "ballKind", type.ballKind(), "mapX", row.mapX(), "mapY", row.mapY(),
                "enabled", row.enabled(), "reservationPaused", row.reservationPaused(),
                "state", state, "pendingPayment", pending, "stateText", pending ? "待支付锁台" : PortalPolicy.TABLE_STATE_TEXT.get(state),
                "canReserve", canReserve, "blockReason", blockReason, "action", action,
                "reserverName", reserverName,
                "expiresAt", reserved ? reserverExpires : null,
                "arriveBy", reserved ? hhmm(reserverExpires) : null,
                "remainingSeconds", reserved && reserverExpires != null ? remainingSeconds(reserverExpires, t) : null,
                "occupiedSinceLabel", row.occupiedSince() == null ? null : hhmm(row.occupiedSince()),
                "occupiedUntilLabel", row.occupiedUntil() == null ? null : hhmm(row.occupiedUntil()));
    }

    public Map<String, Object> map(String actor) {
        var t = store.now();
        bookings.expire();
        var p = auth.profile(actor);
        var availability = days.availability(days.current(), t);
        boolean accepting = availability.accepting();
        boolean phoneAuthorized = p.phoneAuthorized() && p.phone() != null && !p.phone().isEmpty();
        String myActiveId = activeIdOf(actor);
        var items = mapper.tables().stream()
                .map(row -> tableItem(row, actor, t, accepting, phoneAuthorized, myActiveId))
                .toList();
        return map("businessDate", t.toLocalDate(), "dateLabel", dateLabel(t.toLocalDate()),
                "accepting", accepting, "store", storeView(availability), "myActive", activeSummary(actor, t),
                "canReserve", accepting && phoneAuthorized && myActiveId == null,
                "tables", items, "serverTime", t);
    }

    public Map<String, Object> tableDetail(String actor, String idOrCode) {
        var t = store.now();
        bookings.expire();
        var row = mapper.table(idOrCode == null ? "" : idOrCode.trim());
        if (row == null) throw new com.billiard.manage.common.BusinessError(404, "TABLE_NOT_FOUND", "球台不存在");
        var p = auth.profile(actor);
        boolean phoneAuthorized = p.phoneAuthorized() && p.phone() != null && !p.phone().isEmpty();
        boolean accepting = days.accepting(days.current(), t);
        var item = tableItem(row, actor, t, accepting, phoneAuthorized, activeIdOf(actor));
        item.put("depositAmount", store.deposit());
        item.put("holdMinutes", PortalPolicy.HOLD_MINUTES);
        item.put("payMinutes", PortalPolicy.PAY_MINUTES);
        item.put("accepting", accepting);
        item.put("myActive", activeSummary(actor, t));
        item.put("bookingRules", PortalPolicy.bookingRules());
        item.put("serverTime", t);
        return item;
    }

    /* ------------------------------ 票根 / 预约详情 ------------------------------ */

    static String depositStateOf(PortalMapper.TicketRow row) {
        String st = row.status();
        String rs = row.refundStatus();
        if ("WAIT_PAY".equals(st) || "PAY_CLOSED".equals(st)) return "UNPAID";
        if ("TIMED_OUT".equals(st) || "FULFILLED_LATE".equals(st)) {
            if ("SUCCESS".equals(rs)) return "REFUNDED";
            if ("REFUNDING".equals(rs)) return "REFUNDING";
            return "FORFEITED";
        }
        if ("SUCCESS".equals(rs)) return "REFUNDED";
        if ("REFUNDING".equals(rs)) return "REFUNDING";
        return "PAID";
    }

    static List<String> availableAppealReasons(PortalMapper.TicketRow row, LocalDateTime now, boolean hasOpenAppeal) {
        List<String> reasons = new ArrayList<>();
        if (hasOpenAppeal) return reasons;
        if ("TIMED_OUT".equals(row.status()) && row.refundId() == null) {
            LocalDateTime since = row.timedOutAt() != null ? row.timedOutAt() : row.expiresAt();
            if (since != null && !now.isBefore(since) && Duration.between(since, now).compareTo(APPEAL_WINDOW) <= 0) reasons.add("OVERDUE_DISPUTE");
        }
        if (row.refundId() != null && row.refundCreatedAt() != null && !now.isBefore(row.refundCreatedAt())
                && Duration.between(row.refundCreatedAt(), now).compareTo(APPEAL_WINDOW) <= 0) {
            reasons.add("REFUND_NOT_RECEIVED");
        }
        return reasons;
    }

    static Map<String, Object> appealView(PortalMapper.AppealRow a, String ticketNo) {
        return map("appealId", a.id(), "bookingId", a.bookingId(), "ticketNo", ticketNo,
                "reason", a.reason(), "reasonText", PortalPolicy.APPEAL_REASONS.getOrDefault(a.reason(), a.reason()),
                "description", a.description(), "status", a.status(),
                "statusText", PortalPolicy.APPEAL_STATUS_TEXT.getOrDefault(a.status(), a.status()),
                "createdAt", a.createdAt(), "resolvedAt", a.resolvedAt(), "resolutionNote", a.resolutionNote());
    }

    /** 票根 / 预约详情统一视图（我的票根列表、票根详情、支付结果页共用）。 */
    Map<String, Object> ticketView(PortalMapper.TicketRow row, LocalDateTime t) {
        var type = PortalPolicy.tableType(row.tableType());
        String ticketNo = ticketNo(row);
        String depositState = depositStateOf(row);
        String depositStateText = PortalPolicy.DEPOSIT_STATE_TEXT.get(depositState);
        if ("WAIT_PAY".equals(row.status())) depositStateText = "待支付";
        if ("PAY_CLOSED".equals(row.status())) depositStateText = "未支付";
        var appeal = mapper.latestAppeal(row.id());
        boolean hasOpenAppeal = appeal != null && !"ACCEPTED".equals(appeal.status());
        Integer remaining = "ACTIVE".equals(row.status()) ? remainingSeconds(row.expiresAt(), t) : null;
        Integer payRemaining = "WAIT_PAY".equals(row.status()) ? remainingSeconds(row.payDeadline(), t) : null;
        String phone = row.phone() == null ? "" : row.phone();
        List<String> reasons = availableAppealReasons(row, t, hasOpenAppeal);
        return map(
                "bookingId", row.id(), "dailyNo", row.dailyNo(), "ticketNo", ticketNo, "businessDayId", row.businessDayId(),
                "maskedPhone", null, "depositRevenue", null, "refundOrderNo", row.refundId(), "mockPay", true,
                "businessDate", row.businessDate(), "dateLabel", dateLabel(row.businessDate()),
                "tableId", row.tableId(), "tableCode", row.tableCode(),
                "typeCode", type.code(), "typeLabel", type.label(), "ballKind", type.ballKind(),
                "name", row.name(), "phoneLast4", phone.isEmpty() ? null : phone.substring(phone.length() - 4),
                "paymentNo", row.paymentNo(),
                "status", row.status(), "statusText", PortalPolicy.BOOKING_STATUS_TEXT.getOrDefault(row.status(), row.status()),
                "depositState", depositState, "depositStateText", depositStateText, "depositAmount", row.depositAmount(),
                "refundStatus", row.refundStatus(),
                "refundStatusText", row.refundStatus() == null ? null : PortalPolicy.REFUND_STATUS_TEXT.get(row.refundStatus()),
                "conflictReason", row.conflictReason(),
                "conflictText", row.conflictReason() == null ? null : PortalPolicy.CONFLICT_TEXT.get(row.conflictReason()),
                // 时间线
                "createdAt", row.createdAt(), "paidAt", row.paidAt(),
                "payDeadline", row.payDeadline(), "payDeadlineLabel", hhmm(row.payDeadline()),
                "expiresAt", row.expiresAt(), "arriveBy", hhmm(row.expiresAt()),
                "timedOutAt", row.timedOutAt(), "cancelledAt", row.cancelledAt(),
                "fulfilledAt", row.fulfilledAt(), "fulfilledAtLabel", hhmm(row.fulfilledAt()),
                // 倒计时（按服务端时间计算，不允许客户端重新起算）
                "remainingSeconds", remaining, "remainingLabel", durationLabel(remaining),
                "payRemainingSeconds", payRemaining, "payRemainingLabel", durationLabel(payRemaining),
                // 可用操作
                "canCancel", "ACTIVE".equals(row.status()) && row.expiresAt() != null && t.isBefore(row.expiresAt()),
                "canPay", "WAIT_PAY".equals(row.status()) && t.isBefore(row.payDeadline()),
                "canAppeal", !reasons.isEmpty(), "appealReasons", reasons,
                "appeal", appeal == null ? null : appealView(appeal, ticketNo),
                "serverTime", t);
    }

    public Map<String, Object> ticket(String actor, String bookingId) {
        var t = store.now();
        bookings.expire();
        var row = mapper.ticket(bookingId);
        if (row == null || !row.customerId().equals(actor)) {
            throw new com.billiard.manage.common.BusinessError(404, "BOOKING_NOT_FOUND", "预约不存在");
        }
        return ticketView(row, t);
    }

    /** 员工侧（吧台/演示接口）按预约号取票根视图，不校验归属。 */
    public Map<String, Object> ticketById(String bookingId) {
        var t = store.now();
        bookings.expire();
        var row = mapper.ticket(bookingId);
        if (row == null) throw new com.billiard.manage.common.BusinessError(404, "BOOKING_NOT_FOUND", "预约不存在");
        return ticketView(row, t);
    }

    /** 当前有效预约：{booking: 票根视图或 null, serverTime}。 */
    public Map<String, Object> active(String actor) {
        var t = store.now();
        bookings.expire();
        var row = mapper.activeTicket(actor);
        return map("booking", row == null ? null : ticketView(row, t), "serverTime", t);
    }

    private static int parseInt(String raw, int fallback) {
        if (raw == null || raw.trim().isEmpty()) return fallback;
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            throw new com.billiard.manage.common.BusinessError(422, "INVALID_PAGE", "分页参数有误");
        }
    }

    /** 我的票根 / 我的预约列表（全部八种状态），按 tab 筛选并分页。 */
    public Map<String, Object> list(String actor, String tabInput, String pageInput, String sizeInput) {
        var t = store.now();
        bookings.expire();
        String tab = tabInput == null || tabInput.trim().isEmpty() ? "ALL" : tabInput.trim().toUpperCase(Locale.ROOT);
        List<String> statuses = TABS.get(tab);
        if (statuses == null) throw new com.billiard.manage.common.BusinessError(422, "TAB_INVALID", "不支持的筛选条件");
        int page = parseInt(pageInput, 1);
        int size = parseInt(sizeInput, 20);
        validate(page >= 1 && size >= 1 && size <= 100, "INVALID_PAGE", "分页参数有误");
        int total = mapper.ticketCount(actor, statuses);
        var items = mapper.ticketsOf(actor, statuses, size, (long) (page - 1) * size)
                .stream().map(r -> ticketView(r, t)).toList();
        return map("items", items, "total", total, "page", page, "size", size, "tab", tab, "serverTime", t);
    }

    /* ------------------------------ 写入编排（由 Controller 包在 Store.write 幂等事务里） ------------------------------ */

    public Map<String, Object> create(String actor, String tableId, String name, String expectedDepositAmount) {
        // Store.write holds the same lock used for the owner's configuration change and the booking snapshot.
        if (expectedDepositAmount != null) {
            com.billiard.manage.common.BusinessError.check(
                    store.deposit().compareTo(com.billiard.manage.common.Money.parse(expectedDepositAmount)) == 0,
                    "DEPOSIT_CHANGED", "预约押金已调整，请核对新金额后重新确认");
        }
        var created = bookings.create(actor, tableId, name);
        return ticketById(created.bookingId());
    }

    public Map<String, Object> cancel(String actor, String bookingId) {
        bookings.cancel(actor, bookingId);
        return ticketById(bookingId);
    }

    public Map<String, Object> cancelPayment(String actor, String paymentNo) {
        var detail = bookings.cancelPayment(actor, paymentNo);
        return ticketById(detail.bookingId());
    }

    public Map<String, Object> paySuccess(String actor, String paymentNo) {
        var detail = bookings.paymentSuccess(actor, paymentNo);
        return ticketById(detail.bookingId());
    }

    /* ------------------------------ 押金申诉 ------------------------------ */

    public Map<String, Object> createAppeal(String actor, String bookingId, String reasonInput, String descriptionInput) {
        bookings.expire();
        var t = store.now();
        var b = mapper.ticket(bookingId);
        if (b == null || !b.customerId().equals(actor)) {
            throw new com.billiard.manage.common.BusinessError(404, "BOOKING_NOT_FOUND", "预约不存在");
        }
        String reason = reasonInput == null ? "" : reasonInput.trim();
        if (!PortalPolicy.APPEAL_REASONS.containsKey(reason)) {
            throw new com.billiard.manage.common.BusinessError(422, "APPEAL_REASON_INVALID", "请选择申诉原因");
        }
        String description = descriptionInput == null ? null : descriptionInput.trim();
        if (description != null && description.isEmpty()) description = null;
        validate(description == null || description.length() <= 200, "APPEAL_DESCRIPTION_TOO_LONG", "问题描述最多 200 字");

        if (mapper.openAppeal(bookingId) != null) {
            throw new com.billiard.manage.common.BusinessError(409, "APPEAL_EXISTS", "该预约已有处理中的申诉");
        }
        if (!availableAppealReasons(b, t, false).contains(reason)) {
            if ("OVERDUE_DISPUTE".equals(reason)) {
                if (!"TIMED_OUT".equals(b.status()) || b.refundId() != null) {
                    throw new com.billiard.manage.common.BusinessError(409, "APPEAL_NOT_ALLOWED", "仅超时扣款的预约可提交该申诉");
                }
                throw new com.billiard.manage.common.BusinessError(409, "APPEAL_WINDOW_CLOSED",
                        "已超过 " + PortalPolicy.APPEAL_WINDOW_DAYS + " 天申诉期");
            }
            if ("REFUND_NOT_RECEIVED".equals(reason)) {
                if (b.refundId() == null) {
                    throw new com.billiard.manage.common.BusinessError(409, "APPEAL_NOT_ALLOWED", "该预约暂无可核对的退款记录");
                }
                throw new com.billiard.manage.common.BusinessError(409, "APPEAL_WINDOW_CLOSED",
                        "已超过 " + PortalPolicy.APPEAL_WINDOW_DAYS + " 天申诉期");
            }
            throw new com.billiard.manage.common.BusinessError(409, "APPEAL_NOT_ALLOWED", "该预约当前不支持此申诉原因");
        }
        var previous = mapper.latestAppeal(bookingId);
        if (previous != null && "REJECTED".equals(previous.status())) {
            throw new com.billiard.manage.common.BusinessError(409, "APPEAL_REJECTED", "该预约申诉已驳回，不可再次提交");
        }
        String id = Store.id();
        try {
            mapper.insertAppeal(id, bookingId, actor, reason, description, t);
        } catch (DuplicateKeyException e) {
            throw new com.billiard.manage.common.BusinessError(409, "APPEAL_EXISTS", "该预约已有处理中的申诉");
        }
        store.audit(actor, "APPEAL_CREATED", id, null, reason, description);
        return appealView(mapper.appeal(id), ticketNo(b));
    }

    public Map<String, Object> appeals(String actor) {
        var t = store.now();
        var items = mapper.appealsOf(actor).stream()
                .map(a -> appealView(a.base(), ticketNo(a.tableCode(), a.businessDate()))).toList();
        return map("items", items, "total", items.size(), "serverTime", t);
    }

    /** Approval initiates a refund. Only a confirmed refund offsets revenue. */
    public Map<String, Object> resolveAppeal(String appealId, String resultInput, String noteInput, String actor) {
        bookings.expire();
        var t = store.now();
        var a = mapper.appeal(appealId);
        if (a == null) throw new com.billiard.manage.common.BusinessError(404, "APPEAL_NOT_FOUND", "申诉不存在");
        if (!"PENDING".equals(a.status())) {
            throw new com.billiard.manage.common.BusinessError(409, "APPEAL_ALREADY_RESOLVED", "该申诉已处理");
        }
        String result = resultInput == null ? "" : resultInput.trim().toUpperCase(Locale.ROOT);
        validate("ACCEPTED".equals(result) || "REJECTED".equals(result),
                "APPEAL_RESULT_INVALID", "处理结果只能为 ACCEPTED 或 REJECTED");
        String note = noteInput == null ? null : noteInput.trim();
        if (note != null && note.isEmpty()) note = null;
        validate(note == null || note.length() <= 200, "APPEAL_NOTE_TOO_LONG", "处理备注最多 200 字");

        if (mapper.resolveAppeal(a.id(), result, t, actor, note) != 1) {
            throw new com.billiard.manage.common.BusinessError(409, "APPEAL_ALREADY_RESOLVED", "该申诉已处理");
        }
        if ("ACCEPTED".equals(result)) {
            payments.refund(a.bookingId(), "APPEAL", actor);
            bookings.offsetRefund(a.bookingId());
        }
        store.audit(actor, "APPEAL_RESOLVED", a.id(), "PENDING", result, note);
        var b = mapper.ticket(a.bookingId());
        return appealView(mapper.appeal(a.id()), ticketNo(b));
    }
}

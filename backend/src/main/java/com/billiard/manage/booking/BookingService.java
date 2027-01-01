package com.billiard.manage.booking;

import com.billiard.manage.auth.AuthService;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import com.billiard.manage.consumption.OrderService;
import com.billiard.manage.payment.PaymentService;
import com.billiard.manage.table.TableService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import static com.billiard.manage.booking.Booking.Status.*;
import static com.billiard.manage.common.BusinessError.*;

@Service
public class BookingService {
    public record Created(String bookingId, String tableId, String tableCode, LocalDateTime expiresAt) {}
    public record Detail(String bookingId, String businessDayId, String tableId, String tableCode,
                         String name, String phoneLast4, String maskedPhone, Booking.Status status,
                         BigDecimal depositAmount, BigDecimal depositRevenue, String paymentNo,
                         LocalDateTime createdAt, LocalDateTime paidAt, LocalDateTime payDeadline,
                         LocalDateTime expiresAt, LocalDateTime timedOutAt, String refundOrderNo,
                         String refundStatus, LocalDateTime serverTime, boolean mockPay,
                         LocalDateTime cancelledAt, LocalDateTime fulfilledAt, String conflictReason, int dailyNo) {}
    public record Arrival(String bookingId, Booking.Status status, String consumptionOrderId,
                          String refundStatus) {}
    private static final DateTimeFormatter HHMM = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter MMDD = DateTimeFormatter.ofPattern("MMdd");

    private final BookingMapper mapper;
    private final Store store;
    private final DayService days;
    private final TableService tables;
    private final PaymentService payments;
    private final OrderService orders;
    private final AuthService auth;
    private final ApplicationEventPublisher events;

    public BookingService(BookingMapper mapper, Store store, DayService days, TableService tables, PaymentService payments, OrderService orders, AuthService auth, ApplicationEventPublisher events) {
        this.mapper = mapper;
        this.store = store;
        this.days = days;
        this.tables = tables;
        this.payments = payments;
        this.orders = orders;
        this.auth = auth;
        this.events = events;
    }

    private Booking find(String id) {
        return found(mapper.find(id), "BOOKING_NOT_FOUND", "预约不存在");
    }

    private Booking own(String id, String customer) {
        var b = find(id);
        if (!b.customerId().equals(customer)) throw new BusinessError(404, "BOOKING_NOT_FOUND", "预约不存在");
        return b;
    }

    public Detail detail(String customer, String id) {
        expire();
        return view(own(id, customer), false);
    }

    private Detail view(Booking b, boolean staff) {
        return view(b, staff, staff);
    }

    private Detail view(Booking b, boolean staff, boolean showMasked) {
        var p = payments.find(b.id());
        String phone = auth.customer(b.customerId()).phone();
        String last = phone.substring(phone.length() - 4);
        return new Detail(b.id(), b.businessDayId(), b.tableId(), tables.get(b.tableId()).code(), b.name(), last,
                showMasked ? phone.substring(0, 3) + "****" + last : null, b.status(), b.depositAmount(),
                staff ? b.depositRevenue() : null, staff ? null : p.paymentNo(), b.createdAt(), p.paidAt(),
                b.payDeadline(), b.expiresAt(), b.timedOutAt(), p.refundOrderNo(), p.refundStatus(), store.now(), true,
                b.cancelledAt(), b.fulfilledAt(), b.conflictReason(), b.dailyNo());
    }

    public boolean refunded(String id) {
        return "SUCCESS".equals(payments.find(id).refundStatus());
    }

    public boolean hasActive(String customer) {
        return mapper.active(customer) > 0;
    }

    public List<Booking> records(String day) {
        return mapper.list(day);
    }

    public Page<Detail> queue(String day, Booking.Status status, int page, int size, boolean showMasked) {
        var rows = records(day).stream().filter(b -> status == null ? b.status() != PAY_CLOSED
                : b.status() == status).toList();
        var slice = Page.of(rows, page, size);
        return new Page<>(slice.items().stream().map(b -> view(b, true, showMasked)).toList(), slice.total(), page, size);
    }

    public record Search(String period, String phone, String tableId, String status, int page, int size) {}
    record Filter(LocalDateTime fromTime, LocalDateTime untilTime, String phone, String tableId,
                  String status, int size, long offset) {}

    public Page<Detail> search(String actor, Search request) {
        days.requireDuty(actor);
        expire();
        validate(request.page > 0 && request.size > 0 && request.size <= 100, "INVALID_PAGE", "分页参数有误");
        String phone = request.phone == null || request.phone.isBlank() ? null : request.phone.trim();
        validate(phone == null || phone.matches("[0-9]{1,11}"), "PHONE_INVALID", "请输入手机号或尾号");
        var status = request.status == null ? "CURRENT" : request.status;
        validate("CURRENT".equals(status) || "ALL".equals(status)
                || java.util.Arrays.stream(Booking.Status.values()).anyMatch(s -> s.name().equals(status)),
                "STATUS_INVALID", "请选择预约状态");
        LocalDateTime from = null;
        LocalDateTime until = null;
        if (request.period != null && !request.period.isBlank()) {
            boolean month = request.period.length() == 7;
            try {
                from = LocalDate.parse(month ? request.period + "-01" : request.period).atStartOfDay();
                until = month ? from.plusMonths(1) : from.plusDays(1);
            } catch (java.time.DateTimeException e) {
                throw new BusinessError(422, "PERIOD_INVALID", "请输入年月或日期");
            }
        }
        var filter = new Filter(from, until, phone, request.tableId, status, request.size,
                (long) (request.page - 1) * request.size);
        var rows = mapper.search(filter).stream().map(b -> view(b, true)).toList();
        return new Page<>(rows, mapper.count(filter), request.page, request.size);
    }

    public String phone(String staff, String id) {
        days.requireDuty(staff);
        var b = find(id);
        store.audit(staff, "VIEW_PHONE", id, null, null, null);
        return auth.customer(b.customerId()).phone();
    }

    public static final int PAY_MINUTES = 5;

    public Detail create(String customer, String tableId, String name) {
        expire();
        var me = auth.profile(customer);
        var now = store.now();
        String key = tableId == null ? "" : tableId.trim();
        validate(!key.isEmpty(), "TABLE_REQUIRED", "请选择球台");
        validate(me.phoneAuthorized() && me.phone() != null && !me.phone().isEmpty(),
                "PHONE_NOT_AUTHORIZED", "请先授权微信手机号");
        var day = days.current();
        check(day != null && day.accepts(now), "BUSINESS_DAY_NOT_OPEN", "门店未营业，暂不可预约");
        var table = tables.resolve(key);
        check(table.enabled() && !table.maintenance(), "TABLE_NOT_AVAILABLE", "该球台暂不开放");
        check(!table.reservationPaused(), "TABLE_RESERVATION_PAUSED", "该球台暂停预约");
        if (table.kind() != null) {
            throw new BusinessError(409, "TABLE_NOT_AVAILABLE",
                    "BOOKING".equals(table.kind()) ? "该球台已被预约" : "该球台正在使用中");
        }
        String activeId = mapper.activeId(customer);
        if (activeId != null) {
            throw new BusinessError(409, "USER_HAS_ACTIVE_BOOKING", "你已有一笔有效预约", Map.of("activeBookingId", activeId));
        }
        String contact = name == null || name.trim().isEmpty() ? me.nickname() : name.trim();
        validate(contact.length() <= 64, "NAME_INVALID", "微信名最多 64 个字");
        var b = new Booking(Store.id(), day.id(), table.id(), customer, contact, WAIT_PAY, now,
                day.cap(now.plusMinutes(PAY_MINUTES)), null, null, store.deposit(), null, null, null, null, store.nextBookingNo(day.id()));
        tables.take(table.id(), "BOOKING", b.id());
        mapper.create(b);
        payments.create(b.id(), b.depositAmount());
        store.audit(customer, "BOOKING_CREATED", b.id(), null, table.code(), null);
        return view(b, false);
    }

    /**
     * 支付成功（模拟网关回调）：
     *  1. 幂等：已成立/已冲突/已关闭的预约重复回调直接返回当前结果，不会重复退款
     *  2. 先判定全部失败原因（超时→收班→球台被占/被预约→暂停→停用→重复有效预约），任一命中即 PAY_CONFLICT 并全额退款
     *  3. 全部通过：占用球台，保留截止 = 支付成功 + 30 分钟，且不超过当日 24:00
     */
    public Detail paymentSuccess(String customer, String paymentNo) {
        expire();
        String bookingId = payments.bookingId(paymentNo);
        var row = mapper.find(bookingId);
        if (row == null || !row.customerId().equals(customer)) {
            throw new BusinessError(404, "PAYMENT_NOT_FOUND", "支付单不存在");
        }
        var b = row;
        if (b.status() != WAIT_PAY && b.status() != PAY_CLOSED) return view(b, false);
        var paid = payments.confirm(b.id());
        var table = tables.get(b.tableId());
        var day = days.byId(b.businessDayId());
        var current = days.current();

        String reason = null;
        if (b.status() == PAY_CLOSED || !paid.isBefore(b.payDeadline())) reason = "PAY_TIMEOUT";
        else if (day == null || current == null || !day.id().equals(current.id()) || !day.accepts(store.now())) reason = "STORE_CLOSED";
        else if (!b.id().equals(table.refId()) || !"BOOKING".equals(table.kind())) reason = "BOOKING".equals(table.kind()) ? "TABLE_RESERVED" : "TABLE_IN_USE";
        else if (table.reservationPaused()) reason = "TABLE_PAUSED";
        else if (!table.enabled()) reason = "TABLE_CLOSED";


        if (reason != null) {
            if (b.id().equals(table.refId())) tables.release(b.tableId(), b.id());
            check(mapper.payConflict(b.id(), reason) == 1, "VERSION_CONFLICT", "预约状态已变更，请刷新");
            payments.refund(b.id(), "PAY_CONFLICT", "system");
            store.audit(customer, "PAY_CONFLICT", b.id(), null, reason, null);
        } else {
            var deadline = day.cap(paid.plusMinutes(30));
            check(mapper.activate(b.id(), deadline) == 1, "VERSION_CONFLICT", "预约状态已变更，请刷新");
            store.audit(customer, "BOOKING_ACTIVE", b.id(), null, deadline.format(HHMM), null);
            events.publishEvent(new Created(b.id(), b.tableId(), table.code(), deadline));
        }
        return detail(customer, b.id());
    }

    /** 收银台「取消支付」：待支付 → PAY_CLOSED 并关闭支付单；预约已成立则不允许。 */
    public Detail cancelPayment(String customer, String paymentNo) {
        expire();
        String bookingId = payments.bookingId(paymentNo == null ? "" : paymentNo.trim());
        var b = mapper.find(bookingId);
        if (b == null || !b.customerId().equals(customer)) {
            throw new BusinessError(404, "PAYMENT_NOT_FOUND", "支付单不存在");
        }
        if (b.status() == ACTIVE || b.status() == FULFILLED || b.status() == FULFILLED_LATE) {
            throw new BusinessError(409, "BOOKING_ALREADY_PAID", "预约已成立，如需取消请使用「取消预约」");
        }
        if (b.status() == WAIT_PAY) {
            closePending(b);
            store.audit(customer, "PAY_CANCELLED", b.id(), null, null, "用户在收银台取消支付");
        }
        return detail(customer, b.id());
    }

    /** 取消预约（仅有效期内）：押金原路退回、球台释放；已取消的重复请求幂等返回。 */
    public Detail cancel(String customer, String id) {
        expire();
        var b = own(id, customer);
        var now = store.now();
        if (b.status() == WAIT_PAY) {
            closePending(b);
            return detail(customer, id);
        }
        if (b.status() == CANCELLED || b.status() == PAY_CLOSED) return view(b, false);
        if (b.status() == TIMED_OUT || (b.status() == ACTIVE && !now.isBefore(b.expiresAt()))) {
            throw new BusinessError(409, "BOOKING_EXPIRED", "预约已超过保留时间，无法取消");
        }
        if (b.status() != ACTIVE) throw new BusinessError(409, "BOOKING_NOT_CANCELLABLE", "当前预约不可取消");
        check(mapper.cancel(b.id(), now) == 1, "VERSION_CONFLICT", "预约状态已变更，请刷新");
        tables.release(b.tableId(), b.id());
        payments.refund(b.id(), "CANCELLED", customer);
        store.audit(customer, "BOOKING_CANCELLED", b.id(), null, null, null);
        return detail(customer, id);
    }

    public Arrival arrive(String staff, String id, OrderService.Open input) {
        expire();
        var b = current(staff, id);
        check(b.status() != FULFILLED && b.status() != FULFILLED_LATE, "BOOKING_ALREADY_FULFILLED", "已开台");
        boolean late = b.status() == TIMED_OUT;
        check(late || b.validAt(store.now()), "BOOKING_NOT_OPENABLE", "不能开台");
        if (late) {
            check(tables.get(b.tableId()).free(), "TABLE_NOT_AVAILABLE", "原台不可用，请按未预约顾客另开现场单");
        }
        check(b.tableId().equals(input.tableId()), "TABLE_MISMATCH", "预约只支持原台，其他球台请按现场开台处理");
        if (!late) tables.release(b.tableId(), id);
        var order = orders.open(staff, input, id);
        transition(b, late ? FULFILLED_LATE : FULFILLED, null);
        mapper.stampFulfilled(id, store.now());
        if (!late) payments.refund(id, "FULFILLED", staff);
        return new Arrival(id, late ? FULFILLED_LATE : FULFILLED, order.id(),
                payments.find(id).refundStatus());
    }

    /* ------------------------------ 到店验券（吧台按手机号后四位） ------------------------------ */

    /**
     * 吧台凭手机号后四位验券：正常验券只匹配 ACTIVE；迟到通融（late=true）只匹配 TIMED_OUT。
     * 同一尾号多笔待到店预约时返回 409 AMBIGUOUS_BOOKING 与候选列表，由吧台指定球台后再验。
     * 正常验券：FULFILLED + 释放球台 + 押金原路退回；迟到通融：FULFILLED_LATE + 押金转扣留收入（不退）。
     */
    public Booking verifyByTail(String tailInput, String tableCode, boolean late, String actor) {
        expire();
        String tail = tailInput == null ? "" : tailInput.trim();
        validate(tail.matches("[0-9]{4}"), "TAIL_INVALID", "请输入手机号后四位");
        String code = tableCode == null ? null : tableCode.trim();
        var rows = mapper.byTail(late ? TIMED_OUT.name() : ACTIVE.name(), tail).stream()
                .filter(b -> code == null || code.isEmpty() || code.equals(tables.get(b.tableId()).code()))
                .toList();
        if (rows.isEmpty()) throw new BusinessError(404, "BOOKING_NOT_FOUND", "未找到尾号 " + tail + " 的待到店预约");
        if (rows.size() > 1) {
            var candidates = rows.stream().map(b -> {
                String tableCodeOfRow = tables.get(b.tableId()).code();
                var day = days.byId(b.businessDayId());
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("bookingId", b.id());
                m.put("tableCode", tableCodeOfRow);
                m.put("ticketNo", ticketNo(day == null ? null : day.businessDate(), tableCodeOfRow));
                m.put("name", b.name());
                return m;
            }).toList();
            throw new BusinessError(409, "AMBIGUOUS_BOOKING", "该尾号有多笔待到店预约，请指定球台",
                    Map.of("candidates", candidates));
        }
        var b = rows.get(0);
        fulfill(b, actor, late);
        return find(b.id());
    }

    public Booking verifyByBooking(String bookingId, boolean late, String actor) {
        expire();
        var b = find(bookingId);
        if (b.status() != FULFILLED && b.status() != FULFILLED_LATE) fulfill(b, actor, late);
        return find(bookingId);
    }

    private void fulfill(Booking b, String actor, boolean late) {
        var now = store.now();
        if (b.status() == FULFILLED || b.status() == FULFILLED_LATE) return;
        if (!late) {
            if (b.status() == TIMED_OUT || (b.status() == ACTIVE && !now.isBefore(b.expiresAt()))) {
                throw new BusinessError(409, "BOOKING_EXPIRED", "预约已超过保留时间，无法验券");
            }
            if (b.status() != ACTIVE) throw new BusinessError(409, "BOOKING_NOT_FULFILLABLE", "当前预约不可验券");
            check(mapper.fulfill(b.id(), now) == 1, "VERSION_CONFLICT", "预约状态已变更，请刷新");
            tables.release(b.tableId(), b.id());
            payments.refund(b.id(), "FULFILLED", actor);
            store.audit(actor, "FULFILLED", b.id(), null, null, "到店验券");
        } else {
            if (b.status() != TIMED_OUT) throw new BusinessError(409, "BOOKING_NOT_FULFILLABLE", "仅超时预约可迟到通融开台");
            check(days.current() != null && days.current().id().equals(b.businessDayId()) && tables.get(b.tableId()).free(),
                    "TABLE_NOT_AVAILABLE", "仅当日且原台空闲时允许通融");
            check(mapper.fulfillLate(b.id(), now) == 1, "VERSION_CONFLICT", "预约状态已变更，请刷新");
            store.audit(actor, "FULFILLED_LATE", b.id(), null, null, "迟到通融开台，押金扣留");
        }
    }

    public Detail lateRefund(String staff, String id) {
        var b = current(staff, id);
        check(b.status() == FULFILLED_LATE, "LATE_REFUND_FORBIDDEN", "仅已通融开台的预约可退款");
        payments.refund(id, "LATE", staff);
        offsetRefund(id);
        return view(find(id), true);
    }

    public void offsetRefund(String id) {
        var b = find(id);
        if (b.timedOutAt() != null && refunded(id) && (b.depositRevenue() == null || b.depositRevenue().signum() != 0)) {
            var zero = BigDecimal.ZERO.setScale(2);
            mapper.revenue(id, zero);
            store.audit("system", "DEPOSIT_REVENUE", id, b.depositRevenue(), zero, "押金退款成功自动冲减");
        }
    }

    public Detail revenue(String staff, String id, String input, String reason) {
        var b = current(staff, id);
        check(b.timedOutAt() != null, "NOT_TIMED_OUT", "仅超时单可登记");
        var amount = Money.parse(input);
        validateRevenue(b, amount);
        validate(reason == null || reason.length() <= 200, "REASON_INVALID", "备注最多 200 字");
        mapper.revenue(id, amount);
        store.audit(staff, "DEPOSIT_REVENUE", id, b.depositRevenue(), amount, reason);
        return view(find(id), true);
    }

    public String correctClosedRevenue(String actor, AmountCorrection input) {
        var b = find(input.targetId());
        days.requireClosed(b.businessDayId());
        check(b.timedOutAt() != null, "NOT_TIMED_OUT", "仅超时单可更正扣留收入");
        var next = input.checkedAmount(b.businessDayId(), b.depositRevenue());
        validateRevenue(b, next);
        mapper.revenue(b.id(), next);
        return store.audit(actor, "CORRECT_DEPOSIT", b.id(), b.depositRevenue(), next, input.reason().strip());
    }

    private void validateRevenue(Booking b, BigDecimal amount) {
        validate(amount.compareTo(b.depositAmount()) <= 0, "AMOUNT_INVALID", "不能超过押金金额");
        if (refunded(b.id())) {
            validate(amount.signum() == 0, "DEPOSIT_REFUNDED", "已退款请更正为零");
        } else {
            validate(amount.compareTo(b.depositAmount()) == 0, "FULL_DEPOSIT_REQUIRED", "退款到账前须保留原押金全额");
        }
    }

    private Booking current(String staff, String id) {
        var b = find(id);
        check(days.requireDuty(staff).id().equals(b.businessDayId()), "BUSINESS_DAY_CLOSED", "仅限原营业日");
        return b;
    }

    public void expire() {
        if (mapper.due(store.now()).isEmpty()) return;
        store.maintenance(this::expireLocked);
    }

    private void expireLocked() {
        for (var b : mapper.due(store.now())) {
            if (b.status() == WAIT_PAY) closePending(b);
            else {
                transition(b, TIMED_OUT, null);
                tables.release(b.tableId(), b.id());
                store.audit("system", "TIMED_OUT", b.id(), null, b.depositAmount(), null);
                mapper.revenue(b.id(), b.depositAmount());
                store.audit("system", "DEPOSIT_REVENUE", b.id(), null, b.depositAmount(), "预约超时自动入账");
            }
        }
    }

    public void closePending(String day) {
        records(day).stream().filter(b -> b.status() == WAIT_PAY).forEach(this::closePending);
    }

    private void closePending(Booking b) {
        transition(b, PAY_CLOSED, null);
        tables.release(b.tableId(), b.id());
        payments.close(b.id());
    }

    private void transition(Booking b, Booking.Status next, LocalDateTime expiry) {
        int changed = mapper.transition(b.id(), b.status(), next, expiry, next == TIMED_OUT ? b.expiresAt() : null);
        check(changed == 1, "VERSION_CONFLICT", "预约状态已变更");
    }

    private static String ticketNo(LocalDate date, String tableCode) {
        return date == null ? null : date.format(MMDD) + "-" + tableCode;
    }
}

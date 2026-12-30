package com.billiard.manage.booking;

import com.billiard.manage.auth.AuthService;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import com.billiard.manage.consumption.OrderService;
import com.billiard.manage.payment.PaymentService;
import com.billiard.manage.table.TableService;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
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
                         String refundStatus, LocalDateTime serverTime, boolean mockPay) {}
    public record Arrival(String bookingId, Booking.Status status, String consumptionOrderId,
                          String refundStatus) {}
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
        return view(own(id, customer), false);
    }

    public Page<Detail> history(String customer, int page, int size) {
        var slice = Page.of(mapper.history(customer), page, size);
        return new Page<>(slice.items().stream().map(b -> view(b, false)).toList(), slice.total(), page, size);
    }

    private Detail view(Booking b, boolean staff) {
        var p = payments.find(b.id());
        String phone = auth.customer(b.customerId()).phone();
        String last = phone.substring(phone.length() - 4);
        return new Detail(b.id(), b.businessDayId(), b.tableId(), tables.get(b.tableId()).code(), b.name(), last,
                staff ? phone.substring(0, 3) + "****" + last : null, b.status(), b.depositAmount(),
                staff ? b.depositRevenue() : null, staff ? null : p.paymentNo(), b.createdAt(), p.paidAt(),
                b.payDeadline(), b.expiresAt(), b.timedOutAt(), p.refundOrderNo(), p.refundStatus(), store.now(), true);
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

    public Page<Detail> queue(String day, Booking.Status status, int page, int size) {
        var rows = records(day).stream().filter(b -> status == null ? b.status() != PAY_CLOSED
                : b.status() == status).toList();
        var slice = Page.of(rows, page, size);
        return new Page<>(slice.items().stream().map(b -> view(b, true)).toList(), slice.total(), page, size);
    }

    public String phone(String staff, String id) {
        days.requireDuty(staff);
        var b = find(id);
        store.audit(staff, "VIEW_PHONE", id, null, null, null);
        return auth.customer(b.customerId()).phone();
    }

    public Detail create(String customer, String tableId, String name) {
        expire();
        var day = days.current();
        var now = store.now();
        check(day != null && day.accepts(now), "BUSINESS_DAY_NOT_OPEN", "当前未开放当日预约");
        var table = tables.get(tableId);
        check(table.free(), "TABLE_NOT_AVAILABLE", "该台不可预约");
        check(!table.reservationPaused(), "TABLE_RESERVATION_PAUSED", "该台暂停预约");
        check(mapper.active(customer) == 0, "USER_HAS_ACTIVE_BOOKING", "已有有效预约");
        String contact = name == null ? auth.customer(customer).nickname() : name.trim();
        validate(contact.length() <= 64, "NAME_INVALID", "姓名最多 64 字");
        var b = new Booking(Store.id(), day.id(), tableId, customer, contact, WAIT_PAY, now,
                day.cap(now.plusMinutes(5)), null, null, store.deposit(), null);
        tables.take(tableId, "BOOKING", b.id());
        mapper.create(b);
        payments.create(b.id(), b.depositAmount());
        return view(b, false);
    }

    public Detail paymentSuccess(String customer, String paymentNo) {
        expire();
        var b = own(payments.bookingId(paymentNo), customer);
        if (b.status() != WAIT_PAY && b.status() != PAY_CLOSED) return view(b, false);
        var paid = payments.confirm(b.id());
        var table = tables.get(b.tableId());
        var day = days.current();
        if (day == null || !day.id().equals(b.businessDayId()) || !day.accepts(store.now())
                || !paid.isBefore(b.payDeadline()) || b.status() == PAY_CLOSED
                || !b.id().equals(table.refId()) || table.reservationPaused() || !table.enabled()) {
            if (b.status() == WAIT_PAY) tables.release(b.tableId(), b.id());
            transition(b, PAY_CONFLICT, null);
            payments.refund(b.id(), "PAY_CONFLICT", "system");
        } else {
            var deadline = day.cap(paid.plusMinutes(30));
            transition(b, ACTIVE, deadline);
            events.publishEvent(new Created(b.id(), b.tableId(), table.code(), deadline));
        }
        return detail(customer, b.id());
    }

    public Detail cancel(String customer, String id) {
        var b = own(id, customer);
        if (b.status() == WAIT_PAY) {
            closePending(b);
            return detail(customer, id);
        }
        check(b.validAt(store.now()), "BOOKING_EXPIRED", "预约不在有效期内");
        transition(b, CANCELLED, null);
        tables.release(b.tableId(), id);
        payments.refund(id, "CANCELLED", customer);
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
        if (!late) payments.refund(id, "FULFILLED", staff);
        return new Arrival(id, late ? FULFILLED_LATE : FULFILLED, order.id(),
                payments.find(id).refundStatus());
    }

    public Detail lateRefund(String staff, String id) {
        var b = current(staff, id);
        check(b.status() == FULFILLED_LATE, "LATE_REFUND_FORBIDDEN", "仅已通融开台的预约可退款");
        payments.refund(id, "LATE", staff);
        if (refunded(id) && (b.depositRevenue() == null || b.depositRevenue().signum() != 0)) {
            var zero = BigDecimal.ZERO.setScale(2);
            mapper.revenue(id, zero);
            store.audit("system", "DEPOSIT_REVENUE", id, b.depositRevenue(), zero, "押金退款成功自动冲减");
        }
        return view(find(id), true);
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
        validate(amount.signum() == 0 || payments.find(b.id()).refundStatus() == null,
                "DEPOSIT_REFUNDED", "已退款请更正为零");
    }

    private Booking current(String staff, String id) {
        var b = find(id);
        check(days.requireDuty(staff).id().equals(b.businessDayId()), "BUSINESS_DAY_CLOSED", "仅限原营业日");
        return b;
    }

    public void expire() {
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
}

package com.billiard.manage.payment;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import com.billiard.manage.common.Store;
import org.springframework.stereotype.Service;
import static com.billiard.manage.common.BusinessError.*;

@Service
public class PaymentService {
    public record Payment(String paymentNo, BigDecimal amount, LocalDateTime paidAt,
                          String refundOrderNo, String refundStatus) {}
    private final PaymentMapper mapper;
    private final PaymentGateway gateway;
    private final Store store;

    public PaymentService(PaymentMapper mapper, PaymentGateway gateway, Store store) {
        this.mapper = mapper;
        this.gateway = gateway;
        this.store = store;
    }

    public void create(String booking, BigDecimal amount) {
        // 支付单号：PAY + 32 位十六进制（与顾客端原型/工作区 Node 实现一致，长度 35 <= 36）
        mapper.create("PAY" + Store.id().replace("-", "").toUpperCase(), booking, amount);
    }

    public Payment find(String booking) {
        return mapper.find(booking);
    }

    public String bookingId(String paymentNo) {
        return found(mapper.booking(paymentNo), "PAYMENT_NOT_FOUND", "支付单不存在");
    }

    public void close(String booking) {
        mapper.close(booking);
    }

    public LocalDateTime confirm(String booking) {
        var p = find(booking);
        if (p.paidAt != null) return p.paidAt;
        var paid = gateway.confirm(p.paymentNo, p.amount);
        check(mapper.paid(p.paymentNo, paid) == 1, "VERSION_CONFLICT", "支付状态已变更");
        return paid;
    }

    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public void refund(String booking, String reason, String actor) {
        var p = find(booking);
        if (p.refundOrderNo != null) return;
        check(p.paidAt != null, "PAYMENT_REQUIRED", "尚未支付");
        String id = Store.id();
        var status = gateway.localResult();
        mapper.refund(id, booking, p.paymentNo, p.amount, status, reason, store.now());
        if ("REFUNDING".equals(status)) mapper.enqueue(id, store.now());
        store.audit(actor, "REFUND", booking, null, p.amount, reason);
    }
}

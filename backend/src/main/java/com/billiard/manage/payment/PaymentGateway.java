package com.billiard.manage.payment;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/** Only the gateway can supply a trusted payment timestamp. */
public interface PaymentGateway {
    LocalDateTime confirm(String paymentNo, BigDecimal amount);
    /** Only pure local simulation may return an immediate result inside the store transaction. */
    default String localResult() { return "REFUNDING"; }

    /** Reconcile by refundNo before submitting. Every retry must reuse the same provider key. */
    String refund(String refundNo, String paymentNo, BigDecimal amount);
}

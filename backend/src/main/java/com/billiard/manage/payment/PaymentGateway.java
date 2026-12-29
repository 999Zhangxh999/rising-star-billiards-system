package com.billiard.manage.payment;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/** Only the gateway can supply a trusted payment timestamp. */
public interface PaymentGateway {
    LocalDateTime confirm(String paymentNo, BigDecimal amount);
    String refund(String refundNo, String paymentNo, BigDecimal amount);
}

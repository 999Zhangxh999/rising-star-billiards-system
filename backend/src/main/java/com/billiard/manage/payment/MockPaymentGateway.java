package com.billiard.manage.payment;

import com.billiard.manage.common.Store;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

@Component
@Profile("(dev | test) & !prod")
class MockPaymentGateway implements PaymentGateway {
    private final Store store;

    public MockPaymentGateway(Store store) {
        this.store = store;
    }

    public LocalDateTime confirm(String paymentNo, BigDecimal amount) {
        return store.now();
    }

    @Override
    public String localResult() {
        return store.refundMode();
    }

    public String refund(String refundNo, String paymentNo, BigDecimal amount) {
        return store.refundMode();
    }
}

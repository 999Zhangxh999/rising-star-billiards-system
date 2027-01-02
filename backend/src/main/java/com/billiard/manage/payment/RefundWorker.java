package com.billiard.manage.payment;

import com.billiard.manage.booking.BookingService;
import com.billiard.manage.common.Store;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class RefundWorker {
    private static final Logger log = LoggerFactory.getLogger(RefundWorker.class);
    private final PaymentMapper mapper;
    private final PaymentGateway gateway;
    private final BookingService bookings;
    private final Store store;

    RefundWorker(PaymentMapper mapper, PaymentGateway gateway, BookingService bookings, Store store) {
        this.mapper = mapper;
        this.gateway = gateway;
        this.bookings = bookings;
        this.store = store;
    }

    public void auditDeposits() {
        int stalled = mapper.stalled(store.now().minusMinutes(30));
        int inconsistent = mapper.discrepancies();
        if (stalled > 0 || inconsistent > 0) {
            log.error("Deposit reconciliation needed: stalled={}, inconsistent={}", stalled, inconsistent);
        }
    }

    // Reserve work in a short atomic update. Never hold the store lock during a provider call.
    public void process() {
        for (var task : mapper.due(store.now())) {
            var now = store.now();
            if (mapper.claim(task.refundId(), task.attempts(), now, now.plusMinutes(2)) != 1) continue;
            String result;
            try {
                result = gateway.refund(task.refundId(), task.paymentNo(), task.amount());
            } catch (RuntimeException unavailable) {
                result = "GATEWAY_ERROR";
                log.warn("Refund gateway failed for {} ({})", task.refundId(), unavailable.getClass().getSimpleName());
            }
            if ("SUCCESS".equals(result)) {
                store.maintenance(() -> {
                    if (mapper.confirmRefund(task.refundId()) == 1) {
                        bookings.offsetRefund(task.bookingId());
                        store.audit("system", "REFUND_CONFIRMED", task.bookingId(), "REFUNDING", "SUCCESS", null);
                    }
                    mapper.finish(task.refundId());
                });
            } else {
                long delay = Math.min(3600, 30L << task.attempts());
                mapper.defer(task.refundId(), task.attempts() + 1, store.now().plusSeconds(delay),
                        "REFUNDING".equals(result) ? "PENDING" : "GATEWAY_ERROR");
                if (task.attempts() == 9) log.error("Refund requires reconciliation: {}", task.refundId());
            }
        }
    }
}

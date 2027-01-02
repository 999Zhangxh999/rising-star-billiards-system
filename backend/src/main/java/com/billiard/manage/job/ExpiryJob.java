package com.billiard.manage.job;

import com.billiard.manage.booking.BookingService;
import com.billiard.manage.common.Store;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.notification.StaffSocket;
import com.billiard.manage.consumption.OrderService;
import com.billiard.manage.payment.RefundWorker;
import java.time.Duration;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@Profile("!test")
class ExpiryJob implements HealthIndicator {
    private final Store store;
    private final DayService days;
    private final StaffSocket counter;
    private final BookingService bookings;
    private final OrderService orders;
    private final RefundWorker refunds;
    private volatile long lastExpiry = System.nanoTime();
    private volatile long lastRefund = System.nanoTime();

    ExpiryJob(Store store, BookingService bookings, OrderService orders, RefundWorker refunds, DayService days, StaffSocket counter) {
        this.days = days;
        this.counter = counter;
        this.store = store;
        this.bookings = bookings;
        this.orders = orders;
        this.refunds = refunds;
    }

    @Scheduled(fixedDelay = 15000, scheduler = "refundScheduler")
    void reconcile() {
        refunds.process();
        lastRefund = System.nanoTime();
    }

    @Scheduled(fixedDelay = 900000, initialDelay = 60000, scheduler = "refundScheduler")
    void auditDeposits() {
        refunds.auditDeposits();
    }

    @Scheduled(fixedDelay = 10000)
    void heartbeat() {
        counter.heartbeat();
    }

    @Scheduled(cron = "0 0 10 * * *", zone = "Asia/Shanghai")
    @Scheduled(fixedDelay = 5000)
    void tick() {
        store.maintenance(() -> {
            days.rollover();
            bookings.expire();
            orders.expire();
        });
        lastExpiry = System.nanoTime();
    }

    @Override
    public Health health() {
        long now = System.nanoTime();
        boolean healthy = now - lastExpiry < Duration.ofMinutes(1).toNanos()
                && now - lastRefund < Duration.ofMinutes(5).toNanos();
        return healthy ? Health.up().build() : Health.down().build();
    }
}

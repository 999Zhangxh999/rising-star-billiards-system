package com.billiard.manage.job;

import com.billiard.manage.booking.BookingService;
import com.billiard.manage.common.Store;
import com.billiard.manage.consumption.OrderService;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@Profile("!test")
class ExpiryJob {
    private final Store store;
    private final BookingService bookings;
    private final OrderService orders;

    public ExpiryJob(Store store, BookingService bookings, OrderService orders) {
        this.store = store;
        this.bookings = bookings;
        this.orders = orders;
    }

    @Scheduled(fixedDelay = 5000)
    void tick() {
        store.maintenance(() -> {
            bookings.expire();
            orders.expire();
        });
    }
}

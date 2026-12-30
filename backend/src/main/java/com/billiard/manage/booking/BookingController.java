package com.billiard.manage.booking;

import java.security.Principal;
import java.util.Map;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import com.billiard.manage.consumption.OrderService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class BookingController {
    record Create(String tableId, String name) {}
    record Revenue(String amount, String reason) {}
    private final BookingService bookings;
    private final Store store;
    private final DayService days;

    public BookingController(BookingService bookings, Store store, DayService days) {
        this.bookings = bookings;
        this.store = store;
        this.days = days;
    }

    @PostMapping("/customer/reservations")
    Api<?> create(Principal p, @RequestBody Create input) {
        return store.write(p.getName(), input, () -> bookings.create(p.getName(), input.tableId, input.name));
    }

    @GetMapping("/customer/reservations")
    Api<?> history(Principal p, @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        return Api.ok(bookings.history(p.getName(), page, size));
    }

    @GetMapping("/customer/reservations/{id}")
    Api<?> detail(Principal p, @PathVariable String id) {
        return Api.ok(bookings.detail(p.getName(), id));
    }

    @PostMapping("/customer/reservations/{id}/cancel")
    Api<?> cancel(Principal p, @PathVariable String id) {
        return store.write(p.getName(), id, () -> bookings.cancel(p.getName(), id));
    }

    @GetMapping("/staff/reservations")
    Api<?> queue(@RequestParam(required=false) Booking.Status status, @RequestParam(required=false) String businessDayId,
                 @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        var day = days.current();
        if (businessDayId == null && day != null) businessDayId = day.id();
        return Api.ok(bookings.queue(businessDayId, status, page, size));
    }

    @GetMapping("/staff/reservations/{id}/phone")
    Api<?> phone(Principal p, @PathVariable String id) {
        return Api.ok(Map.of("phone", bookings.phone(p.getName(), id)));
    }

    @PostMapping("/staff/reservations/{id}/open-session")
    Api<?> arrive(Principal p, @PathVariable String id, @RequestBody OrderService.Open input) {
        return store.write(p.getName(), input, () -> bookings.arrive(p.getName(), id, input));
    }

    @PostMapping("/staff/reservations/{id}/refund-deposit")
    Api<?> refund(Principal p, @PathVariable String id) {
        return store.write(p.getName(), id, () -> bookings.lateRefund(p.getName(), id));
    }

    @PostMapping("/staff/reservations/{id}/deposit-revenue")
    Api<?> revenue(Principal p, @PathVariable String id, @RequestBody Revenue input) {
        return store.write(p.getName(), input, () -> bookings.revenue(p.getName(), id, input.amount, input.reason));
    }
}

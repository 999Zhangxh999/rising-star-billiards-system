package com.billiard.manage.booking;

import java.security.Principal;
import java.util.Map;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import com.billiard.manage.consumption.OrderService;
import org.springframework.web.bind.annotation.*;

/**
 * 员工/后台侧预约接口。顾客侧 /customer/** 全部由 com.billiard.manage.customer.PortalController 提供
 * （复用本服务的领域算法，返回顾客端票根视图）。
 */
@RestController
@RequestMapping("/api/v1")
class BookingController {
    record Revenue(String amount, String reason) {}
    private final BookingService bookings;
    private final Store store;
    private final DayService days;

    public BookingController(BookingService bookings, Store store, DayService days) {
        this.bookings = bookings;
        this.store = store;
        this.days = days;
    }

    @GetMapping("/staff/reservations")
    Api<?> queue(org.springframework.security.core.Authentication actor, @RequestParam(required=false) Booking.Status status, @RequestParam(required=false) String businessDayId,
                 @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        bookings.expire();
        var day = days.current();
        if (businessDayId == null && day != null) businessDayId = day.id();
        return Api.ok(bookings.queue(businessDayId, status, page, size,
                actor.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_STAFF"))));
    }

    @PostMapping("/staff/reservations/search")
    Api<?> searchBookings(Principal actor, @RequestBody BookingService.Search search) {
        return Api.ok(bookings.search(actor.getName(), search));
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

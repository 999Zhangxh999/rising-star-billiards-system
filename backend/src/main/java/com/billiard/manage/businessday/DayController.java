package com.billiard.manage.businessday;

import java.security.Principal;
import java.time.LocalDateTime;
import com.billiard.manage.booking.BookingService;
import com.billiard.manage.common.*;
import com.billiard.manage.consumption.OrderService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/staff")
class DayController {
    record Current(BusinessDay day, boolean onDuty, LocalDateTime serverTime) {}
    private final DayService days;
    private final Store store;
    private final BookingService bookings;
    private final OrderService orders;

    public DayController(DayService days, Store store, BookingService bookings, OrderService orders) {
        this.days = days;
        this.store = store;
        this.bookings = bookings;
        this.orders = orders;
    }

    @PostMapping("/attendance/clock-in")
    Api<?> clockIn(Principal p) {
        return store.write(p.getName(), "clock-in", () -> days.clockIn(p.getName()));
    }

    @GetMapping("/business-days/current")
    Api<?> current(Principal p) {
        return Api.ok(new Current(days.current(), days.onDuty(p.getName()), store.now()));
    }

    record DayOption(String id, java.time.LocalDate businessDate, String status) {}

    @GetMapping("/business-days")
    Api<?> staffDays() {
        return Api.ok(days.history().stream()
                .map(day -> new DayOption(day.id(), day.businessDate(), day.status())).toList());
    }

    @GetMapping("/attendance/me")
    Api<?> attendance(Principal p, @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        return Api.ok(Page.of(days.attendance(p.getName(), null), page, size));
    }

    @PostMapping("/business-days/close-and-clock-out")
    Api<?> close(Principal p, @RequestBody DayService.Confirm confirm) {
        return store.write(p.getName(), confirm, () -> {
            orders.expire();
            bookings.expire();
            var day = days.close(p.getName(), confirm);
            bookings.closePending(day.id());
            return day;
        });
    }
}

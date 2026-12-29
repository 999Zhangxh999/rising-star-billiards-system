package com.billiard.manage.consumption;

import java.security.Principal;
import java.util.List;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import com.billiard.manage.booking.BookingService;
import org.springframework.web.bind.annotation.*;
import static com.billiard.manage.common.BusinessError.validate;

@RestController
@RequestMapping("/api/v1/staff")
class OrderController {
    record Close(String actualAmount) {}
    private final OrderService orders;
    private final Store store;
    private final DayService days;
    private final BookingService bookings;

    public OrderController(OrderService orders, Store store, DayService days, BookingService bookings) {
        this.orders = orders;
        this.store = store;
        this.days = days;
        this.bookings = bookings;
    }

    @GetMapping("/group-packages")
    Api<?> packages() {
        return Api.ok(orders.packages());
    }

    @GetMapping("/consumptions")
    Api<?> list(@RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        var day = days.current();
        return Api.ok(Page.of(day == null ? List.of() : orders.list(day.id()), page, size));
    }

    @PostMapping("/consumptions/{kind:regular|group}")
    Api<?> open(Principal p, @PathVariable String kind, @RequestBody OrderService.Open input) {
        String type = kind.toUpperCase(java.util.Locale.ROOT);
        validate(input.type() == null || type.equals(input.type()), "TYPE_INVALID", "开台类型不匹配");
        return store.write(p.getName(), input, () -> {
            bookings.expire();
            orders.expire();
            return orders.open(p.getName(), new OrderService.Open(input.tableId(), type, input.packageId(),
                    input.faceAmount(), input.oldSystemOpened()), null);
        });
    }

    @PostMapping("/consumptions/{id}/close")
    Api<?> close(Principal p, @PathVariable String id, @RequestBody Close input) {
        return store.write(p.getName(), input, () -> orders.close(p.getName(), id, input.actualAmount));
    }

    @PatchMapping("/consumptions/{id}/amount")
    Api<?> amount(Principal p, @PathVariable String id, @RequestBody OrderService.Change input) {
        return store.write(p.getName(), input, () -> orders.correct(p.getName(), id, input));
    }
}

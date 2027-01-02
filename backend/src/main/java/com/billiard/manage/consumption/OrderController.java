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
    record Continuation(Boolean continueAsRegular) {}
    private final PackageService packages;
    private final OrderService orders;
    private final Store store;
    private final DayService days;
    private final BookingService bookings;

    public OrderController(OrderService orders, Store store, DayService days, BookingService bookings, PackageService packages) {
        this.packages = packages;
        this.orders = orders;
        this.store = store;
        this.days = days;
        this.bookings = bookings;
    }

    @GetMapping("/group-packages")
    Api<?> packages(@RequestParam(defaultValue="false") boolean includeDisabled) {
        return Api.ok(packages.list(includeDisabled));
    }

    @PostMapping("/group-packages")
    Api<?> createPackage(Principal p, @RequestBody PackageService.PackageEdit input) {
        return store.write(p.getName(), input, () -> packages.save(p.getName(), null, input));
    }

    @DeleteMapping("/group-packages/{id}")
    Api<?> deletePackage(Principal p, @PathVariable String id) {
        return store.write(p.getName(), id, () -> packages.delete(p.getName(), id));
    }

    @PatchMapping("/group-packages/{id}")
    Api<?> editPackage(Principal p, @PathVariable String id, @RequestBody PackageService.PackageEdit input) {
        return store.write(p.getName(), input, () -> packages.save(p.getName(), id, input));
    }

    @PostMapping("/consumptions/{id}/transfer")
    Api<?> transfer(Principal p, @PathVariable String id, @RequestBody OrderService.Move input) {
        return store.write(p.getName(), input, () -> {
            bookings.expire();
            orders.expire();
            return orders.transfer(p.getName(), id, input);
        });
    }

    @PatchMapping("/consumptions/{id}/continuation")
    Api<?> continuation(Principal p, @PathVariable String id, @RequestBody Continuation input) {
        return store.write(p.getName(), input, () -> orders.continuation(p.getName(), id, input.continueAsRegular));
    }

    @GetMapping("/consumptions/live")
    Api<OrderService.Live> liveOrders() {
        return Api.ok(orders.live());
    }

    @GetMapping("/consumptions")
    Api<?> list(@RequestParam(required=false) String businessDayId,
                @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        var day = businessDayId == null ? days.current() : days.byId(businessDayId);
        return Api.ok(day == null ? Page.of(List.of(), page, size) : orders.page(day.id(), page, size));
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

    record VoidInput(String tableId, String reason) {}

    @PostMapping("/consumptions/{id}/void")
    Api<?> voidSession(Principal p, @PathVariable String id, @RequestBody VoidInput input) {
        return store.write(p.getName(), input, () -> orders.voidSession(p.getName(), id, input.tableId, input.reason));
    }

    @GetMapping("/transfers")
    Api<?> transfers() {
        var day = days.current();
        return Api.ok(day == null ? List.of() : orders.transfers(day.id()));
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

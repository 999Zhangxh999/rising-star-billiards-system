package com.billiard.manage.table;

import java.security.Principal;
import java.util.Map;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.booking.BookingService;
import com.billiard.manage.common.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class TableController {
    record Deposit(String amount) {}
    private final BookingService bookings;
    private final TableService tables;
    private final DayService days;
    private final Store store;

    public TableController(TableService tables, DayService days, Store store, BookingService bookings) {
        this.bookings = bookings;
        this.tables = tables;
        this.days = days;
        this.store = store;
    }

    @GetMapping("/customer/tables")
    Api<?> customer(Principal actor) {
        return list(actor.getName());
    }

    @GetMapping({"/staff/tables", "/admin/tables"})
    Api<?> staff() {
        return list(null);
    }

    private Api<?> list(String customer) {
        bookings.expire();
        var now = store.now();
        var day = days.current();
        boolean accepting = day != null && day.accepts(now);
        return Api.ok(Map.of("items", tables.list(accepting && (customer == null || !bookings.hasActive(customer)), customer != null), "serverTime", now,
                "depositAmount", store.deposit(), "accepting", accepting));
    }

    @PostMapping("/staff/tables/{id}/{action:pause|resume}")
    Api<?> pause(Principal actor, @PathVariable String id, @PathVariable String action) {
        return store.write(actor.getName(), action, () -> {
            days.requireDuty(actor.getName());
            return tables.pause(actor.getName(), id, "pause".equals(action));
        });
    }

    record Maintenance(Boolean paused) {}

    @PatchMapping("/staff/tables/{id}/maintenance")
    Api<?> maintenance(Principal actor, @PathVariable String id, @RequestBody Maintenance input) {
        return store.write(actor.getName(), input, () -> {
            days.requireDuty(actor.getName());
            BusinessError.validate(input.paused != null, "INVALID_STATE", "请指定维修状态");
            return tables.maintenance(actor.getName(), id, input.paused);
        });
    }

    @PutMapping("/admin/tables/{id}/hourly-rate")
    Api<?> hourlyRate(Principal actor, @PathVariable String id, @RequestBody Deposit input) {
        return store.write(actor.getName(), input, () -> tables.price(actor.getName(), id, input.amount));
    }

    @PostMapping("/admin/tables")
    Api<?> add(Principal actor, @RequestBody TableService.Edit input) {
        return edit(actor, null, input);
    }

    @PatchMapping("/admin/tables/{id}")
    Api<?> edit(Principal actor, @PathVariable String id, @RequestBody TableService.Edit input) {
        return store.write(actor.getName(), input, () -> {
            var row = tables.save(actor.getName(), id, input);
            var day = days.current();
            return tables.view(row, day != null && day.accepts(store.now()), false);
        });
    }

    @PutMapping("/admin/config/deposit")
    Api<?> config(Principal actor, @RequestBody Deposit input) {
        return store.write(actor.getName(), input, () -> store.configure(actor.getName(), input.amount));
    }
}

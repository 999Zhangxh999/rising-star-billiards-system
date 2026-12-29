package com.billiard.manage.statistics;

import java.security.Principal;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import com.billiard.manage.consumption.OrderService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/admin")
class ReportController {
    record Actual(String actualAmount, String reason) {}
    private final DayService days;
    private final ReportService reports;
    private final OrderService orders;
    private final Store store;

    public ReportController(DayService days, ReportService reports, OrderService orders, Store store) {
        this.days = days;
        this.reports = reports;
        this.orders = orders;
        this.store = store;
    }

    @PatchMapping("/consumptions/{id}/group-actual-amount")
    Api<?> actual(Principal p, @PathVariable String id, @RequestBody Actual input) {
        return store.write(p.getName(), input, () -> orders.groupActual(p.getName(), id, input.actualAmount, input.reason));
    }

    @GetMapping("/overview")
    Api<?> overview(@RequestParam(required=false) String businessDayId) {
        return Api.ok(reports.overview(reports.resolve(businessDayId)));
    }

    @GetMapping("/business-days")
    Api<?> history(@RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        return Api.ok(Page.of(days.history(), page, size));
    }

    @GetMapping("/attendance")
    Api<?> attendance(@RequestParam(required=false) String businessDayId) {
        return Api.ok(days.attendance(null, reports.resolve(businessDayId)));
    }

    @GetMapping("/reports/ledger")
    Api<?> ledger(@RequestParam(required=false) String businessDayId, @RequestParam(required=false) String channel,
                  @RequestParam(required=false) String tableId, @RequestParam(defaultValue="1") int page,
                  @RequestParam(defaultValue="20") int size) {
        return Api.ok(Page.of(reports.ledger(reports.resolve(businessDayId), tableId, channel), page, size));
    }

    @GetMapping("/reports/{kind:channels|tables}")
    Api<?> breakdown(@PathVariable String kind, @RequestParam(required=false) String businessDayId) {
        return Api.ok(reports.breakdown(reports.resolve(businessDayId), kind.equals("tables")));
    }
}

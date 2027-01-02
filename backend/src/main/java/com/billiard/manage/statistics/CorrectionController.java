package com.billiard.manage.statistics;

import com.billiard.manage.booking.BookingService;
import com.billiard.manage.common.*;
import com.billiard.manage.consumption.OrderService;
import java.security.Principal;
import java.util.Objects;
import org.springframework.web.bind.annotation.*;
import static com.billiard.manage.common.BusinessError.validate;

@RestController
@RequestMapping("/api/v1/admin/corrections")
class CorrectionController {
    private final Store store;
    private final OrderService orders;
    private final BookingService bookings;
    private final CorrectionMapper corrections;

    CorrectionController(Store store, OrderService orders, BookingService bookings, CorrectionMapper corrections) {
        this.store = store;
        this.orders = orders;
        this.bookings = bookings;
        this.corrections = corrections;
    }

    @PostMapping
    Api<?> correct(Principal actor, @RequestBody AmountCorrection input) {
        return store.write(actor.getName(), input, () -> {
            validate(input.businessDayId() != null && !input.businessDayId().isBlank()
                    && input.targetId() != null && !input.targetId().isBlank(),
                    "TARGET_REQUIRED", "请选择营业日和原始账目");
            String id = "depositRevenue".equals(input.field())
                    ? bookings.correctClosedRevenue(actor.getName(), input)
                    : orders.correctClosed(actor.getName(), input);
            return Objects.requireNonNull(corrections.find(input.businessDayId(), id));
        });
    }

    @GetMapping
    Api<?> history(@RequestParam String businessDayId, @RequestParam(required=false) String targetId,
                   @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        var rows = corrections.list(businessDayId, targetId, size, Page.offset(page, size));
        return Api.ok(new Page<>(rows, corrections.count(businessDayId, targetId), page, size));
    }
}

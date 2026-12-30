package com.billiard.manage.customer;

import com.billiard.manage.booking.Booking;
import com.billiard.manage.booking.BookingService;
import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import static com.billiard.manage.common.BusinessError.*;

@RestController
@RequestMapping("/api/v1")
class ManagementController {
    record Decision(String result, String note) {}
    private final Store store;
    private final BookingService bookings;
    private final DayService days;
    private final ManagementMapper mapper;
    private final PortalService portal;

    ManagementController(Store store, BookingService bookings, DayService days, ManagementMapper mapper,
                         PortalService portal) {
        this.store = store;
        this.bookings = bookings;
        this.days = days;
        this.mapper = mapper;
        this.portal = portal;
    }

    private long offset(int page, int size) {
        validate(page >= 1 && size >= 1 && size <= 100, "INVALID_PAGE", "页码从 1 开始，每页 1–100 条");
        return (long) (page - 1) * size;
    }

    @GetMapping("/admin/reservations")
    Api<Page<ManagementMapper.Reservation>> adminBookings(@RequestParam String businessDayId,
            @RequestParam(required=false) Booking.Status status, @RequestParam(defaultValue="1") int page,
            @RequestParam(defaultValue="20") int size) {
        long start = offset(page, size);
        found(days.byId(businessDayId), "BUSINESS_DAY_NOT_FOUND", "营业日不存在");
        bookings.expire();
        return Api.ok(new Page<>(mapper.reservations(businessDayId, status, start, size),
                mapper.reservationCount(businessDayId, status), page, size));
    }

    @GetMapping({"/admin/appeals", "/staff/appeals"})
    Api<Page<ManagementMapper.Appeal>> appealList(@RequestParam(required=false) String businessDayId,
            @RequestParam(required=false) ManagementMapper.State status, @RequestParam(defaultValue="1") int page,
            @RequestParam(defaultValue="20") int size) {
        long start = offset(page, size);
        return Api.ok(new Page<>(mapper.appeals(businessDayId, status, start, size),
                mapper.appealCount(businessDayId, status), page, size));
    }

    @GetMapping({"/admin/appeals/{id}", "/staff/appeals/{id}"})
    Api<ManagementMapper.Appeal> appealDetail(@PathVariable String id) {
        return Api.ok(found(mapper.appealDetail(id), "APPEAL_NOT_FOUND", "申诉不存在"));
    }

    @PatchMapping({"/admin/appeals/{id}", "/staff/appeals/{id}"})
    Api<?> decideAppeal(Authentication actor, @PathVariable String id, @RequestBody Decision input) {
        return store.write(actor.getName(), input, () -> {
            if (actor.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_STAFF"))) {
                days.requireDuty(actor.getName());
            }
            portal.resolveAppeal(id, input.result(), input.note(), actor.getName());
            return mapper.appealDetail(id);
        });
    }
}

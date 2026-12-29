package com.billiard.manage.booking;

import java.security.Principal;
import com.billiard.manage.common.*;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("(dev | test) & !prod")
class MockPaymentController {
    private final BookingService bookings;
    private final Store store;

    public MockPaymentController(BookingService bookings, Store store) {
        this.bookings = bookings;
        this.store = store;
    }

    @PostMapping("/api/v1/dev/payments/{paymentNo}/simulate-success")
    Api<?> pay(Principal p, @PathVariable String paymentNo) {
        return store.write(p.getName(), paymentNo, () -> bookings.paymentSuccess(p.getName(), paymentNo));
    }
}

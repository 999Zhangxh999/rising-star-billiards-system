package com.billiard.manage.booking;

import java.security.Principal;
import com.billiard.manage.common.*;
import com.billiard.manage.customer.PortalService;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("(dev | test) & !prod")
class MockPaymentController {
    private final PortalService portal;
    private final Store store;

    public MockPaymentController(PortalService portal, Store store) {
        this.portal = portal;
        this.store = store;
    }

    @PostMapping("/api/v1/dev/payments/{paymentNo}/simulate-success")
    Api<?> pay(Principal p, @PathVariable String paymentNo) {
        return store.write(p.getName(), paymentNo, () -> portal.paySuccess(p.getName(), paymentNo));
    }
}

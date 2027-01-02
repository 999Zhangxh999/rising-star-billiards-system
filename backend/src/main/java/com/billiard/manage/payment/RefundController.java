package com.billiard.manage.payment;

import com.billiard.manage.common.*;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/admin/refund-tasks")
class RefundController {
    private final PaymentMapper mapper;
    private final Store store;

    RefundController(PaymentMapper mapper, Store store) {
        this.mapper = mapper;
        this.store = store;
    }

    @GetMapping("/summary")
    Api<?> refundSummary() {
        return Api.ok(java.util.Map.of("stalled", mapper.stalled(store.now().minusMinutes(30)),
                "inconsistent", mapper.discrepancies()));
    }

    @GetMapping
    Api<?> refundTasks() {
        return Api.ok(mapper.pending());
    }

    @PostMapping("/{id}/retry")
    Api<?> retryRefund(Principal principal, @PathVariable String id) {
        return store.write(principal.getName(), id, () -> {
            BusinessError.check(mapper.retry(id, store.now()) == 1, "REFUND_NOT_RETRYABLE", "仅可重试已暂停且等待期结束的任务");
            store.audit(principal.getName(), "REFUND_RETRY", id, null, null, "重新核对原退款单");
            return true;
        });
    }
}

package com.billiard.manage.customer;

import java.security.Principal;
import com.billiard.manage.common.Api;
import com.billiard.manage.common.Store;
import org.springframework.web.bind.annotation.*;

/**
 * 顾客端接口（84 屏原型）：首页 / 门店 / 2.5D 选台地图 / 球台详情 / 收银台 / 票根 / 押金申诉。
 * 写入接口全部经 Store.write：要求 UUID Idempotency-Key，同键同体重放返回同一结果，同键异体 409。
 * 响应统一 { code, message, data, traceId }。
 */
@RestController
@RequestMapping("/api/v1/customer")
public class PortalController {
    record Create(String tableId, String name,
                  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                  @io.swagger.v3.oas.annotations.media.Schema(description = "顾客确认的押金金额，价格变化时返回 409", example = "20.00")
                  String expectedDepositAmount) {}
    record Phone(String code) {}
    record Nickname(String nickname) {}
    record Appeal(String reason, String description) {}

    private final PortalService portal;
    private final Store store;

    public PortalController(PortalService portal, Store store) {
        this.portal = portal;
        this.store = store;
    }

    /* ---------- 只读 ---------- */

    @GetMapping("/me")
    Api<?> me(Principal p) {
        return Api.ok(portal.me(p.getName()));
    }

    @GetMapping("/home")
    Api<?> home(Principal p) {
        return Api.ok(portal.home(p.getName()));
    }

    @GetMapping("/store")
    Api<?> store(Principal p) {
        return Api.ok(portal.storePage(p.getName()));
    }

    @GetMapping("/map")
    Api<?> map(Principal p) {
        return Api.ok(portal.map(p.getName()));
    }

    @GetMapping("/tables/{id}")
    Api<?> table(Principal p, @PathVariable String id) {
        return Api.ok(portal.tableDetail(p.getName(), id));
    }

    @GetMapping("/reservations/active")
    Api<?> active(Principal p) {
        return Api.ok(portal.active(p.getName()));
    }

    @GetMapping("/reservations")
    Api<?> list(Principal p, @RequestParam(required = false) String tab,
                @RequestParam(required = false) String page, @RequestParam(required = false) String size) {
        return Api.ok(portal.list(p.getName(), tab, page, size));
    }

    @GetMapping("/reservations/{id}")
    Api<?> detail(Principal p, @PathVariable String id) {
        return Api.ok(portal.ticket(p.getName(), id));
    }

    @GetMapping("/appeals")
    Api<?> appeals(Principal p) {
        return Api.ok(portal.appeals(p.getName()));
    }

    /* ---------- 写入（幂等） ---------- */

    @PatchMapping("/me")
    Api<?> nickname(Principal p, @RequestBody Nickname input) {
        return store.write(p.getName(), input, () -> portal.updateNickname(p.getName(), input.nickname()));
    }

    @PostMapping("/phone/authorize")
    Api<?> authorizePhone(Principal p, @RequestBody Phone input) {
        return store.write(p.getName(), input, () -> portal.authorizePhone(p.getName(), input.code()));
    }

    @PostMapping("/reservations")
    Api<?> create(Principal p, @RequestBody Create input) {
        return store.write(p.getName(), input, () -> portal.create(p.getName(), input.tableId(), input.name(), input.expectedDepositAmount()));
    }

    @PostMapping("/reservations/{id}/cancel")
    Api<?> cancel(Principal p, @PathVariable String id) {
        return store.write(p.getName(), id, () -> portal.cancel(p.getName(), id));
    }

    @PostMapping("/reservations/{id}/appeals")
    Api<?> appeal(Principal p, @PathVariable String id, @RequestBody Appeal input) {
        return store.write(p.getName(), input,
                () -> portal.createAppeal(p.getName(), id, input.reason(), input.description()));
    }

    @PostMapping("/payments/{paymentNo}/cancel")
    Api<?> cancelPayment(Principal p, @PathVariable String paymentNo) {
        return store.write(p.getName(), paymentNo, () -> portal.cancelPayment(p.getName(), paymentNo));
    }
}

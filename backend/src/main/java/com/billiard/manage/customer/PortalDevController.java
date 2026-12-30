package com.billiard.manage.customer;

import com.billiard.manage.common.Api;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

/**
 * 演示 / 联调接口（仅 (dev | test) &amp; !prod 环境，SecurityConfig 要求 CUSTOMER 角色，即已登录的顾客模拟账号）。
 * 对应原型里「吧台 / 门店」一侧的动作：验券、现场开台、暂停预约、处理申诉、拨时钟、开班收班、重置演示数据。
 */
@RestController
@RequestMapping("/api/v1/dev")
@Profile("(dev | test) & !prod")
@org.springframework.context.annotation.Conditional(MemorySandbox.class)
public class PortalDevController {
    record Verify(String tail, String tableCode, Boolean late) {}
    record Resolve(String result, String note) {}
    record TableBody(String tableCode) {}
    record RefundMode(String mode) {}

    private final PortalDevService dev;

    public PortalDevController(PortalDevService dev) {
        this.dev = dev;
    }

    @GetMapping("/time")
    Api<?> time() {
        return Api.ok(dev.currentTime());
    }

    @PostMapping("/clock")
    Api<?> clock(@RequestBody(required = false) Map<String, Object> body) {
        return Api.ok(dev.setClock(body));
    }

    @PostMapping("/store/open")
    Api<?> openStore() {
        return Api.ok(dev.openStore());
    }

    @PostMapping("/store/close")
    Api<?> closeStore() {
        return Api.ok(dev.closeStore());
    }

    @PostMapping("/store/deposit")
    Api<?> deposit(@RequestBody(required = false) Map<String, Object> body) {
        Object amount = body == null ? null : body.get("amount");
        return Api.ok(dev.setDeposit(amount == null ? null : String.valueOf(amount)));
    }

    @PostMapping("/refund-mode")
    Api<?> refundMode(@RequestBody RefundMode input) {
        return Api.ok(dev.setRefundMode(input.mode()));
    }

    @PostMapping("/staff/verify")
    Api<?> verify(@RequestBody Verify input) {
        return Api.ok(dev.verify(input.tail(), input.tableCode(), Boolean.TRUE.equals(input.late())));
    }

    @PostMapping("/staff/sessions")
    Api<?> openSession(@RequestBody TableBody input) {
        return Api.ok(dev.openSession(input.tableCode()));
    }

    @PostMapping("/staff/sessions/{code}/close")
    Api<?> closeSession(@PathVariable String code) {
        return Api.ok(dev.closeSession(code));
    }

    @PostMapping("/staff/tables/{code}/pause")
    Api<?> pause(@PathVariable String code) {
        return Api.ok(dev.pauseTable(code, true));
    }

    @PostMapping("/staff/tables/{code}/resume")
    Api<?> resume(@PathVariable String code) {
        return Api.ok(dev.pauseTable(code, false));
    }

    @PostMapping("/staff/appeals/{id}/resolve")
    Api<?> resolve(@PathVariable String id, @RequestBody Resolve input) {
        return Api.ok(dev.resolveAppeal(id, input.result(), input.note()));
    }

    @PostMapping("/refunds/{bookingId}/simulate-success")
    Api<?> confirmRefund(@PathVariable String bookingId) {
        return Api.ok(dev.confirmRefund(bookingId));
    }

    @PostMapping("/reset")
    Api<?> reset() {
        return Api.ok(dev.reset());
    }
}

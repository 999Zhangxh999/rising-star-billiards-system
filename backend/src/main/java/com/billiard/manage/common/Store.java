package com.billiard.manage.common;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.math.BigDecimal;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.*;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.billiard.manage.common.BusinessError.*;

@Service
public class Store {
    private final StoreMapper mapper;
    private final Clock clock;
    private final ObjectMapper json;
    private final HttpServletRequest request;

    public Store(StoreMapper mapper, Clock clock, ObjectMapper json, HttpServletRequest request) {
        this.mapper = mapper;
        this.clock = clock;
        this.json = json;
        this.request = request;
    }

    public static String id() {
        return UUID.randomUUID().toString();
    }

    public LocalDateTime now() {
        return LocalDateTime.now(clock).truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
    }

    // Use the same write gate as normal commands, scheduled continuations and sandbox actions.
    // A locking read sees the latest committed number even under MySQL REPEATABLE READ.
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public int nextBookingNo(String day) {
        mapper.lock();
        var last = mapper.lastBookingNo(day);
        return last == null ? 1 : Math.incrementExact(last);
    }

    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public int nextOrderNo(String day) {
        mapper.lock();
        var last = mapper.lastOrderNo(day);
        return last == null ? 1 : Math.incrementExact(last);
    }

    public BigDecimal deposit() {
        return mapper.deposit();
    }

    /** 退款受理结果模式：SUCCESS 立即到账 / REFUNDING 原路退回中（由门店配置，模拟网关按此返回）。 */
    public String refundMode() {
        return mapper.refundMode();
    }

    public BigDecimal configure(String actor, String input) {
        var value = Money.parse(input);
        validate(value.signum() > 0, "AMOUNT_INVALID", "预约押金必须大于零");
        audit(actor, "DEPOSIT_CONFIG", "1", deposit(), value, null);
        mapper.depositUpdate(value);
        return value;
    }

    public String audit(String actor, String action, String target, Object before, Object after, String reason) {
        var auditId = id();
        mapper.audit(auditId, actor, action, target, before == null ? null : before.toString(),
                after == null ? null : after.toString(), reason, now());
        return auditId;
    }

    // Single-store write gate. Lock before reading business state, including scheduled transitions.
    // Receipts commit atomically with the operation, so retries survive Redis loss and restarts.
    @Transactional(rollbackFor = Exception.class)
    public Api<JsonNode> write(String actor, Object body, Supplier<?> command) {
        String key = request.getHeader("Idempotency-Key");
        validate(key != null && key.matches("(?i)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"),
                "IDEMPOTENCY_KEY_REQUIRED", "请提供 UUID 请求标识");
        String digest = digest(List.of(request.getMethod(), request.getRequestURI(), body));
        mapper.lock();
        var existing = mapper.receipt(actor, key);
        try {
            if (existing != null) {
                check(digest.equals(existing.digest()), "IDEMPOTENCY_KEY_REUSED", "请求标识已被其他操作使用");
                return Api.ok(json.readTree(existing.responseJson()));
            }
            JsonNode result = json.valueToTree(command.get());
            mapper.save(actor, key, digest, json.writeValueAsString(result), now().plusDays(1));
            return Api.ok(result);
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    @Transactional
    public void maintenance(Runnable action) {
        mapper.lock();
        action.run();
        mapper.purge(now());
    }

    private String digest(Object value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(value)));
        } catch (NoSuchAlgorithmException | com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}

package com.billiard.manage.common;

import org.slf4j.MDC;

public record Api<T>(String code, String message, T data, String traceId) {
    public static <T> Api<T> ok(T data) {
        return new Api<>("OK", "success", data, MDC.get("traceId"));
    }

    public static Api<Void> error(String code, String message) {
        return new Api<>(code, message, null, MDC.get("traceId"));
    }

    public static Api<Object> failure(String code, String message, Object data) {
        return new Api<>(code, message, data, MDC.get("traceId"));
    }
}

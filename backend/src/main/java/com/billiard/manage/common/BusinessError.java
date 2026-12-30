package com.billiard.manage.common;

public final class BusinessError extends RuntimeException {
    public final int status;
    public final String code;
    /** 可选的结构化补充信息（如 AMBIGUOUS_BOOKING 的候选列表），随响应包 data 返回。 */
    public final Object data;

    public BusinessError(int status, String code, String message) {
        this(status, code, message, null);
    }

    public BusinessError(int status, String code, String message, Object data) {
        super(message);
        this.status = status;
        this.code = code;
        this.data = data;
    }

    public static void check(boolean valid, String code, String message) {
        if (!valid) throw new BusinessError(409, code, message);
    }

    public static void validate(boolean valid, String code, String message) {
        if (!valid) throw new BusinessError(422, code, message);
    }

    public static <T> T found(T value, String code, String message) {
        if (value == null) throw new BusinessError(404, code, message);
        return value;
    }
}

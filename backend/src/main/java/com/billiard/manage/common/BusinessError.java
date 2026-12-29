package com.billiard.manage.common;

public final class BusinessError extends RuntimeException {
    public final int status;
    public final String code;

    public BusinessError(int status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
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

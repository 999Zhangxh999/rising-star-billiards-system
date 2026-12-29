package com.billiard.manage.common;

import java.math.BigDecimal;
import static com.billiard.manage.common.BusinessError.validate;

public final class Money {
    private Money() {}

    public static BigDecimal parse(String input) {
        validate(input != null && !input.isBlank(), "AMOUNT_REQUIRED", "请填写金额");
        validate(input.matches("[0-9]{1,6}([.][0-9]{1,2})?"), "AMOUNT_INVALID", "金额应为 0 至 999999.99，最多两位小数");
        return new BigDecimal(input).setScale(2);
    }
}

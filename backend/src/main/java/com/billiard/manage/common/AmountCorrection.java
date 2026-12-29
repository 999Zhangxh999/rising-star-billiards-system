package com.billiard.manage.common;

import java.math.BigDecimal;
import static com.billiard.manage.common.BusinessError.*;

public record AmountCorrection(String businessDayId, String targetId, String field,
                               String expectedAmount, String amount, String reason) {
    public BigDecimal checkedAmount(String day, BigDecimal current) {
        check(day.equals(businessDayId), "BUSINESS_DAY_MISMATCH", "账目与营业日不匹配");
        validate(reason != null && !reason.isBlank() && reason.length() <= 200,
                "REASON_REQUIRED", "请填写更正原因，最多 200 字");
        validate(current != null, "AMOUNT_UNCONFIRMED", "仅可更正已登记的金额");
        check(current.compareTo(Money.parse(expectedAmount)) == 0, "VERSION_CONFLICT", "金额已变更，请刷新账目");
        var next = Money.parse(amount);
        validate(next.compareTo(current) != 0, "AMOUNT_UNCHANGED", "新旧金额相同");
        return next;
    }
}

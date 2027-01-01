package com.billiard.manage.consumption;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import com.fasterxml.jackson.annotation.JsonProperty;

public record Consumption(String id, String businessDayId, String tableId, String bookingId, String type,
                          String channel, String packageId, String packageName, Integer plannedMinutes,
                          BigDecimal faceAmount, BigDecimal actualAmount, LocalDateTime startedAt,
                          LocalDateTime plannedEndAt, LocalDateTime endedAt, String openedBy,
                          boolean continueAsRegular, String sourceGroupId, String applicableType,
                          BigDecimal hourlyRate, String voidReason, String voidBy, int dailyNo) {
    @JsonProperty("status")
    public String status() {
        if (voidReason != null) return "VOIDED";
        return endedAt == null ? "IN_USE" : "CLOSED";
    }

    public boolean group() {
        return "GROUP".equals(type);
    }
}

package com.billiard.manage.booking;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record Booking(String id, String businessDayId, String tableId, String customerId, String name, Status status,
                      LocalDateTime createdAt, LocalDateTime payDeadline, LocalDateTime expiresAt,
                      LocalDateTime timedOutAt, BigDecimal depositAmount, BigDecimal depositRevenue,
                      LocalDateTime cancelledAt, LocalDateTime fulfilledAt, String conflictReason, int dailyNo) {
    public enum Status {
        WAIT_PAY, PAY_CLOSED, PAY_CONFLICT, ACTIVE, FULFILLED, CANCELLED, TIMED_OUT, FULFILLED_LATE
    }

    public boolean validAt(LocalDateTime time) {
        return status == Status.ACTIVE && time.isBefore(expiresAt);
    }
}

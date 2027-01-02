package com.billiard.manage.businessday;

import java.time.*;

public record BusinessDay(String id, LocalDate businessDate, String openedBy, LocalDateTime openedAt,
                          LocalDateTime closedAt) {
    @com.fasterxml.jackson.annotation.JsonProperty("status")
    public String status() {
        return closedAt == null ? "OPEN" : "CLOSED";
    }

    public static boolean bookingHours(LocalDateTime now) {
        return now.getHour() >= 10;
    }

    public boolean accepts(LocalDateTime now) {
        return bookingHours(now) && closedAt == null && businessDate.equals(now.toLocalDate()) && !now.isBefore(openedAt);
    }

    public LocalDateTime cap(LocalDateTime deadline) {
        var midnight = businessDate.plusDays(1).atStartOfDay();
        return deadline.isBefore(midnight) ? deadline : midnight;
    }
}

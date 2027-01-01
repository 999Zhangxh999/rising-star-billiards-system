package com.billiard.manage.customer;

import com.billiard.manage.booking.Booking;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
interface ManagementMapper {
    enum State { PENDING, ACCEPTED, REJECTED }

    record Reservation(String bookingId, String businessDayId, String tableId, String tableCode, String name,
            String phoneLast4, Booking.Status status, BigDecimal depositAmount, BigDecimal depositRevenue,
            LocalDateTime createdAt, LocalDateTime payDeadline, LocalDateTime paidAt, LocalDateTime expiresAt,
            LocalDateTime cancelledAt, LocalDateTime fulfilledAt, LocalDateTime timedOutAt, String conflictReason,
            String refundStatus, State appealStatus, String appealId, int dailyNo) {}

    record Appeal(String appealId, String bookingId, String businessDayId, String tableCode, String name,
            String phoneLast4, BigDecimal depositAmount, String refundStatus, String reason, String description,
            State status, LocalDateTime createdAt, LocalDateTime resolvedAt, String resolvedBy, String resolutionNote, int dailyNo, java.time.LocalDate businessDate) {}

    String BOOKING_FILTER = """
        WHERE b.business_day_id=#{day} AND (#{status} IS NULL OR b.status=#{status})
        """;
    String DETAILS = """
        JOIN billiard_table t ON t.id=b.table_id
        JOIN customer c ON c.id=b.customer_id
        LEFT JOIN refund_order r ON r.booking_id=b.id
        """;

    @Select("SELECT COUNT(*) FROM booking b " + BOOKING_FILTER)
    int reservationCount(String day, Booking.Status status);

    @Select("""
        SELECT b.id AS booking_id, b.business_day_id, b.table_id, t.code AS table_code, b.name, RIGHT(c.phone,4) AS phone_last4, b.status,
               b.deposit_amount, b.deposit_revenue, b.created_at, b.pay_deadline, p.paid_at, b.expires_at,
               b.cancelled_at, b.fulfilled_at, b.timed_out_at, b.conflict_reason, r.status AS refund_status,
               a.status AS appeal_status, a.id AS appeal_id, b.daily_no
        FROM booking b
        JOIN payment_order p ON p.booking_id=b.id
        LEFT JOIN booking_appeal a ON a.id=(SELECT last_a.id FROM booking_appeal last_a
            WHERE last_a.booking_id=b.id ORDER BY last_a.created_at DESC,last_a.id DESC LIMIT 1)
        """ + DETAILS + BOOKING_FILTER + " ORDER BY b.created_at DESC,b.id DESC LIMIT #{size} OFFSET #{offset}")
    List<Reservation> reservations(String day, Booking.Status status, long offset, int size);

    String APPEAL_FROM = " FROM booking_appeal a JOIN booking b ON b.id=a.booking_id JOIN business_day d ON d.id=b.business_day_id ";
    String APPEAL_FILTER = """
        WHERE (#{day} IS NULL OR b.business_day_id=#{day}) AND (#{status} IS NULL OR a.status=#{status})
        """;
    String APPEAL_SELECT = """
        SELECT a.id AS appeal_id,a.booking_id,b.business_day_id,t.code AS table_code,b.name,RIGHT(c.phone,4) AS phone_last4,b.deposit_amount,
               r.status AS refund_status,a.reason,a.description,a.status,a.created_at,a.resolved_at,
               a.resolved_by,a.resolution_note,b.daily_no,d.business_date
        """ + APPEAL_FROM + DETAILS;

    @Select("SELECT COUNT(*)" + APPEAL_FROM + APPEAL_FILTER)
    int appealCount(String day, State status);

    @Select(APPEAL_SELECT + APPEAL_FILTER + " ORDER BY a.created_at DESC,a.id DESC LIMIT #{size} OFFSET #{offset}")
    List<Appeal> appeals(String day, State status, long offset, int size);

    @Select(APPEAL_SELECT + " WHERE a.id=#{id}")
    Appeal appealDetail(String id);
}

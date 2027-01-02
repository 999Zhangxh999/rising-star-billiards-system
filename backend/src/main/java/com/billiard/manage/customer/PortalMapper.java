package com.billiard.manage.customer;

import com.billiard.manage.booking.Booking;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

/** 顾客端（84 屏）专用查询与状态写入。员工侧既有 Mapper 不动。 */
@Mapper
interface PortalMapper {

    /* ------------------------------ 行记录 ------------------------------ */

    record TableRow(String tableId, String tableCode, String tableType, double mapX, double mapY,
                    boolean enabled, boolean reservationPaused, String kind, String refId,
                    String reserverName, LocalDateTime reserverExpiresAt,
                    LocalDateTime occupiedSince, LocalDateTime occupiedUntil, String sessionPackageName) {}

    record TicketRow(String id, String businessDayId, String tableId, String customerId, String name, String status,
                     LocalDateTime createdAt, LocalDateTime payDeadline, LocalDateTime expiresAt,
                     LocalDateTime timedOutAt, BigDecimal depositAmount, BigDecimal depositRevenue,
                     LocalDateTime cancelledAt, LocalDateTime fulfilledAt, String conflictReason,
                     String tableCode, String tableType, LocalDate businessDate,
                     String paymentNo, String paymentStatus, LocalDateTime paidAt,
                     String refundId, String refundStatus, String refundReason, LocalDateTime refundCreatedAt,
                     String phone, String nickname, int dailyNo) {}

    record AppealRow(String id, String bookingId, String customerId, String reason, String description,
                     String status, LocalDateTime createdAt, LocalDateTime resolvedAt, String resolvedBy,
                     String resolutionNote) {}

    record AppealListRow(String id, String bookingId, String customerId, String reason, String description,
                         String status, LocalDateTime createdAt, LocalDateTime resolvedAt, String resolvedBy,
                         String resolutionNote, String tableCode, LocalDate businessDate) {
        AppealRow base() {
            return new AppealRow(id, bookingId, customerId, reason, description, status, createdAt, resolvedAt,
                    resolvedBy, resolutionNote);
        }
    }

    /* ------------------------------ 球台（含占用与预约人） ------------------------------ */

    String TABLE_SELECT = """
        SELECT t.id AS table_id, t.code AS table_code, t.type AS table_type, t.map_x AS map_x, t.map_y AS map_y,
               (t.enabled AND NOT t.maintenance) AS enabled, t.reservation_paused AS reservation_paused,
               o.kind AS kind, o.ref_id AS ref_id,
               b.name AS reserver_name, b.expires_at AS reserver_expires_at,
               co.started_at AS occupied_since, co.planned_end_at AS occupied_until,
               co.package_name AS session_package_name
        FROM billiard_table t
        LEFT JOIN table_occupancy o ON o.table_id = t.id
        LEFT JOIN booking b ON o.kind = 'BOOKING' AND b.id = o.ref_id
        LEFT JOIN consumption_order co ON o.kind <> 'BOOKING' AND co.id = o.ref_id
        """;

    @Select(TABLE_SELECT + " ORDER BY t.code")
    List<TableRow> tables();

    @Select(TABLE_SELECT + " WHERE t.id = #{key} OR t.code = #{key}")
    TableRow table(String key);

    /* ------------------------------ 票根 / 预约（统一视图数据源） ------------------------------ */

    String TICKET_SELECT = """
        SELECT b.id, b.business_day_id, b.table_id, b.customer_id, b.name, b.status, b.created_at,
               b.pay_deadline, b.expires_at, b.timed_out_at, b.deposit_amount, b.deposit_revenue,
               b.cancelled_at, b.fulfilled_at, b.conflict_reason, t.code AS table_code, t.type AS table_type, d.business_date AS business_date,
               p.payment_no AS payment_no, p.status AS payment_status, p.paid_at AS paid_at,
               r.id AS refund_id, r.status AS refund_status, r.reason AS refund_reason, r.created_at AS refund_created_at,
               c.phone AS phone, c.nickname AS nickname, b.daily_no
        FROM booking b
        JOIN billiard_table t ON t.id = b.table_id
        JOIN business_day d ON d.id = b.business_day_id
        JOIN customer c ON c.id = b.customer_id
        LEFT JOIN payment_order p ON p.booking_id = b.id
        LEFT JOIN refund_order r ON r.booking_id = b.id
        """;

    @Select(TICKET_SELECT + " WHERE b.id = #{id}")
    TicketRow ticket(String id);

    @Select(TICKET_SELECT + " WHERE b.holding_customer = #{customerId}")
    TicketRow activeTicket(String customerId);

    String HISTORY = """
         WHERE b.customer_id = #{customerId} AND b.status IN
         <foreach collection="statuses" item="state" open="(" separator="," close=")">#{state}</foreach>
        """;

    @Select("<script>SELECT COUNT(*) FROM booking b " + HISTORY + "</script>")
    int ticketCount(String customerId, List<String> statuses);

    @Select("<script>" + TICKET_SELECT + HISTORY
            + " ORDER BY b.created_at DESC, b.id DESC LIMIT #{size} OFFSET #{offset}</script>")
    List<TicketRow> ticketsOf(String customerId, List<String> statuses, int size, long offset);

    /* ------------------------------ 申诉 ------------------------------ */

    @Insert("""
        INSERT INTO booking_appeal(id, booking_id, customer_id, reason, description, status, created_at)
        VALUES(#{id}, #{bookingId}, #{customerId}, #{reason}, #{description}, 'PENDING', #{createdAt})
        """)
    void insertAppeal(String id, String bookingId, String customerId, String reason, String description, LocalDateTime createdAt);

    @Select("SELECT * FROM booking_appeal WHERE id = #{id}")
    AppealRow appeal(String id);

    @Select("SELECT * FROM booking_appeal WHERE booking_id = #{bookingId} ORDER BY created_at DESC, id DESC LIMIT 1")
    AppealRow latestAppeal(String bookingId);

    @Select("SELECT * FROM booking_appeal WHERE booking_id = #{bookingId} AND status = 'PENDING'")
    AppealRow openAppeal(String bookingId);

    @Select("""
        SELECT a.*, t.code AS table_code, d.business_date AS business_date
        FROM booking_appeal a
        JOIN booking b ON b.id = a.booking_id
        JOIN billiard_table t ON t.id = b.table_id
        JOIN business_day d ON d.id = b.business_day_id
        WHERE a.customer_id = #{customerId}
        ORDER BY a.created_at DESC, a.id DESC
        """)
    List<AppealListRow> appealsOf(String customerId);

    @Update("""
        UPDATE booking_appeal SET status = #{status}, resolved_at = #{at}, resolved_by = #{by},
               resolution_note = #{note}
        WHERE id = #{id} AND status = 'PENDING'
        """)
    int resolveAppeal(String id, String status, LocalDateTime at, String by, String note);

    @Update("UPDATE refund_order SET status = 'SUCCESS' WHERE booking_id = #{bookingId} AND status = 'REFUNDING'")
    int confirmRefund(String bookingId);

    @Delete("DELETE FROM refund_task WHERE refund_id IN (SELECT id FROM refund_order WHERE booking_id=#{bookingId})")
    void clearRefundTask(String bookingId);

    /* ------------------------------ 计数与演示（dev）辅助 ------------------------------ */

    @Select("SELECT COUNT(*) FROM booking WHERE status = 'ACTIVE' AND expires_at > #{now}")
    int countActiveUnexpired(LocalDateTime now);

    @Select("SELECT COUNT(*) FROM table_occupancy WHERE kind <> 'BOOKING'")
    int countInUse();

    @Select("SELECT COUNT(*) FROM booking WHERE business_day_id = #{dayId} AND status = 'ACTIVE'")
    int countActiveInDay(String dayId);

    @Select("SELECT COUNT(*) FROM booking WHERE business_day_id = #{dayId} AND status = 'WAIT_PAY'")
    int countPendingInDay(String dayId);

    @Update("UPDATE business_day SET closed_at = #{at} WHERE id = #{id} AND closed_at IS NULL")
    int closeDay(String id, LocalDateTime at);

    @Update("UPDATE attendance_record SET clock_out_at = #{at} WHERE business_day_id = #{id} AND clock_out_at IS NULL")
    void clockOutDay(String id, LocalDateTime at);

    @Update("UPDATE store_config SET refund_mode = #{mode} WHERE id = 1")
    void setRefundMode(String mode);

    @Insert("""
        INSERT INTO consumption_order(id, business_day_id, table_id, type, channel, started_at, opened_by, daily_no)
        VALUES(#{id}, #{dayId}, #{tableId}, 'REGULAR', 'REGULAR', #{startedAt}, 'staff01', #{dailyNo})
        """)
    void insertSession(String id, String dayId, String tableId, LocalDateTime startedAt, int dailyNo);

    @Update("""
        UPDATE consumption_order SET ended_at = #{at},
               actual_amount = CASE WHEN type = 'REGULAR' THEN COALESCE(actual_amount, 0) ELSE actual_amount END
        WHERE id = #{id} AND ended_at IS NULL
        """)
    int endSession(String id, LocalDateTime at);

    @Insert("INSERT INTO table_occupancy(table_id, kind, ref_id) VALUES(#{tableId}, #{kind}, #{refId})")
    void takeOccupancy(String tableId, String kind, String refId);

    @Delete("DELETE FROM table_occupancy WHERE table_id = #{tableId} AND ref_id = #{refId}")
    int releaseOccupancy(String tableId, String refId);

    @Update("UPDATE billiard_table SET reservation_paused = #{paused} WHERE id = #{tableId}")
    void setPaused(String tableId, boolean paused);
}

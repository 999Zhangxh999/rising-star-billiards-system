package com.billiard.manage.booking;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;
import com.billiard.manage.booking.Booking.Status;

@Mapper
interface BookingMapper {
    @Select("SELECT * FROM booking WHERE id=#{id}")
    Booking find(String id);

    @Select("SELECT * FROM booking WHERE business_day_id=#{day} ORDER BY daily_no DESC")
    List<Booking> list(String day);

    String FILTER = """
        FROM booking b JOIN customer c ON c.id=b.customer_id
        WHERE (#{fromTime} IS NULL OR b.created_at >= #{fromTime})
          AND (#{untilTime} IS NULL OR b.created_at < #{untilTime})
          AND (#{phone} IS NULL OR c.phone LIKE CONCAT('%', #{phone}))
          AND (#{tableId} IS NULL OR b.table_id=#{tableId})
          AND (#{status}='ALL' OR b.status=#{status} OR (#{status}='CURRENT' AND b.status IN ('WAIT_PAY','ACTIVE')))
        """;

    @Select("SELECT COUNT(*) " + FILTER)
    int count(BookingService.Filter filter);

    @Select("SELECT b.* " + FILTER + " ORDER BY b.created_at,b.daily_no LIMIT #{size} OFFSET #{offset}")
    List<Booking> search(BookingService.Filter filter);

    @Select("SELECT COUNT(*) FROM booking WHERE holding_customer=#{customer}")
    int active(String customer);

    @Select("SELECT id FROM booking WHERE holding_customer=#{customer}")
    String activeId(String customer);

    @Insert("""
        INSERT INTO booking(id,business_day_id,table_id,customer_id,name,status,created_at,pay_deadline,deposit_amount,daily_no)
        VALUES(#{id},#{businessDayId},#{tableId},#{customerId},#{name},#{status},#{createdAt},#{payDeadline},#{depositAmount},#{dailyNo})
        """)
    void create(Booking booking);

    @Update("""
        UPDATE booking SET status=#{next},expires_at=COALESCE(#{expires},expires_at),
          timed_out_at=COALESCE(#{timeout},timed_out_at)
        WHERE id=#{id} AND status=#{previous}
        """)
    int transition(String id, Status previous, Status next, LocalDateTime expires, LocalDateTime timeout);

    @Select("""
        SELECT * FROM booking WHERE (status='WAIT_PAY' AND pay_deadline<=#{now})
          OR (status='ACTIVE' AND expires_at<=#{now})
        """)
    List<Booking> due(LocalDateTime now);

    @Update("UPDATE booking SET deposit_revenue=#{amount} WHERE id=#{id}")
    void revenue(String id, BigDecimal amount);

    @Update("""
        UPDATE booking SET status='PAY_CONFLICT', conflict_reason=#{reason}
        WHERE id=#{id} AND status IN ('WAIT_PAY','PAY_CLOSED')
        """)
    int payConflict(String id, String reason);

    @Update("""
        UPDATE booking SET status='ACTIVE', expires_at=#{expiresAt}
        WHERE id=#{id} AND status IN ('WAIT_PAY','PAY_CLOSED')
        """)
    int activate(String id, LocalDateTime expiresAt);

    @Update("UPDATE booking SET status='CANCELLED', cancelled_at=#{at} WHERE id=#{id} AND status='ACTIVE'")
    int cancel(String id, LocalDateTime at);

    @Update("UPDATE booking SET status='FULFILLED', fulfilled_at=#{at} WHERE id=#{id} AND status='ACTIVE'")
    int fulfill(String id, LocalDateTime at);

    @Update("""
        UPDATE booking SET status='FULFILLED_LATE', fulfilled_at=#{at}
        WHERE id=#{id} AND status='TIMED_OUT'
        """)
    int fulfillLate(String id, LocalDateTime at);

    @Update("UPDATE booking SET fulfilled_at=COALESCE(fulfilled_at,#{at}) WHERE id=#{id}")
    void stampFulfilled(String id, LocalDateTime at);

    @Select("""
        SELECT b.* FROM booking b JOIN customer c ON c.id=b.customer_id
        WHERE b.status=#{status} AND c.phone IS NOT NULL AND RIGHT(c.phone,4)=#{tail}
        ORDER BY b.created_at, b.id
        """)
    List<Booking> byTail(String status, String tail);
}

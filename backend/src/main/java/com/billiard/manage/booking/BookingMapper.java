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

    @Select("SELECT * FROM booking WHERE business_day_id=#{day} ORDER BY created_at DESC,id")
    List<Booking> list(String day);

    @Select("SELECT COUNT(*) FROM booking WHERE active_customer=#{customer}")
    int active(String customer);

    @Select("SELECT id FROM booking WHERE customer_id=#{customer} AND status='ACTIVE'")
    String activeId(String customer);

    @Insert("""
        INSERT INTO booking(id,business_day_id,table_id,customer_id,name,status,created_at,pay_deadline,deposit_amount)
        VALUES(#{id},#{businessDayId},#{tableId},#{customerId},#{name},#{status},#{createdAt},#{payDeadline},#{depositAmount})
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
        UPDATE booking SET status='FULFILLED_LATE', fulfilled_at=#{at}, deposit_revenue=deposit_amount
        WHERE id=#{id} AND status='TIMED_OUT'
        """)
    int fulfillLate(String id, LocalDateTime at);

    @Update("UPDATE booking SET fulfilled_at=COALESCE(fulfilled_at,#{at}) WHERE id=#{id}")
    void stampFulfilled(String id, LocalDateTime at);

    @Update("UPDATE booking SET status='PAY_CLOSED' WHERE id=#{id} AND status='WAIT_PAY'")
    int closePay(String id);

    @Select("""
        SELECT b.* FROM booking b JOIN customer c ON c.id=b.customer_id
        WHERE b.status=#{status} AND c.phone IS NOT NULL AND RIGHT(c.phone,4)=#{tail}
        ORDER BY b.created_at, b.id
        """)
    List<Booking> byTail(String status, String tail);
}

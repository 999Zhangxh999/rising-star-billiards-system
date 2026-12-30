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

    @Select("SELECT COUNT(*) FROM booking WHERE holding_customer=#{customer}")
    int active(String customer);

    @Select("SELECT * FROM booking WHERE customer_id=#{customer} ORDER BY created_at DESC,id")
    List<Booking> history(String customer);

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
}

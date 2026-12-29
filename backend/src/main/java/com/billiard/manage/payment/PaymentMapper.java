package com.billiard.manage.payment;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.apache.ibatis.annotations.*;

@Mapper
interface PaymentMapper {
    @Insert("INSERT INTO payment_order VALUES(#{no},#{booking},#{amount},'PENDING',NULL)")
    void create(String no, String booking, BigDecimal amount);

    @Select("SELECT booking_id FROM payment_order WHERE payment_no=#{no}")
    String booking(String no);

    @Select("""
        SELECT p.payment_no,p.amount,p.paid_at,r.id AS refund_order_no,r.status AS refund_status
        FROM payment_order p LEFT JOIN refund_order r ON r.booking_id=p.booking_id WHERE p.booking_id=#{booking}
        """)
    PaymentService.Payment find(String booking);

    @Update("UPDATE payment_order SET status='SUCCESS',paid_at=#{at} WHERE payment_no=#{no} AND paid_at IS NULL")
    int paid(String no, LocalDateTime at);

    @Update("UPDATE payment_order SET status='CLOSED' WHERE booking_id=#{booking} AND status='PENDING'")
    void close(String booking);

    @Insert("INSERT INTO refund_order VALUES(#{id},#{booking},#{no},#{amount},#{status},#{reason},#{now})")
    void refund(String id, String booking, String no, BigDecimal amount, String status, String reason, LocalDateTime now);
}

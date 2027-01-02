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

    record Task(String refundId, String bookingId, String paymentNo, BigDecimal amount,
                int attempts, LocalDateTime nextAt, String lastError) {}

    @Insert("INSERT INTO refund_task(refund_id,next_at) VALUES(#{id},#{now})")
    void enqueue(String id, LocalDateTime now);

    String TASKS = """
        SELECT t.refund_id,r.booking_id,r.payment_no,r.amount,t.attempts,t.next_at,t.last_error
        FROM refund_task t JOIN refund_order r ON r.id=t.refund_id WHERE r.status='REFUNDING'
        """;

    @Select(TASKS + " AND t.next_at<=#{now} AND t.attempts<10 ORDER BY t.next_at LIMIT 20")
    java.util.List<Task> due(LocalDateTime now);

    @Select("""
        SELECT COUNT(*) FROM refund_order r LEFT JOIN refund_task t ON t.refund_id=r.id
        WHERE r.status='REFUNDING' AND (t.refund_id IS NULL OR t.attempts>=10 OR r.created_at<=#{cutoff})
        """)
    int stalled(LocalDateTime cutoff);

    @Select("""
        SELECT COUNT(*) FROM booking b LEFT JOIN payment_order p ON b.id=p.booking_id
        LEFT JOIN refund_order r ON r.booking_id=b.id
        WHERE p.payment_no IS NULL OR p.amount<>b.deposit_amount
          OR (b.status IN ('ACTIVE','FULFILLED','FULFILLED_LATE','CANCELLED','TIMED_OUT','PAY_CONFLICT')
              AND (p.status<>'SUCCESS' OR p.paid_at IS NULL))
          OR (b.status IN ('CANCELLED','FULFILLED','PAY_CONFLICT') AND r.id IS NULL)
          OR (r.status='SUCCESS' AND COALESCE(b.deposit_revenue,0)<>0)
        """)
    int discrepancies();

    @Select(TASKS + " ORDER BY t.attempts DESC,t.next_at LIMIT 100")
    java.util.List<Task> pending();

    @Update("""
        UPDATE refund_task SET attempts=attempts+1,next_at=#{until},last_error='IN_FLIGHT'
        WHERE refund_id=#{id} AND next_at<=#{now} AND attempts=#{attempt}
          AND EXISTS (SELECT 1 FROM refund_order WHERE id=#{id} AND status='REFUNDING')
        """)
    int claim(String id, int attempt, LocalDateTime now, LocalDateTime until);

    @Update("UPDATE refund_task SET next_at=#{next},last_error=#{error} WHERE refund_id=#{id} AND attempts=#{attempt}")
    void defer(String id, int attempt, LocalDateTime next, String error);

    @Update("UPDATE refund_order SET status='SUCCESS' WHERE id=#{id} AND status='REFUNDING'")
    int confirmRefund(String id);

    @Delete("DELETE FROM refund_task WHERE refund_id=#{id}")
    void finish(String id);

    @Update("""
        UPDATE refund_task SET attempts=0,next_at=#{now},last_error=NULL
        WHERE refund_id=#{id} AND attempts>=10 AND next_at<=#{now}
          AND EXISTS (SELECT 1 FROM refund_order WHERE id=#{id} AND status='REFUNDING')
        """)
    int retry(String id, LocalDateTime now);

    @Insert("INSERT INTO refund_order VALUES(#{id},#{booking},#{no},#{amount},#{status},#{reason},#{now})")
    void refund(String id, String booking, String no, BigDecimal amount, String status, String reason, LocalDateTime now);
}

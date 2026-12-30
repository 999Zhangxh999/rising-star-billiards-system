package com.billiard.manage.consumption;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
interface OrderMapper {
    @Insert("""
        INSERT INTO consumption_order(id,business_day_id,table_id,booking_id,type,channel,package_id,package_name,
          planned_minutes,face_amount,actual_amount,started_at,planned_end_at,ended_at,opened_by,source_group_id)
        VALUES(#{id},#{businessDayId},#{tableId},#{bookingId},#{type},#{channel},#{packageId},#{packageName},
          #{plannedMinutes},#{faceAmount},NULL,#{startedAt},#{plannedEndAt},NULL,#{openedBy},#{sourceGroupId})
        """)
    void insert(Consumption order);

    @Update("UPDATE consumption_order SET table_id=#{target} WHERE id=#{id} AND ended_at IS NULL")
    int transfer(String id, String target);

    @Insert("""
        INSERT INTO table_transfer(order_id,from_table_id,to_table_id,moved_at,actor)
        VALUES(#{id},#{from},#{to},#{now},#{actor})
        """)
    void logTransfer(String id, String from, String to, LocalDateTime now, String actor);

    @Select("""
        SELECT t.order_id,t.from_table_id,t.to_table_id,t.moved_at,t.actor
        FROM table_transfer t JOIN consumption_order o ON o.id=t.order_id
        WHERE o.business_day_id=#{day} ORDER BY t.id
        """)
    List<OrderService.Transfer> transfers(String day);

    @Update("UPDATE consumption_order SET continue_as_regular=#{enabled} WHERE id=#{id} AND ended_at IS NULL")
    void continuation(String id, boolean enabled);

    @Select("SELECT * FROM consumption_order WHERE id=#{id}")
    Consumption get(String id);

    @Select("SELECT * FROM consumption_order WHERE business_day_id=#{day} ORDER BY started_at DESC,id")
    List<Consumption> list(String day);

    @Select("SELECT * FROM consumption_order WHERE ended_at IS NULL AND planned_end_at<=#{now}")
    List<Consumption> due(LocalDateTime now);

    @Update("""
        UPDATE consumption_order SET ended_at=#{time},actual_amount=COALESCE(#{amount},actual_amount)
        WHERE id=#{id} AND ended_at IS NULL
        """)
    int close(String id, LocalDateTime time, BigDecimal amount);

    @Update("UPDATE consumption_order SET actual_amount=#{amount} WHERE id=#{id}")
    void actual(String id, BigDecimal amount);

    @Update("UPDATE consumption_order SET face_amount=#{amount} WHERE id=#{id}")
    void face(String id, BigDecimal amount);
}

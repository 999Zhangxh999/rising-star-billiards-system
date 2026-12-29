package com.billiard.manage.consumption;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
interface OrderMapper {
    @Select("SELECT * FROM group_package ORDER BY id")
    List<OrderService.Offer> packages();

    @Insert("""
        INSERT INTO consumption_order(id,business_day_id,table_id,booking_id,type,channel,package_id,package_name,
          planned_minutes,face_amount,actual_amount,started_at,planned_end_at,ended_at,opened_by)
        VALUES(#{id},#{businessDayId},#{tableId},#{bookingId},#{type},#{channel},#{packageId},#{packageName},
          #{plannedMinutes},#{faceAmount},NULL,#{startedAt},#{plannedEndAt},NULL,#{openedBy})
        """)
    void insert(Consumption order);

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

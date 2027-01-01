package com.billiard.manage.common;

import java.time.LocalDateTime;
import java.math.BigDecimal;
import org.apache.ibatis.annotations.*;

@Mapper
interface StoreMapper {
    record Receipt(String digest, String responseJson) {}

    @Select("SELECT deposit_amount FROM store_config WHERE id=1 FOR UPDATE")
    BigDecimal lock();

    @Select("SELECT daily_no FROM booking WHERE business_day_id=#{day} ORDER BY daily_no DESC LIMIT 1 FOR UPDATE")
    Integer lastBookingNo(String day);

    @Select("SELECT daily_no FROM consumption_order WHERE business_day_id=#{day} ORDER BY daily_no DESC LIMIT 1 FOR UPDATE")
    Integer lastOrderNo(String day);

    @Select("SELECT deposit_amount FROM store_config WHERE id=1")
    BigDecimal deposit();

    @Select("SELECT refund_mode FROM store_config WHERE id=1")
    String refundMode();

    @Update("UPDATE store_config SET deposit_amount=#{amount} WHERE id=1")
    void depositUpdate(BigDecimal amount);

    @Select("SELECT digest,response_json FROM command_receipt WHERE actor=#{actor} AND request_id=#{id}")
    Receipt receipt(String actor, String id);

    @Insert("INSERT INTO command_receipt VALUES(#{actor},#{id},#{digest},#{json},#{expires})")
    void save(String actor, String id, String digest, String json, LocalDateTime expires);

    @Delete("DELETE FROM command_receipt WHERE expires_at<=#{now}")
    void purge(LocalDateTime now);

    @Insert("""
        INSERT INTO audit_log VALUES(#{id},#{actor},#{action},#{target},#{before},#{after},#{reason},#{now})
        """)
    void audit(String id, String actor, String action, String target, String before,
               String after, String reason, LocalDateTime now);
}

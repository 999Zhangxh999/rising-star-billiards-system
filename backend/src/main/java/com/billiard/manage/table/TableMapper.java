package com.billiard.manage.table;

import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
interface TableMapper {
    String READ = """
        SELECT t.*,p.hourly_rate,o.kind,o.ref_id,CASE WHEN b.status='WAIT_PAY' THEN TRUE ELSE FALSE END AS pending_payment FROM billiard_table t
        LEFT JOIN table_type_price p ON p.table_type=t.type
        LEFT JOIN table_occupancy o ON t.id=o.table_id
        LEFT JOIN booking b ON o.kind='BOOKING' AND b.id=o.ref_id
        """;

    @Select(READ + " ORDER BY t.code")
    List<TableService.Row> all();

    @Select(READ + " WHERE t.id=#{id}")
    TableService.Row find(String id);

    @Select(READ + " WHERE t.id=#{key} OR t.code=#{key}")
    TableService.Row findByKey(String key);

    @Update("UPDATE billiard_table SET maintenance=#{paused} WHERE id=#{id}")
    void maintenance(String id, boolean paused);

    @Delete("DELETE FROM table_type_price WHERE table_type=#{type}")
    void removePrice(String type);

    @Insert("INSERT INTO table_type_price(table_type,hourly_rate) VALUES(#{type},#{price})")
    void addPrice(String type, java.math.BigDecimal price);

    @Insert("INSERT INTO table_occupancy VALUES(#{table},#{kind},#{ref})")
    void take(String table, String kind, String ref);

    @Delete("DELETE FROM table_occupancy WHERE table_id=#{table} AND ref_id=#{ref}")
    int release(String table, String ref);

    @Update("UPDATE billiard_table SET reservation_paused=#{paused} WHERE id=#{id}")
    int pause(String id, boolean paused);

    @Insert("""
        INSERT INTO billiard_table(id,code,type,map_x,map_y,enabled,reservation_paused)
        VALUES(#{id},#{code},#{type},#{mapX},#{mapY},#{enabled},#{reservationPaused})
        """)
    void insert(TableService.Row row);

    @Update("""
        UPDATE billiard_table SET code=#{code},type=#{type},map_x=#{mapX},map_y=#{mapY},
            enabled=#{enabled},reservation_paused=#{reservationPaused} WHERE id=#{id}
        """)
    void edit(TableService.Row row);
}

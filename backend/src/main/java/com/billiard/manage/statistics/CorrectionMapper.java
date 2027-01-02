package com.billiard.manage.statistics;

import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
interface CorrectionMapper {
    record Entry(String id, String businessDayId, String targetId, String type, String field,
                 String oldAmount, String newAmount, String reason, String actor, LocalDateTime occurredAt, int dailyNo) {}

    // Only financial changes are public here. Never expose unrelated audit events such as phone lookups.
    String READ = """
        SELECT a.id, COALESCE(o.business_day_id,b.business_day_id) AS business_day_id,
               a.target_id, COALESCE(o.type,'DEPOSIT') AS type,
               CASE a.action_type WHEN 'CORRECT_DEPOSIT' THEN 'depositRevenue'
                    WHEN 'CORRECT_FACE' THEN 'faceAmount' ELSE 'actualAmount' END AS field,
               a.before_value AS old_amount, a.after_value AS new_amount, a.reason, a.actor, a.occurred_at, COALESCE(o.daily_no,b.daily_no) AS daily_no
        FROM audit_log a
        LEFT JOIN consumption_order o ON o.id=a.target_id
            AND a.action_type IN ('CORRECT_FACE','CORRECT_ACTUAL','GROUP_ACTUAL')
        LEFT JOIN booking b ON b.id=a.target_id AND a.action_type='CORRECT_DEPOSIT'
        WHERE (o.business_day_id=#{day} OR b.business_day_id=#{day})
        """;

    @Select(READ + " AND a.id=#{id}")
    Entry find(String day, String id);

    @Select(READ + """
         AND (#{targetId} IS NULL OR a.target_id=#{targetId})
         ORDER BY a.occurred_at DESC,a.id DESC LIMIT #{size} OFFSET #{offset}
        """)
    List<Entry> list(String day, String targetId, int size, long offset);

    @Select("SELECT COUNT(*) FROM (" + READ + " AND (#{targetId} IS NULL OR a.target_id=#{targetId})) changes_for_day")
    int count(String day, String targetId);
}

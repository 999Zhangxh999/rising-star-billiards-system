package com.billiard.manage.businessday;

import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
interface DayMapper {
    @Select("SELECT * FROM business_day WHERE closed_at IS NULL")
    BusinessDay current();

    @Select("SELECT * FROM business_day WHERE id=#{id}")
    BusinessDay find(String id);

    @Select("SELECT * FROM business_day ORDER BY opened_at DESC")
    List<BusinessDay> history();

    @Insert("INSERT INTO business_day(id,business_date,opened_by,opened_at) VALUES(#{id},#{businessDate},#{openedBy},#{openedAt})")
    void open(BusinessDay day);

    @Update("UPDATE business_day SET closed_at=#{time} WHERE id=#{id} AND closed_at IS NULL")
    int close(String id, LocalDateTime time);

    @Select("SELECT COUNT(*) FROM attendance_record WHERE staff_id=#{actor} AND clock_out_at IS NULL")
    int onDuty(String actor);

    @Insert("INSERT INTO attendance_record VALUES(#{day},#{actor},#{time},NULL)")
    void clockIn(String day, String actor, LocalDateTime time);

    @Update("UPDATE attendance_record SET clock_out_at=#{time} WHERE business_day_id=#{day} AND clock_out_at IS NULL")
    void clockOut(String day, LocalDateTime time);

    @Select("SELECT * FROM attendance_record ORDER BY clock_in_at DESC")
    List<DayService.Attendance> attendance();
}

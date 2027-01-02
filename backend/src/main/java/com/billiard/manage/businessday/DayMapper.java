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

    @Select("SELECT COUNT(*) FROM business_day")
    int countDays();

    @Select("SELECT * FROM business_day ORDER BY opened_at DESC,id DESC LIMIT #{size} OFFSET #{offset}")
    List<BusinessDay> page(int size, long offset);

    @Select("SELECT id FROM business_day ORDER BY opened_at DESC,id DESC LIMIT 1")
    String latestId();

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

    @Select("SELECT COUNT(*) FROM attendance_record WHERE staff_id=#{actor}")
    int countAttendance(String actor);

    @Select("""
        SELECT * FROM attendance_record WHERE staff_id=#{actor}
        ORDER BY clock_in_at DESC,business_day_id DESC LIMIT #{size} OFFSET #{offset}
        """)
    List<DayService.Attendance> myAttendance(String actor, int size, long offset);

    @Select("SELECT * FROM attendance_record WHERE business_day_id=#{day} ORDER BY clock_in_at DESC")
    List<DayService.Attendance> attendance(String day);
}

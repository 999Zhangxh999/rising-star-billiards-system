package com.billiard.manage.businessday;

import java.time.LocalDateTime;
import java.util.List;
import com.billiard.manage.common.Store;
import com.billiard.manage.common.Page;
import com.billiard.manage.table.TableService;
import org.springframework.stereotype.Service;
import static com.billiard.manage.common.BusinessError.*;

@Service
public class DayService {
    public record Attendance(String businessDayId, String staffId, LocalDateTime clockInAt, LocalDateTime clockOutAt) {}
    public record Confirm(boolean allTablesCleared, boolean noTablesInUse, boolean lightsOff) {}
    @org.springframework.beans.factory.annotation.Value("${app.online-booking:true}")
    private boolean onlineBooking;

    public boolean accepting(BusinessDay day, LocalDateTime now) {
        return onlineBooking && day != null && day.accepts(now);
    }

    private final DayMapper mapper;
    private final Store store;
    private final TableService tables;

    public DayService(DayMapper mapper, Store store, TableService tables) {
        this.mapper = mapper;
        this.store = store;
        this.tables = tables;
    }

    public BusinessDay current() {
        return mapper.current();
    }

    public BusinessDay byId(String id) {
        return mapper.find(id);
    }

    public void requireClosed(String id) {
        var day = found(mapper.find(id), "BUSINESS_DAY_NOT_FOUND", "营业日不存在");
        check(day.closedAt() != null, "BUSINESS_DAY_NOT_CLOSED", "仅可登记已日结的错账");
    }

    public List<BusinessDay> history() {
        return mapper.history();
    }

    public boolean onDuty(String actor) {
        return mapper.onDuty(actor) > 0;
    }

    public Page<BusinessDay> history(int page, int size) {
        return new Page<>(mapper.page(size, Page.offset(page, size)), mapper.countDays(), page, size);
    }

    public String latestId() {
        return mapper.latestId();
    }

    public Page<Attendance> myAttendance(String actor, int page, int size) {
        return new Page<>(mapper.myAttendance(actor, size, Page.offset(page, size)), mapper.countAttendance(actor), page, size);
    }

    public List<Attendance> attendance(String day) {
        return day == null ? List.of() : mapper.attendance(day);
    }

    public BusinessDay requireDuty(String actor) {
        check(onDuty(actor), "BUSINESS_DAY_CLOSED", "请先上班打卡，已收班账目不可修改");
        return current();
    }

    public BusinessDay clockIn(String actor) {
        check(!onDuty(actor), "ALREADY_CLOCKED_IN", "已打卡");
        var now = store.now();
        var day = current();
        if (day == null) {
            day = new BusinessDay(Store.id(), now.toLocalDate(), actor, now, null);
            mapper.open(day);
        }
        mapper.clockIn(day.id(), actor, now);
        return day;
    }

    public BusinessDay close(String actor, Confirm confirm) {
        var day = requireDuty(actor);
        validate(confirm.allTablesCleared() && confirm.noTablesInUse() && confirm.lightsOff(),
                "CONFIRMATION_REQUIRED", "请确认已清台、无使用中球台、台灯全关");
        var now = store.now();
        check(!now.isBefore(day.businessDate().plusDays(1).atStartOfDay()),
                "BUSINESS_DAY_NOT_ENDED", "当天24:00前不能收班");
        tables.requireEmpty();
        check(mapper.close(day.id(), now) == 1, "BUSINESS_DAY_CLOSED", "已收班");
        mapper.clockOut(day.id(), now);
        store.audit(actor, "CLOSE_DAY", day.id(), null, "CLOSED", "已清台、无使用中球台、台灯全关");
        return new BusinessDay(day.id(), day.businessDate(), day.openedBy(), day.openedAt(), now);
    }
}

package com.billiard.manage.businessday;

import java.time.LocalDateTime;
import java.util.List;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;
import com.billiard.manage.notification.StaffSocket;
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

    private final StaffSocket counter;

    public record Availability(boolean counterOnline, boolean bookingWindowOpen, boolean accepting, String bookingHint) {}

    public Availability availability(BusinessDay day, LocalDateTime now) {
        boolean online = counter.online();
        boolean hours = BusinessDay.bookingHours(now);
        boolean open = onlineBooking && online && day != null && day.accepts(now);
        String hint = open ? "" : !online ? "商家已打烊，营业时间为 10:00–24:00。"
                : !hours ? "00:00–10:00 暂不接受线上预约。商家可能已打烊，建议致电商家确认是否仍在营业。"
                : "商家暂未开放线上预约，请稍后再试。";
        return new Availability(online, hours, open, hint);
    }

    public boolean accepting(BusinessDay day, LocalDateTime now) {
        return availability(day, now).accepting();
    }

    private final DayMapper mapper;
    private final Store store;
    private final TableService tables;

    public DayService(DayMapper mapper, Store store, TableService tables, StaffSocket counter) {
        this.counter = counter;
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

    // Called only under the single-store write lock. Preserve every live order and its original ledger.
    @Transactional(propagation = Propagation.MANDATORY)
    public BusinessDay rollover() {
        var now = store.now();
        var day = current();
        if (day == null || !BusinessDay.bookingHours(now) || !day.businessDate().isBefore(now.toLocalDate())) return day;
        var cutoff = now.toLocalDate().atTime(10, 0);
        var active = mapper.attendance(day.id()).stream().filter(a -> a.clockOutAt() == null).toList();
        check(mapper.close(day.id(), cutoff) == 1, "BUSINESS_DAY_CLOSED", "营业日已更新");
        mapper.clockOut(day.id(), cutoff);
        var next = new BusinessDay(Store.id(), cutoff.toLocalDate(), day.openedBy(), cutoff, null);
        mapper.open(next);
        for (var shift : active) mapper.clockIn(next.id(), shift.staffId(), cutoff);
        store.audit("system", "ROLLOVER_DAY", day.id(), day.businessDate(), next.id(), "10:00 自动切换营业日，未关台消费保留原单");
        return next;
    }

    public BusinessDay requireDuty(String actor) {
        check(onDuty(actor), "BUSINESS_DAY_CLOSED", "请先上班打卡，已收班账目不可修改");
        return current();
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public BusinessDay requireDutyForWrite(String actor) {
        check(onDuty(actor), "BUSINESS_DAY_CLOSED", "请先上班打卡，已收班账目不可修改");
        return rollover();
    }

    public BusinessDay clockIn(String actor) {
        check(!onDuty(actor), "ALREADY_CLOCKED_IN", "已打卡");
        var now = store.now();
        var day = rollover();
        if (day == null) {
            day = new BusinessDay(Store.id(), now.toLocalDate(), actor, now, null);
            mapper.open(day);
        }
        mapper.clockIn(day.id(), actor, now);
        return day;
    }

    public BusinessDay close(String actor, Confirm confirm) {
        var day = requireDutyForWrite(actor);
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

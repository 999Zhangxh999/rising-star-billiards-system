package com.billiard.manage.consumption;

import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import com.billiard.manage.table.TableService;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.stereotype.Service;
import static com.billiard.manage.common.BusinessError.*;

@Service
public class OrderService {
    public record Transfer(String orderId, String fromTableId, String toTableId, LocalDateTime movedAt, String actor, BigDecimal fromRate) {}
    public record Move(String fromTableId, String toTableId) {}
    public record Open(String tableId, String type, String packageId, String faceAmount, Boolean oldSystemOpened) {}
    public record Change(String field, String amount, String reason, String expectedAmount) {}
    private final OrderMapper mapper;
    private final PackageService packages;
    private final TableService tables;
    private final Store store;
    private final DayService days;

    public OrderService(OrderMapper mapper, TableService tables, Store store, DayService days, PackageService packages) {
        this.packages = packages;
        this.mapper = mapper;
        this.tables = tables;
        this.store = store;
        this.days = days;
    }

    public record Live(List<Consumption> orders, List<Transfer> transfers) {}

    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public Live live() {
        return new Live(mapper.liveOrders(), mapper.liveTransfers());
    }

    public List<Transfer> transfers(String day) {
        return mapper.transfers(day);
    }

    public Page<Consumption> page(String day, int page, int size) {
        return new Page<>(mapper.page(day, size, Page.offset(page, size)), mapper.count(day), page, size);
    }

    public List<Consumption> list(String day) {
        return mapper.list(day);
    }

    public Consumption get(String id) {
        return found(mapper.get(id), "CONSUMPTION_NOT_FOUND", "消费单不存在");
    }

    public Consumption open(String actor, Open input, String booking) {
        var day = days.requireDutyForWrite(actor);
        var now = store.now();
        String id = Store.id();
        Consumption order;
        if ("GROUP".equals(input.type)) {
            var offer = packages.available(input.packageId);
            var table = tables.get(input.tableId);
            requireApplicable(offer.applicableType(), table.type());
            var face = input.faceAmount == null ? offer.faceAmount() : Money.parse(input.faceAmount);
            order = new Consumption(id, day.id(), input.tableId, booking, input.type, offer.channel(),
                    offer.id(), offer.name(), offer.minutes(), face, null,
                    now, now.plusMinutes(offer.minutes()), null, actor, false, null, offer.applicableType(), table.hourlyRate(), null, null, store.nextOrderNo(day.id()));
        } else {
            validate("REGULAR".equals(input.type) && input.packageId == null && input.faceAmount == null
                    && input.oldSystemOpened == null, "TYPE_INVALID", "常规开台只需选择球台");
            order = regular(id, day.id(), input.tableId, booking, now, actor, null);
        }
        return start(order);
    }

    private Consumption regular(String id, String day, String table, String booking, LocalDateTime time,
                                String actor, String sourceGroupId) {
        return new Consumption(id, day, table, booking, "REGULAR", "REGULAR", null, null,
                null, null, null, time, null, null, actor, false, sourceGroupId, null, tables.get(table).hourlyRate(), null, null, store.nextOrderNo(day));
    }

    private Consumption start(Consumption order) {
        tables.take(order.tableId(), "SESSION_" + order.type(), order.id());
        mapper.insert(order);
        store.audit(order.openedBy(), "OPEN_SESSION", order.id(), null, order.tableId(), order.type());
        return order;
    }

    private void requireLive(Consumption order, LocalDateTime now) {
        check(order.endedAt() == null, "ORDER_CLOSED", "消费单已关闭");
        check(!order.group() || now.isBefore(order.plannedEndAt()), "GROUP_EXPIRED", "团购已到期，请刷新台态");
    }

    public Consumption transfer(String actor, String id, Move move) {
        var order = get(id);
        days.requireDutyForWrite(actor);
        validate(move.fromTableId != null && move.toTableId != null && !move.toTableId.isBlank()
                && !move.fromTableId.equals(move.toTableId), "TRANSFER_INVALID", "请选择不同的目标球台");
        check(order.tableId().equals(move.fromTableId), "VERSION_CONFLICT", "原球台已变化，请刷新");
        var target = tables.get(move.toTableId);
        validate(!"MJ".equals(tables.get(order.tableId()).code()) && !"MJ".equals(target.code()),
                "TRANSFER_INVALID", "只能在球台之间换台");
        requireApplicable(order.applicableType(), target.type());
        check(target.free(), "TABLE_NOT_AVAILABLE", "目标球台已停用或被占用");
        var now = store.now();
        requireLive(order, now);
        tables.release(order.tableId(), id);
        tables.take(target.id(), "SESSION_" + order.type(), id);
        check(mapper.transfer(id, target.id(), target.hourlyRate()) == 1, "ORDER_CLOSED", "消费单已关闭");
        mapper.logTransfer(id, order.tableId(), target.id(), now, actor, order.hourlyRate());
        store.audit(actor, "TRANSFER_TABLE", id, order.tableId(), target.id(), null);
        return get(id);
    }

    private void requireApplicable(String type, String targetType) {
        validate(type == null || type.isEmpty() || type.equals(targetType), "PACKAGE_TYPE_INVALID", "此套餐不适用于目标场地");
    }

    public Consumption voidSession(String actor, String id, String tableId, String reason) {
        var order = get(id);
        days.requireDutyForWrite(actor);
        var now = store.now();
        requireLive(order, now);
        check(order.tableId().equals(tableId), "VERSION_CONFLICT", "场地已变化，请刷新");
        validate(reason != null && !reason.isBlank() && reason.length() <= 200, "REASON_REQUIRED", "请填写撤销原因，最多 200 字");
        check(mapper.voidSession(id, now, actor, reason.strip()) == 1, "ORDER_SETTLED", "已登记实收或已结束，不能撤销");
        tables.release(tableId, id);
        store.audit(actor, "VOID_SESSION", id, tableId, "VOIDED", reason.strip());
        return get(id);
    }

    public Consumption continuation(String actor, String id, Boolean enabled) {
        var order = get(id);
        days.requireDutyForWrite(actor);
        validate(enabled != null && order.group(), "CONTINUATION_INVALID", "请选择团购单并指定是否转常规");
        requireLive(order, store.now());
        if (enabled != order.continueAsRegular()) {
            mapper.continuation(id, enabled);
            store.audit(actor, "SET_CONTINUATION", id, order.continueAsRegular(), enabled, null);
        }
        return get(id);
    }

    public Consumption close(String actor, String id, String actualAmount) {
        var order = get(id);
        days.requireDutyForWrite(actor);
        validate(!order.group() || actualAmount == null, "FIELD_FORBIDDEN", "团购实收由老板录入");
        var amount = order.group() ? null : Money.parse(actualAmount);
        var now = store.now();
        requireLive(order, now);
        if (order.continueAsRegular()) {
            mapper.continuation(id, false);
            store.audit(actor, "SET_CONTINUATION", id, true, false, "提前关台");
        }
        finish(order, now, amount, actor);
        return get(id);
    }

    public void expire() {
        for (var order : mapper.due(store.now())) {
            finish(order, order.plannedEndAt(), null, "system");
            if (order.continueAsRegular()) {
                var current = days.rollover();
                var dayId = current != null && !order.plannedEndAt().isBefore(current.openedAt())
                        ? current.id() : order.businessDayId();
                var next = start(regular(Store.id(), dayId, order.tableId(), null,
                        order.plannedEndAt(), "system", order.id()));
                store.audit("system", "CONTINUE_REGULAR", order.id(), null, next.id(), null);
            }
        }
    }

    private void finish(Consumption order, LocalDateTime time, BigDecimal amount, String actor) {
        check(mapper.close(order.id(), time, amount) == 1, "ORDER_CLOSED", "消费单已关闭");
        tables.release(order.tableId(), order.id());
        store.audit(actor, "CLOSE_SESSION", order.id(), null, amount, null);
    }

    public Consumption correct(String actor, String id, Change change) {
        var order = get(id);
        sameDay(actor, order);
        validate(change.reason != null && !change.reason.isBlank() && change.reason.length() <= 200,
                "REASON_REQUIRED", "请填写更正原因，最多 200 字");
        check(order.voidReason() == null, "ORDER_VOIDED", "已撤销的订单不可修改");
        if (change.expectedAmount != null) {
            var original = order.group() ? order.faceAmount() : order.actualAmount();
            check(original != null && Money.parse(change.expectedAmount).compareTo(original) == 0,
                    "VERSION_CONFLICT", "金额已变化，请刷新后核对");
        }
        var amount = Money.parse(change.amount);
        if (order.group()) {
            validate("faceAmount".equals(change.field), "FIELD_FORBIDDEN", "只能更正团购表面金额");
            mapper.face(id, amount);
        } else {
            validate("actualAmount".equals(change.field) && order.endedAt() != null,
                    "FIELD_FORBIDDEN", "只可更正已关台常规单实收");
            mapper.actual(id, amount);
        }
        store.audit(actor, change.field, id, order.group() ? order.faceAmount() : order.actualAmount(), amount, change.reason);
        return get(id);
    }

    public String correctClosed(String actor, AmountCorrection input) {
        var order = get(input.targetId());
        check(order.voidReason() == null, "ORDER_VOIDED", "已撤销的订单不可修改");
        days.requireClosed(order.businessDayId());
        check(order.endedAt() != null, "ORDER_NOT_CLOSED", "仅可更正已关台消费单");
        boolean face = "faceAmount".equals(input.field());
        validate(face ? order.group() : "actualAmount".equals(input.field()),
                "FIELD_FORBIDDEN", "常规单只允许更正实收，团购单可更正表面金额或已确认实收");
        var before = face ? order.faceAmount() : order.actualAmount();
        var next = input.checkedAmount(order.businessDayId(), before);
        if (face) mapper.face(order.id(), next);
        else mapper.actual(order.id(), next);
        return store.audit(actor, face ? "CORRECT_FACE" : "CORRECT_ACTUAL",
                order.id(), before, next, input.reason().strip());
    }

    public Consumption groupActual(String actor, String id, String input, String reason) {
        var order = get(id);
        check(order.voidReason() == null, "ORDER_VOIDED", "已撤销的订单不可修改");
        validate(order.group(), "FIELD_FORBIDDEN", "仅限团购实收");
        validate(reason == null || reason.length() <= 200, "REASON_INVALID", "备注最多 200 字");
        var amount = Money.parse(input);
        mapper.actual(id, amount);
        store.audit(actor, "GROUP_ACTUAL", id, order.actualAmount(), amount, reason);
        return get(id);
    }

    private void sameDay(String actor, Consumption order) {
        check(days.requireDutyForWrite(actor).id().equals(order.businessDayId()), "BUSINESS_DAY_CLOSED", "原营业日已结束");
    }
}

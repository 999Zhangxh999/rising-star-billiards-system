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
    public record Offer(String id, String name, String channel, int minutes, BigDecimal faceAmount) {}
    public record Open(String tableId, String type, String packageId, String faceAmount, Boolean oldSystemOpened) {}
    public record Change(String field, String amount, String reason) {}
    private final OrderMapper mapper;
    private final TableService tables;
    private final Store store;
    private final DayService days;

    public OrderService(OrderMapper mapper, TableService tables, Store store, DayService days) {
        this.mapper = mapper;
        this.tables = tables;
        this.store = store;
        this.days = days;
    }

    public List<Offer> packages() {
        return mapper.packages();
    }

    public List<Consumption> list(String day) {
        return mapper.list(day);
    }

    public Consumption get(String id) {
        return found(mapper.get(id), "CONSUMPTION_NOT_FOUND", "消费单不存在");
    }

    public Consumption open(String actor, Open input, String booking) {
        var day = days.requireDuty(actor);
        var now = store.now();
        String id = Store.id();
        Consumption order;
        if ("GROUP".equals(input.type)) {
            validate(Boolean.TRUE.equals(input.oldSystemOpened), "GROUP_CONFIRMATION_REQUIRED", "请确认团购已在原系统开台");
            var offer = packages().stream().filter(p -> p.id.equals(input.packageId)).findFirst()
                    .orElseThrow(() -> new BusinessError(422, "PACKAGE_INVALID", "请选择预置套餐"));
            order = new Consumption(id, day.id(), input.tableId, booking, input.type, offer.channel,
                    offer.id, offer.name, offer.minutes, Money.parse(input.faceAmount), null,
                    now, now.plusMinutes(offer.minutes), null, actor);
        } else {
            validate("REGULAR".equals(input.type) && input.packageId == null && input.faceAmount == null
                    && input.oldSystemOpened == null, "TYPE_INVALID", "常规开台只需选择球台");
            order = new Consumption(id, day.id(), input.tableId, booking, input.type, "REGULAR", null, null,
                    null, null, null, now, null, null, actor);
        }
        tables.take(input.tableId, "SESSION_" + input.type, id);
        mapper.insert(order);
        store.audit(actor, "OPEN_SESSION", id, null, input.tableId, input.type);
        return order;
    }

    public Consumption close(String actor, String id, String actualAmount) {
        var order = get(id);
        sameDay(actor, order);
        validate(!order.group() || actualAmount == null, "FIELD_FORBIDDEN", "团购实收由老板录入");
        var amount = order.group() ? null : Money.parse(actualAmount);
        var now = store.now();
        var end = order.group() && now.isAfter(order.plannedEndAt()) ? order.plannedEndAt() : now;
        finish(order, end, amount, actor);
        return get(id);
    }

    public void expire() {
        for (var order : mapper.due(store.now())) finish(order, order.plannedEndAt(), null, "system");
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
        validate(order.group(), "FIELD_FORBIDDEN", "仅限团购实收");
        validate(reason == null || reason.length() <= 200, "REASON_INVALID", "备注最多 200 字");
        var amount = Money.parse(input);
        mapper.actual(id, amount);
        store.audit(actor, "GROUP_ACTUAL", id, order.actualAmount(), amount, reason);
        return get(id);
    }

    private void sameDay(String actor, Consumption order) {
        check(days.requireDuty(actor).id().equals(order.businessDayId()), "BUSINESS_DAY_CLOSED", "原营业日已结束");
    }
}

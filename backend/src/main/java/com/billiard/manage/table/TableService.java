package com.billiard.manage.table;

import java.util.List;
import java.math.BigDecimal;
import com.billiard.manage.common.Money;
import com.billiard.manage.common.Store;
import static com.billiard.manage.common.BusinessError.*;
import org.springframework.stereotype.Service;

@Service
public class TableService {
    public record Row(String id, String code, String type, double mapX, double mapY, boolean enabled,
                      boolean reservationPaused, String kind, String refId, boolean pendingPayment, boolean maintenance, BigDecimal hourlyRate) {
        public boolean free() {
            return enabled && !maintenance && kind == null;
        }

        public String status() {
            if (!enabled || maintenance) return "DISABLED";
            if (kind == null) return "FREE";
            return switch (kind) {
                case "BOOKING" -> "RESERVED";
                case "SESSION_REGULAR" -> "IN_USE_REGULAR";
                case "SESSION_GROUP" -> "IN_USE_GROUP";
                default -> throw new IllegalStateException("Unknown occupancy");
            };
        }
    }
    public record Edit(String code, String type, Double mapX, Double mapY, Boolean enabled, Boolean reservationPaused) {}
    public record View(String id, String code, String type, double mapX, double mapY, boolean enabled,
                       boolean reservationPaused, String status, boolean canReserve, String refId, boolean pendingPayment, boolean maintenance, BigDecimal hourlyRate) {}
    private final TableMapper mapper;
    private final Store store;

    public TableService(TableMapper mapper, Store store) {
        this.mapper = mapper;
        this.store = store;
    }

    public Row get(String id) {
        return found(mapper.find(id), "TABLE_NOT_FOUND", "球台不存在");
    }

    /** 前台/顾客端传球台 id 或编号（code）都可以定位球台。 */
    public Row resolve(String idOrCode) {
        return found(mapper.findByKey(idOrCode == null ? "" : idOrCode.trim()), "TABLE_NOT_FOUND", "球台不存在");
    }

    public List<View> list(boolean windowOpen, boolean customer) {
        return mapper.all().stream().map(t -> view(t, windowOpen, customer)).toList();
    }

    public View view(Row t, boolean windowOpen, boolean customer) {
        return new View(t.id, t.code, t.type, t.mapX, t.mapY, t.enabled, t.reservationPaused,
                t.status(), windowOpen && t.free() && !t.reservationPaused, customer ? null : t.refId, t.pendingPayment, t.maintenance, t.hourlyRate);
    }

    public void requireEmpty() {
        var rows = mapper.all();
        check(rows.stream().noneMatch(t -> t.kind != null && t.kind.startsWith("SESSION")),
                "TABLE_IN_USE", "尚有使用中的球台");
        check(rows.stream().noneMatch(t -> "BOOKING".equals(t.kind)), "ACTIVE_RESERVATION_EXISTS", "尚有有效预约");
    }

    public Row maintenance(String actor, String id, boolean paused) {
        var old = get(id);
        check(!paused || old.enabled && old.kind == null, "TABLE_NOT_AVAILABLE", "请先确认场地已启用且空闲");
        mapper.maintenance(id, paused);
        store.audit(actor, "MAINTENANCE", id, old.maintenance, paused, null);
        return get(id);
    }

    public BigDecimal price(String actor, String id, String input) {
        var table = get(id);
        var rate = Money.parse(input);
        validate(rate.signum() > 0, "AMOUNT_INVALID", "每小时价格须大于零");
        mapper.removePrice(table.type);
        mapper.addPrice(table.type, rate);
        store.audit(actor, "HOURLY_RATE", id, table.hourlyRate, rate, table.type);
        return rate;
    }

    public Row pause(String actor, String id, boolean paused) {
        var old = get(id);
        mapper.pause(id, paused);
        store.audit(actor, "PAUSE", id, old.reservationPaused, paused, null);
        return get(id);
    }

    public Row save(String actor, String id, Edit input) {
        Row old = id == null ? new Row(Store.id(), "", "", -1, -1, true, false, null, null, false, false, null) : get(id);
        var row = new Row(old.id, input.code == null ? old.code : input.code.trim(),
                input.type == null ? old.type : input.type.trim(), input.mapX == null ? old.mapX : input.mapX,
                input.mapY == null ? old.mapY : input.mapY, input.enabled == null ? old.enabled : input.enabled,
                input.reservationPaused == null ? old.reservationPaused : input.reservationPaused, old.kind, old.refId, old.pendingPayment, old.maintenance, old.hourlyRate);
        validate(!row.code.isEmpty() && row.code.length() <= 16 && !row.type.isEmpty() && row.type.length() <= 32
                && row.mapX >= 0 && row.mapX <= 100 && row.mapY >= 0 && row.mapY <= 100,
                "TABLE_INVALID", "请检查球台编号、类型和百分比坐标");
        // MJ is a fixed map slot shared by the customer and owner views.
        if ("MJ".equals(old.code)) {
            validate(old.code.equals(row.code) && old.type.equals(row.type), "ROOM_IDENTITY_FIXED", "麻将室编号和类型不可修改");
        } else {
            validate(!"MJ".equalsIgnoreCase(row.code) && !"MAHJONG".equalsIgnoreCase(row.type)
                    && !List.of("麻将室", "麻将桌", "麻将").contains(row.type), "ROOM_ALREADY_EXISTS", "请管理已有的麻将室");
        }
        check(old.kind == null || old.type.equals(row.type) && old.code.equals(row.code),
                "TABLE_NOT_AVAILABLE", "占用期间不能修改编号或类型");
        check(row.enabled || row.kind == null, "TABLE_NOT_AVAILABLE", "占用中不能停用");
        if (id == null) mapper.insert(row);
        else mapper.edit(row);
        if (id == null || !old.code.equals(row.code) || !old.type.equals(row.type)
                || old.mapX != row.mapX || old.mapY != row.mapY) {
            store.audit(actor, "TABLE_EDIT", row.id, id == null ? null : old.code, row.code, null);
        }
        if (old.enabled != row.enabled) store.audit(actor, "TABLE_ENABLED", row.id, old.enabled, row.enabled, null);
        if (old.reservationPaused != row.reservationPaused) {
            store.audit(actor, "PAUSE", row.id, old.reservationPaused, row.reservationPaused, null);
        }
        return get(row.id);
    }

    public void take(String id, String kind, String ref) {
        check(get(id).free(), "TABLE_NOT_AVAILABLE", "球台不可用");
        mapper.take(id, kind, ref);
    }

    public void release(String table, String ref) {
        check(mapper.release(table, ref) == 1, "VERSION_CONFLICT", "原占用已变更");
    }
}

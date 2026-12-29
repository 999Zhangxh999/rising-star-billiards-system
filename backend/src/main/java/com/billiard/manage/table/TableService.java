package com.billiard.manage.table;

import java.util.List;
import com.billiard.manage.common.Store;
import static com.billiard.manage.common.BusinessError.*;
import org.springframework.stereotype.Service;

@Service
public class TableService {
    public record Row(String id, String code, String type, double mapX, double mapY, boolean enabled,
                      boolean reservationPaused, String kind, String refId) {
        public boolean free() {
            return enabled && kind == null;
        }

        public String status() {
            if (!enabled) return "DISABLED";
            if (kind == null) return "FREE";
            return switch (kind) {
                case "BOOKING" -> "RESERVED";
                case "SESSION_REGULAR" -> "IN_USE_REGULAR";
                case "SESSION_GROUP" -> "IN_USE_GROUP";
                default -> throw new IllegalStateException("Unknown occupancy");
            };
        }
    }
    public record Edit(String code, String type, Double mapX, Double mapY, Boolean enabled) {}
    public record View(String id, String code, String type, double mapX, double mapY, boolean enabled,
                       boolean reservationPaused, String status, boolean canReserve, String refId) {}
    private final TableMapper mapper;
    private final Store store;

    public TableService(TableMapper mapper, Store store) {
        this.mapper = mapper;
        this.store = store;
    }

    public Row get(String id) {
        return found(mapper.find(id), "TABLE_NOT_FOUND", "球台不存在");
    }

    public List<View> list(boolean windowOpen, boolean customer) {
        return mapper.all().stream().map(t -> new View(t.id, t.code, t.type, t.mapX, t.mapY, t.enabled,
                t.reservationPaused, t.status(), windowOpen && t.free() && !t.reservationPaused,
                customer ? null : t.refId)).toList();
    }

    public void requireEmpty() {
        var rows = mapper.all();
        check(rows.stream().noneMatch(t -> t.kind != null && t.kind.startsWith("SESSION")),
                "TABLE_IN_USE", "尚有使用中的球台");
        check(rows.stream().noneMatch(t -> "BOOKING".equals(t.kind)), "ACTIVE_RESERVATION_EXISTS", "尚有有效预约");
    }

    public Row pause(String actor, String id, boolean paused) {
        var old = get(id);
        mapper.pause(id, paused);
        store.audit(actor, "PAUSE", id, old.reservationPaused, paused, null);
        return get(id);
    }

    public Row save(String actor, String id, Edit input) {
        Row old = id == null ? new Row(Store.id(), "", "", -1, -1, true, false, null, null) : get(id);
        var row = new Row(old.id, input.code == null ? old.code : input.code.trim(),
                input.type == null ? old.type : input.type.trim(), input.mapX == null ? old.mapX : input.mapX,
                input.mapY == null ? old.mapY : input.mapY, input.enabled == null ? old.enabled : input.enabled,
                old.reservationPaused, old.kind, old.refId);
        validate(!row.code.isEmpty() && row.code.length() <= 16 && !row.type.isEmpty() && row.type.length() <= 32
                && row.mapX >= 0 && row.mapX <= 100 && row.mapY >= 0 && row.mapY <= 100,
                "TABLE_INVALID", "请检查球台编号、类型和百分比坐标");
        check(row.enabled || row.kind == null, "TABLE_NOT_AVAILABLE", "占用中不能停用");
        if (id == null) mapper.insert(row);
        else mapper.edit(row);
        store.audit(actor, "TABLE_EDIT", row.id, old.code, row.code, null);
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

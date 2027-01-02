package com.billiard.manage.consumption;

import com.billiard.manage.businessday.DayService;
import com.billiard.manage.common.*;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.stereotype.Service;
import static com.billiard.manage.common.BusinessError.*;

@Service
public class PackageService {
    public record Offer(String id, String name, String channel, int minutes, BigDecimal faceAmount, boolean enabled, String applicableType) {}
    public record PackageEdit(String name, String channel, BigDecimal minutes, String faceAmount, Boolean enabled, String applicableType) {}

    private final PackageMapper mapper;
    private final DayService days;
    private final Store store;

    PackageService(PackageMapper mapper, DayService days, Store store) {
        this.mapper = mapper;
        this.days = days;
        this.store = store;
    }

    public List<Offer> list(boolean includeDisabled) {
        return mapper.list(includeDisabled);
    }

    public Offer available(String id) {
        var offer = mapper.find(id);
        validate(offer != null && offer.enabled, "PACKAGE_INVALID", "请选择已启用的套餐");
        return offer;
    }

    public record Deleted(String id) {}

    public Deleted delete(String actor, String id) {
        days.requireDuty(actor);
        var offer = found(mapper.find(id), "PACKAGE_NOT_FOUND", "套餐不存在或已删除");
        check(mapper.delete(id, store.now()) == 1, "VERSION_CONFLICT", "套餐已变更，请刷新列表");
        store.audit(actor, "PACKAGE_DELETE", id, offer.enabled ? "ENABLED" : "DISABLED", "DELETED", offer.name);
        return new Deleted(id);
    }

    public Offer save(String actor, String id, PackageEdit input) {
        days.requireDuty(actor);
        var old = id == null ? new Offer(Store.id(), "", "", 0, null, true, null)
                : found(mapper.find(id), "PACKAGE_NOT_FOUND", "套餐不存在");
        if (input.minutes != null) {
            validate(input.minutes.stripTrailingZeros().scale() <= 0 && input.minutes.signum() > 0
                    && input.minutes.compareTo(BigDecimal.valueOf(Integer.MAX_VALUE)) <= 0,
                    "PACKAGE_INVALID", "套餐时长必须为正整数分钟");
        }
        var offer = new Offer(old.id,
                input.name == null ? old.name : input.name.strip(),
                input.channel == null ? old.channel : input.channel.strip(),
                input.minutes == null ? old.minutes : input.minutes.intValueExact(),
                input.faceAmount == null ? old.faceAmount : Money.parse(input.faceAmount),
                input.enabled == null ? old.enabled : input.enabled,
                input.applicableType == null ? old.applicableType : input.applicableType.strip());
        // Existing legacy offers can be disabled or edited before the store assigns their type.
        if (id == null || input.applicableType != null) {
            validate(offer.applicableType != null && !offer.applicableType.isBlank(),
                    "PACKAGE_TYPE_REQUIRED", "请选择团购适用的台型或麻将室");
            validate(mapper.typeCount(offer.applicableType) > 0, "PACKAGE_INVALID", "请选择已有场地类型");
        }
        validate(!offer.name.isBlank() && offer.name.length() <= 64 && offer.minutes > 0
                && offer.faceAmount != null && List.of("MEITUAN", "DOUYIN", "OTHER").contains(offer.channel),
                "PACKAGE_INVALID", "检查名称、渠道、正整数分钟数及表面金额");
        if (id == null) mapper.insert(offer);
        else mapper.update(offer);
        audit(actor, offer.id, "TYPE", old.applicableType, offer.applicableType);
        audit(actor, offer.id, "NAME", old.name, offer.name);
        audit(actor, offer.id, "CHANNEL", old.channel, offer.channel);
        audit(actor, offer.id, "MINUTES", old.minutes, offer.minutes);
        audit(actor, offer.id, "FACE", old.faceAmount, offer.faceAmount);
        audit(actor, offer.id, "ENABLED", old.enabled, offer.enabled);
        return offer;
    }

    private void audit(String actor, String id, String field, Object before, Object after) {
        if (!java.util.Objects.equals(before, after)) {
            store.audit(actor, "PACKAGE_" + field, id, before, after, null);
        }
    }
}

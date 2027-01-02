package com.billiard.manage.customer;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 顾客端业务口径（与 84 屏原型、docs/decisions.md 一致）。
 *
 * 关键规则：
 *  - 待支付：5 分钟内有效，立即锁台；23:55 后下单的支付截止到当日 24:00。
 *  - 支付成功且预约成立：从支付成功起保留 30 分钟，且不超过当日 24:00（23:50 成立 -> 截止 24:00）。
 *  - 同一球台或同一顾客同时只能有一笔 WAIT_PAY 或 ACTIVE。
 *  - 支付晚到 / 球台被抢 / 台被暂停 / 门店收班 / 重复有效预约 -> PAY_CONFLICT，押金全额原路退回。
 *  - 到店验券或有效期内取消：押金原路退回，球台释放。
 *  - 超过保留时间未到：TIMED_OUT，球台释放，押金扣除；7 天内可提交押金申诉。
 */
final class PortalPolicy {
    private PortalPolicy() {}

    static final int HOLD_MINUTES = 30;
    static final int PAY_MINUTES = com.billiard.manage.booking.BookingService.PAY_MINUTES;
    static final int APPEAL_WINDOW_DAYS = 7;
    static final String STORE_NAME = "明日之星台球俱乐部";
    static final String STORE_CONTACT_NOTE = "到店后请前往入口右侧吧台。门店电话与地址待确认。";

    record TableType(String code, String label, String ballKind) {}

    /**
     * 台型口径：金腿 / 银腿 / 普台 都按中式八球；不出现“赛台”。
     * 数据库 billiard_table.type 存的是中文（V2 demo 原为 金腿/银腿/赛台/星牌斯诺克/脸谱斯诺克，
     * 已由 db/demo/V6__putai_demo.sql 统一为 普台），这里统一映射为规范编码 + 展示名 + 球种，
     * 兼容直接写编码或完整展示名，并保留“赛台”别名以兼容未执行 V6 的旧库。
     */
    static TableType tableType(String raw) {
        String v = raw == null ? "" : raw.trim();
        return switch (v) {
            case "MAHJONG", "麻将室" -> new TableType("MAHJONG", "麻将室", "MAHJONG");
            case "XINGPAI_SNOKER", "星牌斯诺克" -> new TableType("XINGPAI_SNOKER", "星牌斯诺克", "SNOOKER");
            case "LIANPU_SNOKER", "脸谱斯诺克" -> new TableType("LIANPU_SNOKER", "脸谱斯诺克", "SNOOKER");
            case "JINTUI", "金腿", "金腿中式八球" -> new TableType("JINTUI", "金腿中式八球", "CHINESE_EIGHT");
            case "YINTUI", "银腿", "银腿中式八球" -> new TableType("YINTUI", "银腿中式八球", "CHINESE_EIGHT");
            case "PUTAI", "普台", "赛台", "普台中式八球" -> new TableType("PUTAI", "普台中式八球", "CHINESE_EIGHT");
            default -> new TableType(v, v, "CHINESE_EIGHT");
        };
    }

    static List<String> bookingRules() {
        return List.of(
                "下单锁台 5 分钟，最晚至当日 24:00。支付成功且预约成立后，从支付成功起保留 30 分钟，最晚至当日 24:00。",
                "到店核销或在有效期内取消预约，押金原路退回。",
                "超时未到，球台释放，押金不予退还。");
    }

    static List<Map<String, Object>> notices() {
        return List.of(
                notice(1, "随到随订", "10:00–24:00 吧台在线且已开班时，可预约开放的空闲球台。每人同时只能有一笔有效预约。"),
                notice(2, "支付与保留", "下单锁台 5 分钟，最晚至当日 24:00。支付成功且预约成立，从支付成功起保留 30 分钟。"),
                notice(3, "到店或取消", "到店向吧台报手机号后四位。验券或在有效期内取消，押金原路退回。"),
                notice(4, "超时未到", "超过保留时间未到店，球台自动释放，押金不予退还。"));
    }

    private static Map<String, Object> notice(int seq, String title, String body) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("seq", seq);
        m.put("title", title);
        m.put("body", body);
        return m;
    }

    static final Map<String, String> APPEAL_REASONS = ordered(
            "OVERDUE_DISPUTE", "对超时扣款有异议",
            "REFUND_NOT_RECEIVED", "退款未到账");

    static final Map<String, String> TABLE_STATE_TEXT = ordered(
            "FREE", "可预约",
            "HELD", "已保留",
            "RESERVED", "已预约",
            "OCCUPIED", "已占用",
            "PAUSED", "暂停预约",
            "CLOSED", "暂不可约");

    static final Map<String, String> BOOKING_STATUS_TEXT = ordered(
            "WAIT_PAY", "支付中",
            "PAY_CLOSED", "支付已关闭",
            "PAY_CONFLICT", "未订到台",
            "ACTIVE", "待到店",
            "FULFILLED", "已验券",
            "FULFILLED_LATE", "已验券（迟到）",
            "CANCELLED", "已取消",
            "TIMED_OUT", "已超时");

    static final Map<String, String> CONFLICT_TEXT = ordered(
            "PAY_TIMEOUT", "支付超时，本次预约未成立",
            "STORE_CLOSED", "门店已结束营业，本次预约未成立",
            "TABLE_RESERVED", "该球台刚刚已被其他顾客预约",
            "TABLE_IN_USE", "该球台已被现场开台使用",
            "TABLE_PAUSED", "该球台已暂停预约",
            "TABLE_CLOSED", "该球台已暂停开放",
            "DUPLICATE_ACTIVE", "你已有一笔有效预约，本次未订到台");

    static final Map<String, String> REFUND_STATUS_TEXT = ordered(
            "SUCCESS", "已原路退回",
            "REFUNDING", "原路退回中");

    static final Map<String, String> DEPOSIT_STATE_TEXT = ordered(
            "UNPAID", "待支付",
            "PAID", "已支付",
            "REFUNDING", "押金退回中",
            "REFUNDED", "押金已退回",
            "FORFEITED", "押金已扣除");

    static final Map<String, String> APPEAL_STATUS_TEXT = ordered(
            "PENDING", "处理中",
            "ACCEPTED", "已通过",
            "REJECTED", "未通过");

    private static Map<String, String> ordered(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return java.util.Collections.unmodifiableMap(m);
    }
}

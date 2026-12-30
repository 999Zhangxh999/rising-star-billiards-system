/**
 * 业务口径（与 docs/decisions.md、原型 84 屏保持一致）
 *
 * 关键规则：
 *  - 待支付：15 分钟内有效，不占台；23:50 后下单的支付截止到当日 24:00。
 *  - 支付成功且预约成立：从支付成功起保留 30 分钟，且不超过当日 24:00（23:50 成立 → 截止 24:00）。
 *  - 同一球台同一时间只有一笔 ACTIVE；同一顾客同一时间只有一笔 ACTIVE。
 *  - 支付晚到 / 球台被抢 / 台被暂停 / 门店已收班 / 顾客重复有效预约 → PAY_CONFLICT，押金全额原路退回。
 *  - 验券（吧台按尾号）或有效期内取消：押金原路退回，球台释放。
 *  - 超过保留时间未到：TIMED_OUT，球台释放，押金扣除；7 天内可提交押金申诉。
 */
export const POLICY = {
  HOLD_MINUTES: 30,
  PAY_MINUTES: 15,
  APPEAL_WINDOW_DAYS: 7,
  MIN_DEPOSIT_CENTS: 1,
  STORE_NAME: '明日之星',
  STORE_CONTACT_NOTE: '到店后请前往入口右侧吧台。门店电话 028-8888 0000，地址：高新区星湖街 88 号 3 层。',

  /** 台型口径：金腿 / 银腿 / 普台都按中式八球；不出现“赛台”。 */
  TABLE_TYPES: {
    XINGPAI_SNOKER: { label: '星牌斯诺克', ballKind: 'SNOOKER' },
    LIANPU_SNOKER: { label: '脸谱斯诺克', ballKind: 'SNOOKER' },
    JINTUI: { label: '金腿中式八球', ballKind: 'CHINESE_EIGHT' },
    YINTUI: { label: '银腿中式八球', ballKind: 'CHINESE_EIGHT' },
    PUTAI: { label: '普台中式八球', ballKind: 'CHINESE_EIGHT' },
    /** 麻将桌：与球台同流程（预约占台 / 押金 / 票根验券），球种单列为 MAHJONG */
    MAHJONG: { label: '麻将', ballKind: 'MAHJONG' }
  },

  /** 预约规则确认弹层（下单前确认） */
  BOOKING_RULES: [
    '付款期间不锁台。支付成功且预约成立后，从支付成功起为你保留 30 分钟。',
    '到店核销或在有效期内取消预约，押金原路退回。',
    '超时未到，球台释放，押金不予退还。'
  ],

  /** 预约须知页 01-04 */
  NOTICES: [
    { seq: 1, title: '随到随订', body: '仅可预约当前开放的空闲球台。每人同时只能有一笔有效预约。' },
    { seq: 2, title: '支付与保留', body: '支付前不锁台。支付成功且预约成立，从支付成功起保留 30 分钟。' },
    { seq: 3, title: '到店或取消', body: '到店向吧台报手机号后四位。验券或在有效期内取消，押金原路退回。' },
    { seq: 4, title: '超时未到', body: '超过保留时间未到店，球台自动释放，押金不予退还。' }
  ],

  APPEAL_REASONS: {
    OVERDUE_DISPUTE: '对超时扣款有异议',
    REFUND_NOT_RECEIVED: '退款未到账'
  },

  /** 球台展示状态（地图瓦片 / 球台详情） */
  TABLE_STATE_TEXT: {
    FREE: '可预约',
    HELD: '已保留',
    RESERVED: '已预约',
    OCCUPIED: '已占用',
    PAUSED: '暂停预约',
    CLOSED: '暂不可约'
  },

  BOOKING_STATUS_TEXT: {
    WAIT_PAY: '支付中',
    PAY_CLOSED: '支付已关闭',
    PAY_CONFLICT: '未订到台',
    ACTIVE: '待到店',
    FULFILLED: '已验券',
    FULFILLED_LATE: '已验券（迟到）',
    CANCELLED: '已取消',
    TIMED_OUT: '已超时'
  },

  CONFLICT_TEXT: {
    PAY_TIMEOUT: '支付超时，本次预约未成立',
    STORE_CLOSED: '门店已结束营业，本次预约未成立',
    TABLE_RESERVED: '该球台刚刚已被其他顾客预约',
    TABLE_IN_USE: '该球台已被现场开台使用',
    TABLE_PAUSED: '该球台已暂停预约',
    TABLE_CLOSED: '该球台已暂停开放',
    DUPLICATE_ACTIVE: '你已有一笔有效预约，本次未订到台'
  },

  REFUND_STATUS_TEXT: {
    SUCCESS: '已原路退回',
    REFUNDING: '原路退回中'
  },

  DEPOSIT_STATE_TEXT: {
    UNPAID: '待支付',
    PAID: '已支付',
    REFUNDING: '押金退回中',
    REFUNDED: '押金已退回',
    FORFEITED: '押金已扣除'
  }
}

export function tableType(typeCode) {
  return POLICY.TABLE_TYPES[typeCode] ?? { label: typeCode, ballKind: 'CHINESE_EIGHT' }
}

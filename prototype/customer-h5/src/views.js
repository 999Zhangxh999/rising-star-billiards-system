import { POLICY, tableType } from './policy.js'
import { iso, hhmm, monthDayLabel, mmdd, remainingSeconds, durationLabel } from './time.js'
import { yuan } from './errors.js'

export const APPEAL_STATUS_TEXT = { PENDING: '处理中', ACCEPTED: '已通过', REJECTED: '未通过' }
export const APPEAL_WINDOW_MS = POLICY.APPEAL_WINDOW_DAYS * 24 * 60 * 60 * 1000

/** 押金状态机：由预约状态 + 退款单状态推导 */
export function depositStateOf(row) {
  const st = row.status
  const rs = row.refund_status || null
  if (st === 'WAIT_PAY' || st === 'PAY_CLOSED') return 'UNPAID'
  if (st === 'TIMED_OUT' || st === 'FULFILLED_LATE') {
    if (rs === 'SUCCESS') return 'REFUNDED'
    if (rs === 'REFUNDING') return 'REFUNDING'
    return 'FORFEITED'
  }
  if (st === 'PAY_CONFLICT') {
    if (rs === 'SUCCESS') return 'REFUNDED'
    if (rs === 'REFUNDING') return 'REFUNDING'
    return 'PAID'
  }
  // ACTIVE / CANCELLED / FULFILLED：押金已付，退款单存在则按退款状态
  if (rs === 'SUCCESS') return 'REFUNDED'
  if (rs === 'REFUNDING') return 'REFUNDING'
  return 'PAID'
}

/** 当前还可以提交哪些申诉原因（用于票根页显示「申请押金申诉 / 申请处理」入口） */
export function availableAppealReasons(row, now, hasOpenAppeal) {
  if (hasOpenAppeal) return []
  const reasons = []
  if (row.status === 'TIMED_OUT') {
    const since = row.timed_out_at ?? row.expires_at
    if (since != null && now - since <= APPEAL_WINDOW_MS) reasons.push('OVERDUE_DISPUTE')
  }
  if (row.refund_id) {
    if (now - row.refund_created_at <= APPEAL_WINDOW_MS) reasons.push('REFUND_NOT_RECEIVED')
  }
  return reasons
}

export function appealView(row, ticketNo) {
  return {
    appealId: row.id,
    bookingId: row.booking_id,
    ticketNo,
    reason: row.reason,
    reasonText: POLICY.APPEAL_REASONS[row.reason] ?? row.reason,
    description: row.description ?? null,
    status: row.status,
    statusText: APPEAL_STATUS_TEXT[row.status] ?? row.status,
    createdAt: iso(row.created_at),
    resolvedAt: row.resolved_at == null ? null : iso(row.resolved_at),
    resolutionNote: row.resolution_note ?? null
  }
}

/**
 * 票根 / 预约详情统一视图（我的票根列表、票根详情、支付结果页共用）
 */
export function ticketView(row, now, appeal = null) {
  const type = tableType(row.type_code)
  const ticketNo = `${mmdd(row.business_date)}-${row.table_code}`
  const depositState = depositStateOf(row)
  let depositStateText = POLICY.DEPOSIT_STATE_TEXT[depositState]
  if (row.status === 'WAIT_PAY') depositStateText = '待支付'
  if (row.status === 'PAY_CLOSED') depositStateText = '未支付'
  const hasOpenAppeal = !!appeal && appeal.status === 'PENDING'
  const remaining = row.status === 'ACTIVE' ? remainingSeconds(row.expires_at, now) : null
  const payRemaining = row.status === 'WAIT_PAY' ? remainingSeconds(row.pay_deadline, now) : null
  const phone = row.phone || ''
  return {
    bookingId: row.id,
    ticketNo,
    businessDate: row.business_date,
    dateLabel: monthDayLabel(row.business_date),
    tableId: row.table_id,
    tableCode: row.table_code,
    typeCode: row.type_code,
    typeLabel: type.label,
    ballKind: type.ballKind,
    name: row.name,
    phoneLast4: phone ? phone.slice(-4) : null,
    paymentNo: row.payment_no ?? null,
    status: row.status,
    statusText: POLICY.BOOKING_STATUS_TEXT[row.status] ?? row.status,
    depositState,
    depositStateText,
    depositAmount: yuan(row.deposit_cents),
    refundStatus: row.refund_status ?? null,
    refundStatusText: row.refund_status ? POLICY.REFUND_STATUS_TEXT[row.refund_status] : null,
    conflictReason: row.conflict_reason ?? null,
    conflictText: row.conflict_reason ? POLICY.CONFLICT_TEXT[row.conflict_reason] : null,
    // 时间线
    createdAt: iso(row.created_at),
    paidAt: row.paid_at == null ? null : iso(row.paid_at),
    payDeadline: iso(row.pay_deadline),
    payDeadlineLabel: hhmm(row.pay_deadline),
    expiresAt: row.expires_at == null ? null : iso(row.expires_at),
    arriveBy: row.expires_at == null ? null : hhmm(row.expires_at),
    timedOutAt: row.timed_out_at == null ? null : iso(row.timed_out_at),
    cancelledAt: row.cancelled_at == null ? null : iso(row.cancelled_at),
    fulfilledAt: row.fulfilled_at == null ? null : iso(row.fulfilled_at),
    fulfilledAtLabel: row.fulfilled_at == null ? null : hhmm(row.fulfilled_at),
    // 倒计时（按服务端时间计算，不允许客户端重新起算）
    remainingSeconds: remaining,
    remainingLabel: remaining == null ? null : durationLabel(remaining),
    payRemainingSeconds: payRemaining,
    payRemainingLabel: payRemaining == null ? null : durationLabel(payRemaining),
    // 可用操作
    canCancel: row.status === 'ACTIVE' && now < row.expires_at,
    canPay: row.status === 'WAIT_PAY' && now < row.pay_deadline,
    canAppeal: availableAppealReasons(row, now, hasOpenAppeal).length > 0,
    appealReasons: availableAppealReasons(row, now, hasOpenAppeal),
    appeal: appeal ? appealView(appeal, ticketNo) : null,
    serverTime: iso(now)
  }
}

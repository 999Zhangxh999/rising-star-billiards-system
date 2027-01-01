import type { Amount, Timestamp } from '@star/api'
import type { TagTone } from '../components/StatusTag'
import { formatClock, formatMoney } from './money'

export type AdminBookingStatus =
  | 'WAIT_PAY' | 'PAY_CLOSED' | 'PAY_CONFLICT' | 'ACTIVE' | 'FULFILLED'
  | 'FULFILLED_LATE' | 'CANCELLED' | 'TIMED_OUT'

/** 老板端预约明细：整合版 /admin/reservations 全量 8 状态视图，兼容现有 /staff/reservations。 */
export interface AdminBooking {
  dailyNo?: number
  bookingId: string
  businessDayId: string
  tableId: string
  tableCode: string
  name: string
  phoneLast4: string
  maskedPhone: string | null
  status: AdminBookingStatus
  depositAmount: Amount
  depositRevenue: Amount | null
  paymentNo: string | null
  createdAt: Timestamp
  paidAt: Timestamp | null
  payDeadline: Timestamp
  expiresAt: Timestamp | null
  timedOutAt: Timestamp | null
  fulfilledAt?: Timestamp | null
  cancelledAt?: Timestamp | null
  conflictReason?: string | null
  appealId?: string | null
  appealStatus?: string | null
  refundOrderNo: string | null
  refundStatus: string | null
  serverTime: Timestamp
  mockPay: boolean
}

export interface BookingStatusOption {
  key: AdminBookingStatus | undefined
  label: string
}

/** 省略 status 即全量 8 种状态（含 WAIT_PAY、PAY_CLOSED）；筛选单一状态时重置页码。 */
export const BOOKING_STATUS_OPTIONS: BookingStatusOption[] = [
  { key: undefined, label: '全部状态' },
  { key: 'WAIT_PAY', label: '待支付' },
  { key: 'PAY_CLOSED', label: '未支付关闭' },
  { key: 'ACTIVE', label: '已付押金待到店' },
  { key: 'FULFILLED', label: '正常到店开台' },
  { key: 'FULFILLED_LATE', label: '迟到通融开台' },
  { key: 'CANCELLED', label: '有效期内取消' },
  { key: 'TIMED_OUT', label: '未按时到店' },
  { key: 'PAY_CONFLICT', label: '支付结果冲突' },
]

export const BOOKING_STATUS_LABEL: Record<AdminBookingStatus, string> = {
  WAIT_PAY: '待支付',
  PAY_CLOSED: '未支付关闭',
  PAY_CONFLICT: '支付结果冲突',
  ACTIVE: '已付押金待到店',
  FULFILLED: '正常到店开台',
  FULFILLED_LATE: '迟到通融开台',
  CANCELLED: '有效期内取消',
  TIMED_OUT: '未按时到店',
}

export function appealStatusLabel(status: string | null | undefined): string {
  if (!status) return ''
  if (status === 'PENDING') return '申诉待处理'
  if (status === 'ACCEPTED') return '申诉同意'
  if (status === 'REJECTED') return '申诉驳回'
  return status
}

export function bookingStatusLabel(status: string): string {
  return BOOKING_STATUS_LABEL[status as AdminBookingStatus] || status
}

export function bookingStatusTone(status: string): TagTone {
  switch (status) {
    case 'ACTIVE': return 'success'
    case 'FULFILLED':
    case 'FULFILLED_LATE': return 'success'
    case 'TIMED_OUT':
    case 'PAY_CONFLICT': return 'danger'
    case 'WAIT_PAY': return 'warn'
    default: return 'neutral'
  }
}

export function refundStatusLabel(status: string | null): string {
  if (!status) return '未退款'
  if (status === 'SUCCESS') return '已退款'
  if (status === 'REFUNDING') return '退款中'
  if (status === 'FAILED') return '退款失败'
  return status
}

/** 仅展示后端脱敏手机号；缺省时只露尾号 4 位，不还原完整号码。 */
export function maskedBookingPhone(row: Pick<AdminBooking, 'maskedPhone' | 'phoneLast4'>): string {
  if (row.maskedPhone) return row.maskedPhone
  return row.phoneLast4 ? `****${row.phoneLast4}` : '—'
}

/** depositRevenue 非空即押金扣留为门店收入，否则按退款状态展示。 */
export function depositOutcome(row: Pick<AdminBooking, 'depositRevenue' | 'refundStatus' | 'status'>): string {
  if (row.depositRevenue !== null && row.depositRevenue !== undefined) {
    return `扣留 ${formatMoney(row.depositRevenue)}`
  }
  if (row.status === 'WAIT_PAY' || row.status === 'PAY_CLOSED' || row.status === 'PAY_CONFLICT') {
    return '押金未支付'
  }
  if (row.refundStatus === 'SUCCESS') return '已原路退回'
  if (row.refundStatus === 'REFUNDING') return '退回中'
  return '待退回'
}

/** 按状态给出对用户最关键的时间点，服务端时间戳只截取展示，不用于推算营业日。 */
export function bookingDeadlineLabel(row: Pick<AdminBooking, 'status' | 'expiresAt' | 'payDeadline' | 'createdAt'>): string {
  if (row.status === 'ACTIVE' || row.status === 'FULFILLED' || row.status === 'FULFILLED_LATE') {
    return `到店截止 ${formatClock(row.expiresAt)}`
  }
  if (row.status === 'WAIT_PAY') return `支付截止 ${formatClock(row.payDeadline)}`
  return `下单 ${formatClock(row.createdAt)}`
}

/** 按状态补充关键时间或冲突原因；没有实际发生时返回 null，不臆造时间。 */
export function bookingExtraLine(row: AdminBooking): string | null {
  const parts: string[] = []
  if (row.status === 'PAY_CONFLICT' && row.conflictReason) parts.push(`冲突原因：${row.conflictReason}`)
  if (row.status === 'CANCELLED' && row.cancelledAt) parts.push(`取消 ${formatClock(row.cancelledAt)}`)
  if ((row.status === 'FULFILLED' || row.status === 'FULFILLED_LATE') && row.fulfilledAt) {
    parts.push(`开台 ${formatClock(row.fulfilledAt)}`)
  }
  if (row.status === 'TIMED_OUT' && row.timedOutAt) parts.push(`超时 ${formatClock(row.timedOutAt)}`)
  return parts.length ? parts.join(' · ') : null
}

export function activeBookingCountOf(rows: AdminBooking[]): number {
  return rows.filter(row => row.status === 'ACTIVE').length
}

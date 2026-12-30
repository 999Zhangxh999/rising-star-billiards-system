import type { Amount, Timestamp } from '@star/api'
import type { TagTone } from '../components/StatusTag'
import { formatClock, formatMoney } from './money'

export type AdminBookingStatus =
  | 'WAIT_PAY' | 'PAY_CLOSED' | 'PAY_CONFLICT' | 'ACTIVE' | 'FULFILLED'
  | 'FULFILLED_LATE' | 'CANCELLED' | 'TIMED_OUT'

/** 后端 /staff/reservations 的 Detail 视图，字段比共享 Booking 多超时时间与退款单号。 */
export interface AdminBooking {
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
  refundOrderNo: string | null
  refundStatus: string | null
  serverTime: Timestamp
  mockPay: boolean
}

export interface BookingStatusOption {
  key: AdminBookingStatus | undefined
  label: string
}

/** 不传 status 时后端默认排除 WAIT_PAY 与 PAY_CLOSED，筛选口径与界面保持一致。 */
export const BOOKING_STATUS_OPTIONS: BookingStatusOption[] = [
  { key: undefined, label: '全部（不含待支付）' },
  { key: 'ACTIVE', label: '待到店' },
  { key: 'FULFILLED', label: '已验券' },
  { key: 'FULFILLED_LATE', label: '迟到通融' },
  { key: 'TIMED_OUT', label: '已超时' },
  { key: 'CANCELLED', label: '已取消' },
  { key: 'PAY_CONFLICT', label: '支付冲突' },
  { key: 'WAIT_PAY', label: '待支付' },
  { key: 'PAY_CLOSED', label: '已关闭支付' },
]

export const BOOKING_STATUS_LABEL: Record<AdminBookingStatus, string> = {
  WAIT_PAY: '待支付',
  PAY_CLOSED: '已关闭支付',
  PAY_CONFLICT: '支付冲突',
  ACTIVE: '待到店',
  FULFILLED: '已验券',
  FULFILLED_LATE: '迟到通融',
  CANCELLED: '已取消',
  TIMED_OUT: '已超时',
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

export function activeBookingCountOf(rows: AdminBooking[]): number {
  return rows.filter(row => row.status === 'ACTIVE').length
}

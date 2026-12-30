import { describe, expect, it } from 'vitest'
import {
  activeBookingCountOf,
  BOOKING_STATUS_OPTIONS,
  bookingDeadlineLabel,
  bookingStatusLabel,
  bookingStatusTone,
  depositOutcome,
  maskedBookingPhone,
  refundStatusLabel,
  type AdminBooking,
} from './bookings'

function row(overrides: Partial<AdminBooking> = {}): AdminBooking {
  return {
    bookingId: 'bk-1',
    businessDayId: 'day-1',
    tableId: '1',
    tableCode: '01',
    name: '测试顾客',
    phoneLast4: '1234',
    maskedPhone: '138****1234',
    status: 'ACTIVE',
    depositAmount: '20.00',
    depositRevenue: null,
    paymentNo: null,
    createdAt: '2026-12-30T14:00:00+08:00',
    paidAt: '2026-12-30T14:01:00+08:00',
    payDeadline: '2026-12-30T14:15:00+08:00',
    expiresAt: '2026-12-30T14:31:00+08:00',
    timedOutAt: null,
    refundOrderNo: null,
    refundStatus: null,
    serverTime: '2026-12-30T14:05:00+08:00',
    mockPay: true,
    ...overrides,
  }
}

describe('预约情况展示口径', () => {
  it('状态筛选首项与后端默认口径一致（不含待支付）', () => {
    expect(BOOKING_STATUS_OPTIONS[0].key).toBeUndefined()
    expect(BOOKING_STATUS_OPTIONS.map(o => o.key)).toContain('ACTIVE')
    expect(BOOKING_STATUS_OPTIONS.map(o => o.key)).toContain('WAIT_PAY')
    expect(bookingStatusLabel('FULFILLED_LATE')).toBe('迟到通融')
    expect(bookingStatusLabel('UNKNOWN')).toBe('UNKNOWN')
  })

  it('状态色彩区分待到店、超时与中性状态', () => {
    expect(bookingStatusTone('ACTIVE')).toBe('success')
    expect(bookingStatusTone('TIMED_OUT')).toBe('danger')
    expect(bookingStatusTone('WAIT_PAY')).toBe('warn')
    expect(bookingStatusTone('CANCELLED')).toBe('neutral')
  })

  it('脱敏手机号优先后端掩码，缺省只露尾号 4 位', () => {
    expect(maskedBookingPhone(row())).toBe('138****1234')
    expect(maskedBookingPhone(row({ maskedPhone: null }))).toBe('****1234')
    expect(maskedBookingPhone(row({ maskedPhone: null, phoneLast4: '' }))).toBe('—')
  })

  it('押金扣留与退款状态分列，不把待退回误说成已退回', () => {
    expect(depositOutcome(row({ depositRevenue: '20.00' }))).toBe('扣留 ¥20.00')
    expect(depositOutcome(row({ refundStatus: 'SUCCESS' }))).toBe('已原路退回')
    expect(depositOutcome(row({ refundStatus: 'REFUNDING' }))).toBe('退回中')
    expect(depositOutcome(row({ status: 'WAIT_PAY' }))).toBe('押金未支付')
    expect(depositOutcome(row({ status: 'TIMED_OUT', refundStatus: null }))).toBe('待退回')
    expect(refundStatusLabel('SUCCESS')).toBe('已退款')
    expect(refundStatusLabel(null)).toBe('未退款')
  })

  it('按状态选取关键时间，不跨营业日推算', () => {
    expect(bookingDeadlineLabel(row())).toBe('到店截止 14:31')
    expect(bookingDeadlineLabel(row({ status: 'WAIT_PAY' }))).toBe('支付截止 14:15')
    expect(bookingDeadlineLabel(row({ status: 'CANCELLED' }))).toBe('下单 14:00')
    expect(bookingDeadlineLabel(row({ status: 'CANCELLED', createdAt: '' }))).toBe('下单 —')
  })

  it('有效预约数只统计 ACTIVE', () => {
    expect(activeBookingCountOf([
      row(),
      row({ bookingId: 'bk-2', status: 'FULFILLED' }),
      row({ bookingId: 'bk-3', status: 'ACTIVE' }),
      row({ bookingId: 'bk-4', status: 'WAIT_PAY' }),
    ])).toBe(2)
  })
})

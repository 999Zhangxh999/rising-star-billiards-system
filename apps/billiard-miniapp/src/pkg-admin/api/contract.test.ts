import { describe, expect, it } from 'vitest'
import { contractModeLabel, mergeLegacyReservations } from './contract-utils'
import type { AdminBooking } from '../utils/bookings'

function row(id: string, status: AdminBooking['status'], createdAt: string): AdminBooking {
  return {
    bookingId: id, businessDayId: 'day-1', tableId: '1', tableCode: '01',
    name: '测试顾客', phoneLast4: '1234', maskedPhone: '138****1234',
    status, depositAmount: '20.00', depositRevenue: null, paymentNo: 'p1',
    createdAt, paidAt: null, payDeadline: createdAt, expiresAt: null,
    timedOutAt: null, refundOrderNo: null, refundStatus: null,
    serverTime: createdAt, mockPay: true,
  }
}

describe('老板端新契约兼容层', () => {
  it('合并默认队列与 WAIT_PAY/PAY_CLOSED，去重并按创建时间倒序分页', () => {
    const active = row('bk-1', 'ACTIVE', '2026-12-30T14:00:00+08:00')
    const wait = row('bk-2', 'WAIT_PAY', '2026-12-30T14:05:00+08:00')
    const closed = row('bk-3', 'PAY_CLOSED', '2026-12-30T14:10:00+08:00')
    const merged = mergeLegacyReservations([[active], [wait, active], [closed]], 1, 2)
    expect(merged.total).toBe(3)
    expect(merged.mode).toBe('legacy')
    expect(merged.items.map(i => i.bookingId)).toEqual(['bk-3', 'bk-2'])
    expect(mergeLegacyReservations([[active], [wait], [closed]], 2, 2).items.map(i => i.bookingId))
      .toEqual(['bk-1'])
  })

  it('明确区分正式契约与本机演练口径', () => {
    expect(contractModeLabel('new')).toContain('整合版')
    expect(contractModeLabel('legacy')).toContain('演练')
  })
})

import { describe, expect, it } from 'vitest'
import type { Booking, Table, Order, Transfer } from '@star/api'
import { allPages, estimate, canArrive, clockLabel, money, plotCode, refundLabel } from './counter'

describe('counter business helpers', () => {
  it('retains zero and exact decimal amounts without floating point', () => {
    expect(['0', '0.00', '138.5', '999999.99', ' 001.2 '].map(money))
      .toEqual(['0.00', '0.00', '138.50', '999999.99', '1.20'])
    expect(['', ' ', '3.001', 'e3', '-1', '1000000', '2,50'].map(money)).toEqual(Array(7).fill(null))
  })
  it('keeps plotting codes separate from opaque backend IDs', () => {
    expect(['01', '1', '11', '12', 'x1'].map(plotCode)).toEqual(['01', '01', '11', '', ''])
  })
  it('displays duration and never infers a successful refund', () => {
    expect(clockLabel(3680)).toBe('01:01:20')
    expect(clockLabel(-1)).toBe('00:00:00')
    expect(refundLabel('SUCCESS')).toBe('押金已退')
    expect(refundLabel('PROCESSING')).toContain('处理中')
    expect(refundLabel('REFUNDING')).toContain('处理中')
    expect(refundLabel('FAILED')).toBe('退款失败')
    expect(refundLabel(null)).not.toContain('已退')
  })
  it('only opens an active booking on its held table before expiresAt', () => {
    const booking = { bookingId: 'b', businessDayId: 'day', tableId: 'opaque',
      status: 'ACTIVE', expiresAt: '2026-12-29T00:00:00+08:00' } as Booking
    const table = { id: 'opaque', status: 'RESERVED', refId: 'b', enabled: true } as Table
    const cutoff = Date.parse(booking.expiresAt!)
    expect(canArrive(booking, table, 'day', cutoff - 1000)).toBe(true)
    expect(canArrive(booking, table, 'day', cutoff)).toBe(false)
    expect(canArrive(booking, {...table,pendingPayment:true}, 'day', cutoff-1)).toBe(false)
    expect(canArrive(booking, { ...table, refId: 'other' }, 'day', cutoff - 1000)).toBe(false)
    expect(canArrive({ ...booking, status: 'WAIT_PAY' }, table, 'day', cutoff - 1000)).toBe(false)
    expect(canArrive({ ...booking, status: 'TIMED_OUT' }, table, 'day', cutoff)).toBe(false)
    expect(canArrive({ ...booking, status: 'TIMED_OUT' }, { ...table, status: 'FREE' }, 'day', cutoff)).toBe(true)
    expect(canArrive({ ...booking, status: 'TIMED_OUT' }, { ...table, status: 'FREE' }, 'tomorrow', cutoff)).toBe(false)
  })
  it('reads all pages when searching by a locally gated field', async () => {
    expect(await allPages(async page => ({ page, size: 1, total: 3, items: [page] }))).toEqual([1, 2, 3])
  })
})

it('estimates the entire session using the captured unit price of each leg', () => {
  const order = {id:'order',startedAt:'2026-01-01T10:00:00+08:00',hourlyRate:'30.00'} as Order
  const move = {orderId:'order',movedAt:'2026-01-01T10:30:00+08:00',fromRate:'40.00'} as Transfer
  const end = Date.parse('2026-01-01T11:30:00+08:00')
  expect(estimate(order,[move],end)).toBe('50.00')
  expect(estimate(order,[{...move,fromRate:null}],end)).toBeNull()
  expect(estimate({...order,hourlyRate:null},[move],end)).toBeNull()
})

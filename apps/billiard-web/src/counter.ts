import type { Booking, Page, Table, Order, Transfer } from '@star/api'

export const tableLabels = {
  FREE: '空闲', RESERVED: '已预约', IN_USE_REGULAR: '常规消费', IN_USE_GROUP: '团购消费', DISABLED: '停用',
} satisfies Record<Table['status'], string>

export const bookingLabels = {
  WAIT_PAY: '待支付 · 锁台', ACTIVE: '已成立', TIMED_OUT: '已超时', FULFILLED: '已开台',
  FULFILLED_LATE: '已通融开台', CANCELLED: '已取消', PAY_CONFLICT: '未订到台', PAY_CLOSED: '支付已关闭',
} satisfies Record<Booking['status'], string>

export function refundLabel(status: string | null) {
  if (status === 'SUCCESS') return '押金已退'
  if (status === 'FAILED' || status === 'FAIL') return '退款失败'
  if (!status) return '暂无退款结果'
  return '退款状态：' + status + (['PROCESSING', 'PENDING', 'REFUNDING'].includes(status) ? '（处理中）' : '（待核实）')
}

export function money(value: string): string | null {
  const input = value.trim()
  if (!/^[0-9]{1,6}(?:[.][0-9]{1,2})?$/.test(input)) return null
  const [yuan, cents = ''] = input.split('.')
  return yuan.replace(/^0+(?=\d)/, '') + '.' + cents.padEnd(2, '0')
}

export function canArrive(booking: Booking, table: Table, dayId: string, now: number) {
  if (booking.businessDayId !== dayId || booking.tableId !== table.id || table.pendingPayment || !table.enabled) return false
  if (booking.status === 'TIMED_OUT') return table.status === 'FREE'
  return booking.status === 'ACTIVE' && !!booking.expiresAt && now < Date.parse(booking.expiresAt)
    && table.status === 'RESERVED' && table.refId === booking.bookingId
}

export function clockLabel(seconds: number) {
  const total = Math.max(0, Math.floor(seconds))
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map(n => String(n).padStart(2, '0')).join(':')
}

export async function allPages<T>(load: (page: number) => Promise<Page<T>>) {
  const first = await load(1)
  const rows = [...first.items]
  for (let page = 2; page <= Math.ceil(first.total / first.size); page++) {
    rows.push(...(await load(page)).items)
  }
  return rows
}

export function plotCode(code: string) {
  // The shared code can be either 1 or 01. Identity always comes from Table.id.
  return /^(?:0?[1-9]|1[01])$/.test(code) ? code.padStart(2, '0') : ''
}

/** Hourly prices are captured separately on every leg. Never guess a missing price. */
export function estimate(order: Order, moves: Transfer[], now: number): string | null {
  let since = Date.parse(order.startedAt)
  let units = 0
  const legs = moves.filter(m => m.orderId === order.id).map(m => ({end:Date.parse(m.movedAt),rate:m.fromRate}))
  legs.push({end:now,rate:order.hourlyRate ?? null})
  for (const {end, rate} of legs) {
    if (rate == null || !Number.isFinite(end) || end < since) return null
    units += Math.round(Number(rate)*100) * Math.floor((end-since)/1000)
    since = end
  }
  return (Math.round(units/3600)/100).toFixed(2)
}

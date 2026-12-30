import type { AdminBooking } from '../utils/bookings'

export interface ContractPage<T> {
  items: T[]
  total: number
  page: number
  size: number
  /** new = 整合版 /admin/**；legacy = 本机演练降级口径。 */
  mode: 'new' | 'legacy'
}

export function slicePage<T>(rows: T[], page: number, size: number): ContractPage<T> {
  const start = (page - 1) * size
  return { items: rows.slice(start, start + size), total: rows.length, page, size, mode: 'legacy' }
}

/** 合并 /staff/reservations 默认队列与 WAIT_PAY/PAY_CLOSED 两路，去重并按创建时间倒序。 */
export function mergeLegacyReservations(groups: AdminBooking[][], page = 1, size = 20): ContractPage<AdminBooking> {
  const byId = new Map<string, AdminBooking>()
  for (const rows of groups) for (const row of rows) byId.set(row.bookingId, row)
  const merged = [...byId.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  return slicePage(merged, page, size)
}

export function contractModeLabel(mode: 'new' | 'legacy'): string {
  return mode === 'new' ? '整合版管理员契约' : '本机演练口径（正式接口待整合分支合入）'
}

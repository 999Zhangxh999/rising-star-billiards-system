import { randomUUID } from 'node:crypto'
import { localDate, startOfLocalDate, MINUTE_MS, DAY_MS } from './time.js'
import { wipe } from './db.js'

/**
 * 演示数据：对齐原型里的状态分布
 *  - 01/02/05/07/11 使用中（已占用）；08 暂停预约；04/09/10 已被其他顾客预约；03/06 与麻将桌(MJ) 空闲可预约
 *  - 当前账号 1234 小林 未授权手机号（用于演示「授权微信手机号」）
 *  - 小林有 3 张历史票根：已超时（押金已扣除）、已取消（押金已退回）、已验券（押金已退回）
 */
export const TABLES = [
  { id: '01', code: '01', typeCode: 'XINGPAI_SNOKER', mapX: 60.49, mapY: 28.63 },
  { id: '02', code: '02', typeCode: 'XINGPAI_SNOKER', mapX: 41.37, mapY: 28.63 },
  { id: '03', code: '03', typeCode: 'LIANPU_SNOKER', mapX: 21.07, mapY: 28.63 },
  { id: '04', code: '04', typeCode: 'JINTUI', mapX: 21.07, mapY: 46.98 },
  { id: '05', code: '05', typeCode: 'JINTUI', mapX: 21.07, mapY: 64.93 },
  { id: '06', code: '06', typeCode: 'YINTUI', mapX: 41.37, mapY: 49.41 },
  { id: '07', code: '07', typeCode: 'YINTUI', mapX: 60.49, mapY: 49.41 },
  { id: '08', code: '08', typeCode: 'YINTUI', mapX: 79.61, mapY: 49.41 },
  { id: '09', code: '09', typeCode: 'PUTAI', mapX: 79.61, mapY: 67.37 },
  { id: '10', code: '10', typeCode: 'PUTAI', mapX: 60.49, mapY: 67.37 },
  { id: '11', code: '11', typeCode: 'PUTAI', mapX: 41.37, mapY: 67.37 },
  // 麻将桌（平面图东北角麻将区）：与球台同一套预约/占台/押金/票根验券流程
  { id: 'MJ', code: 'MJ', typeCode: 'MAHJONG', mapX: 84.62, mapY: 6.16 }
]

export const DEMO_CUSTOMERS = [
  { id: 'wx-1234', code: '1234', nickname: '小林', phone: null, phoneAuthorized: 0 },
  { id: 'wx-5678', code: '5678', nickname: '阿远', phone: '13900004102', phoneAuthorized: 1 },
  { id: 'wx-9012', code: '9012', nickname: '老陈', phone: '13700007756', phoneAuthorized: 1 },
  { id: 'wx-5566', code: '5566', nickname: '大刘', phone: '13600005566', phoneAuthorized: 1 }
]

const min = (m) => Math.trunc(m) * MINUTE_MS

function at(dateStr, hh, mm = 0) {
  return startOfLocalDate(dateStr) + hh * 3600 * 1000 + mm * MINUTE_MS
}

export function seedDatabase(db, now) {
  const today = localDate(now)

  db.prepare("INSERT INTO store_config(id, deposit_cents, refund_mode) VALUES (1, 2000, 'SUCCESS')").run()
  db.prepare("INSERT INTO staff_account(username, display_name, role) VALUES ('staff01', '吧台小王', 'STAFF')").run()

  const addCustomer = db.prepare('INSERT INTO customer(id, code, nickname, phone, phone_authorized) VALUES (?,?,?,?,?)')
  for (const c of DEMO_CUSTOMERS) addCustomer.run(c.id, c.code, c.nickname, c.phone, c.phoneAuthorized)

  const addTable = db.prepare('INSERT INTO billiard_table(id, code, type_code, map_x, map_y, enabled, reservation_paused) VALUES (?,?,?,?,?,1,?)')
  for (const t of TABLES) addTable.run(t.id, t.code, t.typeCode, t.mapX, t.mapY, t.id === '08' ? 1 : 0)

  // 今日营业日（已开班）
  const todayDayId = `day-${today}`
  db.prepare('INSERT INTO business_day(id, business_date, opened_by, opened_at, closed_at) VALUES (?,?,?,?,NULL)')
    .run(todayDayId, today, 'staff01', Math.min(now, at(today, 10)))
  db.prepare('INSERT INTO attendance_record(business_day_id, staff_id, clock_in_at) VALUES (?,?,?)')
    .run(todayDayId, 'staff01', Math.min(now, at(today, 10)))

  // 现场开台（使用中）
  const sessions = { '01': 42, '02': 55, '05': 28, '07': 35, '11': 22 }
  const addOrder = db.prepare('INSERT INTO consumption_order(id, business_day_id, table_id, type, started_at, opened_by) VALUES (?,?,?,?,?,?)')
  const addOcc = db.prepare('INSERT INTO table_occupancy(table_id, kind, ref_id) VALUES (?,?,?)')
  for (const [tableId, minutesAgo] of Object.entries(sessions)) {
    const orderId = `seed-session-${today}-${tableId}`
    addOrder.run(orderId, todayDayId, tableId, 'REGULAR', now - min(minutesAgo), 'staff01')
    addOcc.run(tableId, 'SESSION_REGULAR', orderId)
  }

  const addPayment = db.prepare('INSERT INTO payment_order(payment_no, booking_id, amount_cents, status, paid_at) VALUES (?,?,?,?,?)')
  const addBooking = db.prepare(`INSERT INTO booking(id, business_day_id, table_id, customer_id, name, status, created_at, pay_deadline,
      expires_at, timed_out_at, cancelled_at, fulfilled_at, deposit_cents, deposit_revenue_cents, conflict_reason)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  const addRefund = db.prepare('INSERT INTO refund_order(id, booking_id, payment_no, amount_cents, status, reason, created_at) VALUES (?,?,?,?,?,?,?)')

  // 其他顾客的「已预约」（ACTIVE）：04 阿远、09 老陈、10 大刘
  const others = [
    { tableId: '04', customerId: 'wx-5678', name: '阿远', paidAgo: 8 },
    { tableId: '09', customerId: 'wx-9012', name: '老陈', paidAgo: 12 },
    { tableId: '10', customerId: 'wx-5566', name: '大刘', paidAgo: 4 }
  ]
  for (const o of others) {
    const paidAt = now - min(o.paidAgo)
    const id = `seed-active-${today}-${o.tableId}`
    const payNo = `PAY-SEED-${today}-${o.tableId}`
    addBooking.run(id, todayDayId, o.tableId, o.customerId, o.name, 'ACTIVE', paidAt - min(1), paidAt - min(1) + min(15),
      paidAt + min(30), null, null, null, 2000, null, null)
    addPayment.run(payNo, id, 2000, 'SUCCESS', paidAt)
    addOcc.run(o.tableId, 'BOOKING', id)
  }

  // 小林（1234）的历史票根
  const history = [
    { daysAgo: 2, tableId: '03', status: 'FULFILLED', revenue: null, refund: { status: 'SUCCESS', reason: 'FULFILLED' } },
    { daysAgo: 4, tableId: '06', status: 'TIMED_OUT', revenue: 2000, refund: null },
    { daysAgo: 6, tableId: '03', status: 'CANCELLED', revenue: null, refund: { status: 'SUCCESS', reason: 'CANCELLED' } }
  ]
  for (const h of history) {
    const date = localDate(now - h.daysAgo * DAY_MS)
    const dayId = `day-${date}`
    db.prepare('INSERT INTO business_day(id, business_date, opened_by, opened_at, closed_at) VALUES (?,?,?,?,?)')
      .run(dayId, date, 'staff01', at(date, 10), at(date, 23, 59))
    db.prepare('INSERT INTO attendance_record(business_day_id, staff_id, clock_in_at, clock_out_at) VALUES (?,?,?,?)')
      .run(dayId, 'staff01', at(date, 10), at(date, 23, 59))

    const id = `seed-history-${date}-${h.tableId}`
    const payNo = `PAY-SEED-${date}-${h.tableId}`
    const createdAt = at(date, 19, 10)
    const paidAt = at(date, 19, 12)
    const expiresAt = at(date, 19, 42)
    const timedOutAt = h.status === 'TIMED_OUT' ? expiresAt : null
    const cancelledAt = h.status === 'CANCELLED' ? at(date, 19, 20) : null
    const fulfilledAt = h.status === 'FULFILLED' ? expiresAt : null
    addBooking.run(id, dayId, h.tableId, 'wx-1234', '小林', h.status, createdAt, createdAt + min(15),
      expiresAt, timedOutAt, cancelledAt, fulfilledAt, 2000, h.revenue, null)
    addPayment.run(payNo, id, 2000, 'SUCCESS', paidAt)
    if (h.refund) {
      const refAt = h.status === 'CANCELLED' ? cancelledAt : fulfilledAt
      addRefund.run(`seed-refund-${date}-${h.tableId}`, id, payNo, 2000, h.refund.status, h.refund.reason, refAt)
    }
  }

  return { todayDayId }
}

/** 重置演示数据（dev/reset） */
export function resetDatabase(db, now) {
  wipe(db)
  return seedDatabase(db, now)
}

export function genId() {
  return randomUUID()
}

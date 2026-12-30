import { randomUUID } from 'node:crypto'
import { localDate, endOfLocalDay, MINUTE_MS } from './time.js'
import { conflict, yuan } from './errors.js'

/**
 * 领域核心：营业日窗口、占用、退款、过期扫描、审计。
 * 所有写操作都在事务里调用它（node:sqlite 同步驱动，单进程内天然串行）。
 */
export function createCore({ db, clock }) {
  const now = () => clock.now()

  const depositCents = () => db.prepare('SELECT deposit_cents FROM store_config WHERE id = 1').get().deposit_cents
  const refundMode = () => db.prepare('SELECT refund_mode FROM store_config WHERE id = 1').get().refund_mode

  const currentDay = () => db.prepare('SELECT * FROM business_day WHERE closed_at IS NULL').get() ?? null
  const dayById = (id) => db.prepare('SELECT * FROM business_day WHERE id = ?').get(id) ?? null

  /** 营业日窗口：已开班、未收班、日期等于今天、已过开班时刻 */
  function dayAccepts(day, t) {
    return !!day && day.closed_at == null && day.business_date === localDate(t) && t >= day.opened_at
  }
  const accepting = (t = now()) => dayAccepts(currentDay(), t)

  /** 预约/待支付的截止时刻不超过营业日当天的 24:00 */
  const capToDayEnd = (deadline, t) => Math.min(deadline, endOfLocalDay(t))

  function audit(actor, action, target, before = null, after = null, reason = null) {
    db.prepare('INSERT INTO audit_log(id, actor, action, target, before_value, after_value, reason, at) VALUES (?,?,?,?,?,?,?,?)')
      .run(randomUUID(), actor, action, target, str(before), str(after), reason, now())
  }

  const occupancy = (tableId) => db.prepare('SELECT * FROM table_occupancy WHERE table_id = ?').get(tableId) ?? null
  const take = (tableId, kind, refId) => db.prepare('INSERT INTO table_occupancy(table_id, kind, ref_id) VALUES (?,?,?)').run(tableId, kind, refId)
  const release = (tableId, refId) => db.prepare('DELETE FROM table_occupancy WHERE table_id = ? AND ref_id = ?').run(tableId, refId).changes

  const bookingRow = (id) => db.prepare(BOOKING_SELECT + ' WHERE b.id = ?').get(id) ?? null
  const ticketsOf = (customerId) => db.prepare(BOOKING_SELECT + ' WHERE b.customer_id = ? ORDER BY b.created_at DESC, b.id DESC').all(customerId)

  const refundOf = (bookingId) => db.prepare('SELECT * FROM refund_order WHERE booking_id = ?').get(bookingId) ?? null

  /**
   * 押金退款（模拟网关，同步出结果）：
   *  - 每笔预约最多一笔全额退款（refund_order.booking_id 唯一）
   *  - 退款受理状态由门店配置 refund_mode 决定：SUCCESS（立即到账）或 REFUNDING（原路退回中）
   */
  function refund(b, reason, actor) {
    const existing = refundOf(b.id)
    if (existing) return existing
    const pay = db.prepare('SELECT * FROM payment_order WHERE booking_id = ?').get(b.id)
    if (!pay || pay.paid_at == null) conflict('PAYMENT_REQUIRED', '尚未支付，无法退款')
    const id = randomUUID()
    const status = refundMode()
    db.prepare('INSERT INTO refund_order(id, booking_id, payment_no, amount_cents, status, reason, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, b.id, pay.payment_no, pay.amount_cents, status, reason, now())
    audit(actor, 'REFUND', b.id, null, yuan(pay.amount_cents), reason)
    return refundOf(b.id)
  }

  /**
   * 过期扫描（等价于仓库 ExpiryJob，每 2 秒跑一次，关键写入前也会先跑）：
   *  - WAIT_PAY 且 pay_deadline <= now  → PAY_CLOSED，关闭未支付的支付单
   *  - ACTIVE 且 expires_at <= now       → TIMED_OUT（timed_out_at = expires_at），释放球台，押金扣除
   */
  function expireDue(t = now()) {
    const due = db.prepare(
      "SELECT * FROM booking WHERE (status = 'WAIT_PAY' AND pay_deadline <= ?) OR (status = 'ACTIVE' AND expires_at <= ?)"
    ).all(t, t)
    for (const b of due) {
      if (b.status === 'WAIT_PAY') {
        const changed = db.prepare("UPDATE booking SET status = 'PAY_CLOSED' WHERE id = ? AND status = 'WAIT_PAY'").run(b.id).changes
        if (changed === 1) {
          db.prepare("UPDATE payment_order SET status = 'CLOSED' WHERE booking_id = ? AND status = 'PENDING'").run(b.id)
          audit('system', 'PAY_CLOSED', b.id)
        }
      } else if (b.status === 'ACTIVE') {
        const changed = db.prepare("UPDATE booking SET status = 'TIMED_OUT', timed_out_at = ? WHERE id = ? AND status = 'ACTIVE'")
          .run(b.expires_at, b.id).changes
        if (changed === 1) {
          release(b.table_id, b.id)
          audit('system', 'TIMED_OUT', b.id, null, yuan(b.deposit_cents), '超时未到，押金扣除')
        }
      }
    }
    return due.length
  }

  return {
    db, clock, now, depositCents, refundMode, currentDay, dayById, dayAccepts, accepting, capToDayEnd,
    audit, occupancy, take, release, bookingRow, ticketsOf, refundOf, refund, expireDue
  }
}

const BOOKING_SELECT = `
  SELECT b.*, t.code AS table_code, t.type_code AS type_code, t.reservation_paused AS table_paused, t.enabled AS table_enabled,
         d.business_date AS business_date,
         p.payment_no AS payment_no, p.status AS payment_status, p.paid_at AS paid_at, p.amount_cents AS payment_amount_cents,
         r.id AS refund_id, r.status AS refund_status, r.created_at AS refund_created_at,
         c.phone AS phone, c.nickname AS nickname
  FROM booking b
  JOIN billiard_table t ON t.id = b.table_id
  JOIN business_day d ON d.id = b.business_day_id
  JOIN customer c ON c.id = b.customer_id
  LEFT JOIN payment_order p ON p.booking_id = b.id
  LEFT JOIN refund_order r ON r.booking_id = b.id
`

function str(v) {
  if (v == null) return null
  return typeof v === 'string' ? v : String(v)
}

export { BOOKING_SELECT, MINUTE_MS }

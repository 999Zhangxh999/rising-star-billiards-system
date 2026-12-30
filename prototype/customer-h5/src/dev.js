import { randomUUID } from 'node:crypto'
import { tx } from './db.js'
import { cents, conflict, invalid, notFound } from './errors.js'
import { resetDatabase } from './seed.js'
import { iso, localDate, parseTime } from './time.js'

/**
 * 演示/模拟接口（仅 dev 环境使用；对应原型里「吧台/门店」一侧的动作）
 *  - 服务端时钟设置与快进（演示 23:50 支付截止 24:00、倒计时到期）
 *  - 开班 / 收班（对应 未打卡不可预约）
 *  - 吧台验券、现场开台、暂停/恢复预约、处理申诉
 *  - 退款网关模式（SUCCESS 立即到账 / REFUNDING 原路退回中）、重置演示数据
 */
export function createDevService({ db, clock, core, bookings, appeals }) {
  const now = () => clock.now()

  function setClock(input = {}) {
    const t0 = now()
    if (input.now === null) clock.reset()
    else if (input.now !== undefined) {
      let ms
      try { ms = parseTime(input.now) } catch (e) { invalid('CLOCK_INVALID', e.message) }
      clock.set(ms)
    }
    if (input.advanceSeconds !== undefined) {
      const s = Number(input.advanceSeconds)
      if (!Number.isFinite(s)) invalid('CLOCK_INVALID', '快进秒数无效')
      clock.advance(s * 1000)
    }
    const t = now()
    tx(db, () => core.expireDue(t))
    return { previousServerTime: iso(t0), serverTime: iso(t), offsetSeconds: Math.round(clock.offset() / 1000) }
  }

  function currentTime() {
    return { serverTime: iso(now()), offsetSeconds: Math.round(clock.offset() / 1000) }
  }

  /** 吧台上班打卡并开班（营业日=当地日期） */
  function openStore(input = {}) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const today = localDate(t)
      const day = core.currentDay()
      if (day) {
        if (day.business_date === today) {
          return { businessDayId: day.id, businessDate: day.business_date, openedAt: iso(day.opened_at), alreadyOpen: true, serverTime: iso(t) }
        }
        conflict('BUSINESS_DAY_NEED_CLOSE', '上一营业日尚未收班，请先收班')
      }
      const id = randomUUID()
      db.prepare('INSERT INTO business_day(id, business_date, opened_by, opened_at, closed_at) VALUES (?,?,?,?,NULL)').run(id, today, 'staff01', t)
      db.prepare('INSERT INTO attendance_record(business_day_id, staff_id, clock_in_at) VALUES (?,?,?)').run(id, 'staff01', t)
      core.audit('staff01', 'OPEN_DAY', id, null, today, null)
      return { businessDayId: id, businessDate: today, openedAt: iso(t), alreadyOpen: false, serverTime: iso(t) }
    })
  }

  /** 收班：不得有使用中球台或有效预约（与仓库 DayService.close 的校验一致）；待支付单随之关闭 */
  function closeStore() {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const day = core.currentDay()
      if (!day) conflict('BUSINESS_DAY_NOT_OPEN', '当前没有营业中的营业日')
      if (db.prepare("SELECT COUNT(*) AS n FROM booking WHERE business_day_id = ? AND status = 'ACTIVE'").get(day.id).n > 0) {
        conflict('ACTIVE_RESERVATION_EXISTS', '尚有有效预约，不能收班')
      }
      if (db.prepare("SELECT COUNT(*) AS n FROM table_occupancy WHERE kind <> 'BOOKING'").get().n > 0) {
        conflict('TABLE_IN_USE', '尚有使用中的球台，不能收班')
      }
      const pending = db.prepare("SELECT id FROM booking WHERE business_day_id = ? AND status = 'WAIT_PAY'").all(day.id)
      for (const p of pending) {
        db.prepare("UPDATE booking SET status = 'PAY_CLOSED' WHERE id = ? AND status = 'WAIT_PAY'").run(p.id)
        db.prepare("UPDATE payment_order SET status = 'CLOSED' WHERE booking_id = ? AND status = 'PENDING'").run(p.id)
      }
      db.prepare('UPDATE business_day SET closed_at = ? WHERE id = ? AND closed_at IS NULL').run(t, day.id)
      db.prepare('UPDATE attendance_record SET clock_out_at = ? WHERE business_day_id = ? AND staff_id = ? AND clock_out_at IS NULL').run(t, day.id, 'staff01')
      core.audit('staff01', 'CLOSE_DAY', day.id, null, 'CLOSED', '已清台、无使用中球台、确认收班')
      return { businessDayId: day.id, closedAt: iso(t), closedPending: pending.length, serverTime: iso(t) }
    })
  }

  /** 现场开台占用（模拟其他顾客/吧台直接开台），用于演示「已占用」「支付冲突·球台已被占用」 */
  function openSession(input = {}) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const key = String(input.tableCode ?? '').trim()
      if (!key) invalid('TABLE_REQUIRED', '请指定球台')
      const table = db.prepare('SELECT * FROM billiard_table WHERE id = ? OR code = ?').get(key, key)
      if (!table) notFound('TABLE_NOT_FOUND', '球台不存在')
      if (!table.enabled) conflict('TABLE_NOT_AVAILABLE', '该球台已停用')
      const day = core.currentDay()
      if (!core.dayAccepts(day, t)) conflict('BUSINESS_DAY_NOT_OPEN', '门店未营业，请先开班')
      if (core.occupancy(table.id)) conflict('TABLE_NOT_AVAILABLE', '该球台当前不可开台')
      const minutes = input.minutes == null ? null : Number(input.minutes)
      if (minutes != null && (!Number.isFinite(minutes) || minutes <= 0 || minutes > 720)) invalid('MINUTES_INVALID', '预计时长需在 1-720 分钟之间')
      const id = randomUUID()
      const plannedEnd = minutes == null ? null : t + Math.trunc(minutes) * 60000
      db.prepare("INSERT INTO consumption_order(id, business_day_id, table_id, type, started_at, planned_end_at, ended_at, opened_by) VALUES (?,?,?,'REGULAR',?,?,NULL,'staff01')")
        .run(id, day.id, table.id, t, plannedEnd)
      core.take(table.id, 'SESSION_REGULAR', id)
      core.audit('staff01', 'OPEN_SESSION', table.id, null, plannedEnd ? iso(plannedEnd) : null, null)
      return { tableCode: table.code, startedAt: iso(t), plannedEndAt: plannedEnd == null ? null : iso(plannedEnd), serverTime: iso(t) }
    })
  }

  function closeSession(input = {}) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const key = String(input.tableCode ?? '').trim()
      const table = db.prepare('SELECT * FROM billiard_table WHERE id = ? OR code = ?').get(key, key)
      if (!table) notFound('TABLE_NOT_FOUND', '球台不存在')
      const occ = core.occupancy(table.id)
      if (!occ || occ.kind === 'BOOKING') conflict('NO_ACTIVE_SESSION', '该球台没有现场开台记录')
      db.prepare('UPDATE consumption_order SET ended_at = ? WHERE id = ?').run(t, occ.ref_id)
      core.release(table.id, occ.ref_id)
      core.audit('staff01', 'CLOSE_SESSION', table.id, null, null, null)
      return { tableCode: table.code, endedAt: iso(t), serverTime: iso(t) }
    })
  }

  function pauseTable(input = {}, paused = true) {
    return tx(db, () => {
      const t = now()
      const key = String(input.tableCode ?? input.code ?? '').trim()
      const table = db.prepare('SELECT * FROM billiard_table WHERE id = ? OR code = ?').get(key, key)
      if (!table) notFound('TABLE_NOT_FOUND', '球台不存在')
      db.prepare('UPDATE billiard_table SET reservation_paused = ? WHERE id = ?').run(paused ? 1 : 0, table.id)
      core.audit('staff01', paused ? 'PAUSE' : 'RESUME', table.id, !paused, paused, null)
      return { tableCode: table.code, reservationPaused: paused, serverTime: iso(t) }
    })
  }

  function setRefundMode(input = {}) {
    const mode = String(input.mode ?? '').trim().toUpperCase()
    if (mode !== 'SUCCESS' && mode !== 'REFUNDING') invalid('REFUND_MODE_INVALID', '退款模式只能为 SUCCESS 或 REFUNDING')
    db.prepare('UPDATE store_config SET refund_mode = ? WHERE id = 1').run(mode)
    return { refundMode: mode }
  }

  function setDeposit(input = {}) {
    const amount = cents(input.amount, 'AMOUNT_INVALID', '押金应为 0 至 999999.99，最多两位小数')
    if (amount <= 0) invalid('AMOUNT_INVALID', '预约押金必须大于零')
    db.prepare('UPDATE store_config SET deposit_cents = ? WHERE id = 1').run(amount)
    core.audit('admin01', 'DEPOSIT_CONFIG', '1', null, amount, null)
    return { depositAmount: (amount / 100).toFixed(2) }
  }

  function reset() {
    // 重置演示数据，但保留已登录会话（避免重置后被踢回登录页）
    const sessions = db.prepare('SELECT * FROM session_token').all()
    clock.reset()
    const t = now()
    resetDatabase(db, t)
    const keep = db.prepare('INSERT OR IGNORE INTO session_token(token, user_id, role, expires_at) VALUES (?,?,?,?)')
    for (const s of sessions) keep.run(s.token, s.user_id, s.role, s.expires_at)
    return { reset: true, serverTime: iso(t) }
  }

  return { setClock, currentTime, openStore, closeStore, openSession, closeSession, pauseTable, setRefundMode, setDeposit, reset }
}

import { randomUUID } from 'node:crypto'
import { tx } from './db.js'
import { conflict, invalid, notFound, forbidden } from './errors.js'
import { POLICY } from './policy.js'
import { hhmm, iso, mmdd, remainingSeconds, MINUTE_MS } from './time.js'
import { ticketView } from './views.js'
import { BOOKING_SELECT } from './core.js'

/**
 * 预约核心算法（顾客端）
 *
 * 状态机：
 *   WAIT_PAY ──支付成功且校验全过──▶ ACTIVE ──验券──▶ FULFILLED（押金退回）
 *      │                              ├─有效期内取消──▶ CANCELLED（押金退回）
 *      ├─15 分钟未支付──▶ PAY_CLOSED   └─到期未到──▶ TIMED_OUT（押金扣除，可申诉）
 *      └─支付时校验失败（被抢/超时/暂停/收班/重复有效预约）──▶ PAY_CONFLICT（押金全额退回）
 */
export function createBookingService({ db, clock, core }) {
  const now = () => clock.now()

  const customer = (id) => db.prepare('SELECT * FROM customer WHERE id = ?').get(id) ?? null
  const latestAppeal = (bookingId) =>
    db.prepare('SELECT * FROM booking_appeal WHERE booking_id = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(bookingId) ?? null
  const viewOf = (row, t) => ticketView(row, t, latestAppeal(row.id))
  const viewById = (id, t) => viewOf(core.bookingRow(id), t)

  function own(actor, id) {
    const row = core.bookingRow(id)
    if (!row || row.customer_id !== actor) notFound('BOOKING_NOT_FOUND', '预约不存在')
    return row
  }

  const ticketNoOf = (row) => `${mmdd(row.business_date)}-${row.table_code}`

  /* ------------------------------ 创建预约（待支付，不占台） ------------------------------ */
  function create(actor, input) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const me = customer(actor)
      if (!me) forbidden('FORBIDDEN', '仅顾客账号可预约')
      const tableId = typeof input?.tableId === 'string' ? input.tableId.trim() : ''
      if (!tableId) invalid('TABLE_REQUIRED', '请选择球台')
      if (input?.name != null && typeof input.name !== 'string') invalid('NAME_INVALID', '微信名格式有误')
      // 未授权手机号拿不到验券尾号，不能下单
      if (!me.phone_authorized || !me.phone) invalid('PHONE_NOT_AUTHORIZED', '请先授权微信手机号')

      const table = db.prepare('SELECT * FROM billiard_table WHERE id = ? OR code = ?').get(tableId, tableId)
      if (!table) notFound('TABLE_NOT_FOUND', '球台不存在')

      const day = core.currentDay()
      if (!core.dayAccepts(day, t)) conflict('BUSINESS_DAY_NOT_OPEN', '门店未营业，暂不可预约')
      if (!table.enabled) conflict('TABLE_NOT_AVAILABLE', '该球台暂不开放')
      if (table.reservation_paused) conflict('TABLE_RESERVATION_PAUSED', '该球台暂停预约')
      const occ = core.occupancy(table.id)
      if (occ) conflict('TABLE_NOT_AVAILABLE', occ.kind === 'BOOKING' ? '该球台已被预约' : '该球台正在使用中')

      const active = db.prepare("SELECT id FROM booking WHERE customer_id = ? AND status = 'ACTIVE'").get(actor)
      if (active) conflict('USER_HAS_ACTIVE_BOOKING', '你已有一笔有效预约', { activeBookingId: active.id })

      const contact = input?.name == null || input.name.trim() === '' ? me.nickname : input.name.trim()
      if (contact.length > 64) invalid('NAME_INVALID', '微信名最多 64 个字')

      const deposit = core.depositCents()
      const id = randomUUID()
      const payNo = 'PAY' + randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase()
      // 待支付最长 15 分钟，且不超过当日 24:00
      const payDeadline = core.capToDayEnd(t + POLICY.PAY_MINUTES * MINUTE_MS, t)
      db.prepare(`INSERT INTO booking(id, business_day_id, table_id, customer_id, name, status, created_at, pay_deadline, expires_at, deposit_cents)
                  VALUES (?,?,?,?,?,'WAIT_PAY',?,?,NULL,?)`)
        .run(id, day.id, table.id, actor, contact, t, payDeadline, deposit)
      db.prepare("INSERT INTO payment_order(payment_no, booking_id, amount_cents, status, paid_at) VALUES (?,?,?,'PENDING',NULL)")
        .run(payNo, id, deposit)
      core.audit(actor, 'BOOKING_CREATED', id, null, table.code, null)
      return viewById(id, t)
    })
  }

  /* ------------------------------ 支付成功（模拟网关回调） ------------------------------ */
  function paySuccess(actor, paymentNo) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const pay = db.prepare('SELECT * FROM payment_order WHERE payment_no = ?').get(paymentNo)
      if (!pay) notFound('PAYMENT_NOT_FOUND', '支付单不存在')
      let b = core.bookingRow(pay.booking_id)
      if (!b || b.customer_id !== actor) notFound('PAYMENT_NOT_FOUND', '支付单不存在')

      // 幂等：已成立 / 已冲突 / 已关闭后重复回调，直接返回当前结果，不会重复退款
      if (b.status !== 'WAIT_PAY' && b.status !== 'PAY_CLOSED') return viewOf(b, t)

      let paidAt = pay.paid_at
      if (paidAt == null) {
        paidAt = t
        db.prepare("UPDATE payment_order SET status = 'SUCCESS', paid_at = ? WHERE payment_no = ? AND paid_at IS NULL").run(paidAt, paymentNo)
      }
      b = core.bookingRow(b.id)

      /* 预约是否成立：先判定所有失败原因，再决定占台或全额退款 */
      const table = db.prepare('SELECT * FROM billiard_table WHERE id = ?').get(b.table_id)
      const occ = core.occupancy(b.table_id)
      const day = core.dayById(b.business_day_id)
      const current = core.currentDay()
      let reason = null
      if (b.status === 'PAY_CLOSED' || paidAt > b.pay_deadline) reason = 'PAY_TIMEOUT'
      else if (!day || !current || day.id !== current.id || !core.dayAccepts(day, t)) reason = 'STORE_CLOSED'
      else if (occ) reason = occ.kind === 'BOOKING' ? 'TABLE_RESERVED' : 'TABLE_IN_USE'
      else if (table.reservation_paused) reason = 'TABLE_PAUSED'
      else if (!table.enabled) reason = 'TABLE_CLOSED'
      else if (db.prepare("SELECT id FROM booking WHERE customer_id = ? AND status = 'ACTIVE'").get(actor)) reason = 'DUPLICATE_ACTIVE'

      if (reason) {
        db.prepare("UPDATE booking SET status = 'PAY_CONFLICT', conflict_reason = ? WHERE id = ? AND status IN ('WAIT_PAY','PAY_CLOSED')")
          .run(reason, b.id)
        core.refund(core.bookingRow(b.id), 'PAY_CONFLICT', 'system')
        core.audit(actor, 'PAY_CONFLICT', b.id, null, reason, null)
        return viewById(b.id, t)
      }

      // 保留截止 = 支付成功 + 30 分钟，且不超过当日 24:00（23:50 成立 → 24:00）
      const expiresAt = core.capToDayEnd(paidAt + POLICY.HOLD_MINUTES * MINUTE_MS, t)
      core.take(table.id, 'BOOKING', b.id)
      const changed = db.prepare("UPDATE booking SET status = 'ACTIVE', expires_at = ? WHERE id = ? AND status IN ('WAIT_PAY','PAY_CLOSED')")
        .run(expiresAt, b.id).changes
      if (changed !== 1) conflict('VERSION_CONFLICT', '预约状态已变更，请刷新')
      core.audit(actor, 'BOOKING_ACTIVE', b.id, null, hhmm(expiresAt), null)
      return viewById(b.id, t)
    })
  }

  /* ------------------------------ 收银台「取消支付」 ------------------------------ */
  function cancelPayment(actor, paymentNo) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const pay = db.prepare('SELECT * FROM payment_order WHERE payment_no = ?').get(paymentNo)
      if (!pay) notFound('PAYMENT_NOT_FOUND', '支付单不存在')
      const b = core.bookingRow(pay.booking_id)
      if (!b || b.customer_id !== actor) notFound('PAYMENT_NOT_FOUND', '支付单不存在')
      if (b.status === 'ACTIVE' || b.status === 'FULFILLED' || b.status === 'FULFILLED_LATE') {
        conflict('BOOKING_ALREADY_PAID', '预约已成立，如需取消请使用「取消预约」')
      }
      if (b.status === 'WAIT_PAY') {
        db.prepare("UPDATE booking SET status = 'PAY_CLOSED' WHERE id = ? AND status = 'WAIT_PAY'").run(b.id)
        db.prepare("UPDATE payment_order SET status = 'CLOSED' WHERE booking_id = ? AND status = 'PENDING'").run(b.id)
        core.audit(actor, 'PAY_CANCELLED', b.id, null, null, '用户在收银台取消支付')
      }
      return viewById(b.id, t)
    })
  }

  /* ------------------------------ 取消预约（有效期内，押金原路退回） ------------------------------ */
  function cancel(actor, bookingId) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const b = own(actor, bookingId)
      if (b.status === 'CANCELLED') return viewOf(b, t)
      if (b.status === 'TIMED_OUT' || (b.status === 'ACTIVE' && t >= b.expires_at)) {
        conflict('BOOKING_EXPIRED', '预约已超过保留时间，无法取消')
      }
      if (b.status !== 'ACTIVE') conflict('BOOKING_NOT_CANCELLABLE', '当前预约不可取消')
      const changed = db.prepare("UPDATE booking SET status = 'CANCELLED', cancelled_at = ? WHERE id = ? AND status = 'ACTIVE'").run(t, b.id).changes
      if (changed !== 1) conflict('VERSION_CONFLICT', '预约状态已变更，请刷新')
      core.release(b.table_id, b.id)
      core.refund(core.bookingRow(b.id), 'CANCELLED', actor)
      core.audit(actor, 'BOOKING_CANCELLED', b.id, null, null, null)
      return viewById(b.id, t)
    })
  }

  /* ------------------------------ 查询 ------------------------------ */
  function detail(actor, bookingId) {
    const t = now()
    core.expireDue(t)
    return viewOf(own(actor, bookingId), t)
  }

  function activeRow(actor) {
    return db.prepare(BOOKING_SELECT + " WHERE b.customer_id = ? AND b.status = 'ACTIVE'").get(actor) ?? null
  }

  function activeSummary(actor, t) {
    const row = activeRow(actor)
    if (!row) return null
    const remaining = remainingSeconds(row.expires_at, t)
    return {
      bookingId: row.id,
      ticketNo: ticketNoOf(row),
      tableId: row.table_id,
      tableCode: row.table_code,
      typeLabel: viewOf(row, t).typeLabel,
      expiresAt: iso(row.expires_at),
      arriveBy: hhmm(row.expires_at),
      remainingSeconds: remaining,
      depositAmount: viewOf(row, t).depositAmount
    }
  }

  const TABS = {
    ALL: ['ACTIVE', 'FULFILLED', 'FULFILLED_LATE', 'CANCELLED', 'TIMED_OUT', 'PAY_CONFLICT'],
    ACTIVE: ['ACTIVE'],
    FULFILLED: ['FULFILLED', 'FULFILLED_LATE'],
    CANCELLED: ['CANCELLED'],
    TIMED_OUT: ['TIMED_OUT'],
    PAY_CONFLICT: ['PAY_CONFLICT']
  }

  /** 我的票根 / 我的预约列表（付费后的票根，不含待支付与未支付关闭的单） */
  function list(actor, query = {}) {
    const t = now()
    core.expireDue(t)
    const tab = String(query.tab ?? 'ALL').trim().toUpperCase() || 'ALL'
    const statuses = TABS[tab]
    if (!statuses) invalid('TAB_INVALID', '不支持的筛选条件')
    const page = query.page == null || query.page === '' ? 1 : Number(query.page)
    const size = query.size == null || query.size === '' ? 20 : Number(query.size)
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(size) || size < 1 || size > 100) invalid('INVALID_PAGE', '分页参数有误')
    const marks = statuses.map(() => '?').join(',')
    const total = db.prepare(`SELECT COUNT(*) AS n FROM booking WHERE customer_id = ? AND status IN (${marks})`).get(actor, ...statuses).n
    const rows = db.prepare(BOOKING_SELECT + ` WHERE b.customer_id = ? AND b.status IN (${marks}) ORDER BY b.created_at DESC, b.id DESC LIMIT ? OFFSET ?`)
      .all(actor, ...statuses, size, (page - 1) * size)
    return { items: rows.map((r) => viewOf(r, t)), total, page, size, tab, serverTime: iso(t) }
  }

  /* ------------------------------ 到店验券（吧台按尾号匹配，dev 模拟） ------------------------------ */
  function fulfillRow(b, actor, { late = false } = {}) {
    const t = now()
    if (b.status === 'FULFILLED' || b.status === 'FULFILLED_LATE') return viewById(b.id, t)
    if (!late) {
      if (b.status === 'TIMED_OUT' || (b.status === 'ACTIVE' && t >= b.expires_at)) {
        conflict('BOOKING_EXPIRED', '预约已超过保留时间，无法验券')
      }
      if (b.status !== 'ACTIVE') conflict('BOOKING_NOT_FULFILLABLE', '当前预约不可验券')
      const changed = db.prepare("UPDATE booking SET status = 'FULFILLED', fulfilled_at = ? WHERE id = ? AND status = 'ACTIVE'").run(t, b.id).changes
      if (changed !== 1) conflict('VERSION_CONFLICT', '预约状态已变更，请刷新')
      core.release(b.table_id, b.id)
      core.refund(core.bookingRow(b.id), 'FULFILLED', actor)
      core.audit(actor, 'FULFILLED', b.id, null, null, '到店验券')
    } else {
      if (b.status !== 'TIMED_OUT') conflict('BOOKING_NOT_FULFILLABLE', '仅超时预约可迟到通融开台')
      db.prepare("UPDATE booking SET status = 'FULFILLED_LATE', fulfilled_at = ?, deposit_revenue_cents = deposit_cents WHERE id = ? AND status = 'TIMED_OUT'")
        .run(t, b.id)
      core.audit(actor, 'FULFILLED_LATE', b.id, null, null, '迟到通融开台，押金扣留')
    }
    return viewById(b.id, t)
  }

  /** 吧台凭手机号后四位验券；同尾号多笔时要求指定球台 */
  function verifyByTail(input, actor = 'staff') {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const tail = String(input?.tail ?? '').trim()
      if (!/^[0-9]{4}$/.test(tail)) invalid('TAIL_INVALID', '请输入手机号后四位')
      const tableCode = input?.tableCode == null ? null : String(input.tableCode).trim()
      const late = !!input?.late
      // 正常验券只匹配待到店(ACTIVE)；迟到通融只匹配已超时(TIMED_OUT)
      const statuses = late ? ['TIMED_OUT'] : ['ACTIVE']
      const marks = statuses.map(() => '?').join(',')
      const rows = db.prepare(BOOKING_SELECT + ` WHERE b.status IN (${marks})`).all(...statuses)
        .filter((r) => (r.phone || '').endsWith(tail) && (!tableCode || r.table_code === tableCode))
      if (rows.length === 0) notFound('BOOKING_NOT_FOUND', `未找到尾号 ${tail} 的待到店预约`)
      if (rows.length > 1) {
        conflict('AMBIGUOUS_BOOKING', '该尾号有多笔待到店预约，请指定球台', {
          candidates: rows.map((r) => ({ bookingId: r.id, tableCode: r.table_code, ticketNo: ticketNoOf(r), name: r.name }))
        })
      }
      return fulfillRow(rows[0], actor, { late: !!input?.late })
    })
  }

  function verifyByBooking(bookingId, input = {}, actor = 'staff') {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const b = core.bookingRow(bookingId)
      if (!b) notFound('BOOKING_NOT_FOUND', '预约不存在')
      return fulfillRow(b, actor, { late: !!input.late })
    })
  }

  return {
    create, paySuccess, cancelPayment, cancel, detail, activeRow, activeSummary, list,
    verifyByTail, verifyByBooking, ticketNoOf, latestAppeal
  }
}

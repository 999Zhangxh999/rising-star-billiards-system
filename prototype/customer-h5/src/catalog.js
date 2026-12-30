import { forbidden, notFound, yuan } from './errors.js'
import { POLICY, tableType } from './policy.js'
import { hhmm, iso, localDate, monthDayLabel, remainingSeconds, durationLabel } from './time.js'
import { BOOKING_SELECT } from './core.js'
import { profileView } from './auth.js'
import { ticketView } from './views.js'

/**
 * 首页 / 门店 / 2.5D 选台地图 / 球台详情 的查询视图
 *
 * 球台展示状态由「当前事实」实时推导（不落库）：
 *   未开放(enabled=0)                       → CLOSED 暂不可约
 *   被现场开台占用(session)                  → OCCUPIED 已占用
 *   被预约占用(booking)：是我的              → HELD 已保留
 *                        是别人的            → RESERVED 已预约
 *   暂停预约(reservation_paused)             → PAUSED 暂停预约（已有预约仍保留）
 *   门店未营业 / 不在当日                    → CLOSED 暂不可约
 *   其余                                     → FREE 可预约
 * canReserve 还要叠加个人条件：已授权手机号、当前没有别的有效预约。
 */
export function createCatalogService({ db, clock, core }) {
  const now = () => clock.now()
  const customerRow = (actor) => db.prepare('SELECT * FROM customer WHERE id = ?').get(actor) ?? null

  function storeView(t) {
    const accepting = core.accepting(t)
    const depositCents = core.depositCents()
    return {
      name: POLICY.STORE_NAME,
      status: accepting ? 'OPEN' : 'CLOSED',
      statusText: accepting ? '营业中' : '休息中',
      accepting,
      depositAmount: yuan(depositCents),
      holdMinutes: POLICY.HOLD_MINUTES,
      payMinutes: POLICY.PAY_MINUTES,
      address: null,
      phone: null,
      hours: null,
      contactNote: POLICY.STORE_CONTACT_NOTE
    }
  }

  function activeRow(actor) {
    return db.prepare(BOOKING_SELECT + " WHERE b.customer_id = ? AND b.status = 'ACTIVE'").get(actor) ?? null
  }

  function activeSummary(actor, t) {
    const row = activeRow(actor)
    if (!row) return null
    const v = ticketView(row, t, null)
    return {
      bookingId: row.id,
      ticketNo: v.ticketNo,
      tableId: row.table_id,
      tableCode: row.table_code,
      typeLabel: v.typeLabel,
      ballKind: v.ballKind,
      expiresAt: v.expiresAt,
      arriveBy: v.arriveBy,
      remainingSeconds: remainingSeconds(row.expires_at, t),
      remainingLabel: durationLabel(remainingSeconds(row.expires_at, t)),
      depositAmount: v.depositAmount
    }
  }

  function tableItem(row, actor, ctx) {
    const { t, accepting, me, myActiveId } = ctx
    const type = tableType(row.type_code)
    const occ = core.occupancy(row.id)
    let state
    let booking = null
    let session = null
    if (!row.enabled) state = 'CLOSED'
    else if (occ && occ.kind !== 'BOOKING') {
      state = 'OCCUPIED'
      session = db.prepare('SELECT * FROM consumption_order WHERE id = ?').get(occ.ref_id) ?? null
    } else if (occ && occ.kind === 'BOOKING') {
      booking = core.bookingRow(occ.ref_id)
      state = booking && booking.customer_id === actor ? 'HELD' : 'RESERVED'
    } else if (row.reservation_paused) state = 'PAUSED'
    else if (!accepting) state = 'CLOSED'
    else state = 'FREE'

    let canReserve = false
    let blockReason = null
    if (state === 'FREE') {
      if (!accepting) blockReason = 'STORE_CLOSED'
      else if (!me.phone_authorized) blockReason = 'PHONE_NOT_AUTHORIZED'
      else if (myActiveId) blockReason = 'HAS_ACTIVE_BOOKING'
      else canReserve = true
    } else if (state === 'CLOSED') blockReason = row.enabled ? 'STORE_CLOSED' : 'TABLE_CLOSED'
    else if (state === 'OCCUPIED') blockReason = 'TABLE_IN_USE'
    else if (state === 'RESERVED') blockReason = 'TABLE_RESERVED'
    else if (state === 'PAUSED') blockReason = 'TABLE_PAUSED'
    else if (state === 'HELD') blockReason = 'MY_ACTIVE_BOOKING'

    // 球台详情页点击后的动作
    let action = 'NONE'
    if (state === 'FREE' && canReserve) action = 'RESERVE'
    else if (state === 'FREE' && blockReason === 'PHONE_NOT_AUTHORIZED') action = 'AUTHORIZE_PHONE'
    else if (state === 'FREE' && blockReason === 'HAS_ACTIVE_BOOKING') action = 'VIEW_ACTIVE'
    else if (state === 'HELD') action = 'VIEW_TICKET'

    const item = {
      id: row.id,
      code: row.code,
      typeCode: row.type_code,
      typeLabel: type.label,
      ballKind: type.ballKind,
      mapX: row.map_x,
      mapY: row.map_y,
      enabled: !!row.enabled,
      reservationPaused: !!row.reservation_paused,
      state,
      stateText: POLICY.TABLE_STATE_TEXT[state],
      canReserve,
      blockReason,
      action,
      reserverName: booking ? booking.name : null,
      expiresAt: booking && state === 'RESERVED' ? (booking.expires_at == null ? null : iso(booking.expires_at)) : null,
      arriveBy: booking && state === 'RESERVED' && booking.expires_at != null ? hhmm(booking.expires_at) : null,
      remainingSeconds: booking && state === 'RESERVED' ? remainingSeconds(booking.expires_at, t) : null,
      occupiedSinceLabel: session ? hhmm(session.started_at) : null,
      occupiedUntilLabel: session && session.planned_end_at != null ? hhmm(session.planned_end_at) : null
    }
    return item
  }

  function context(actor, t) {
    const me = customerRow(actor)
    if (!me) forbidden('FORBIDDEN', '仅顾客账号可访问')
    const accepting = core.accepting(t)
    const active = activeRow(actor)
    return { t, accepting, me, myActiveId: active ? active.id : null }
  }

  function home(actor) {
    const t = now()
    core.expireDue(t)
    const ctx = context(actor, t)
    return {
      store: storeView(t),
      user: profileView(ctx.me),
      active: activeSummary(actor, t),
      notice: POLICY.NOTICES,
      bookingRules: POLICY.BOOKING_RULES,
      queueCount: queueCount(t),
      serverTime: iso(t)
    }
  }

  /** 首页「预约 N 组」：当前待到店的预约组数 + 使用中球台组数 */
  function queueCount(t) {
    const active = db.prepare("SELECT COUNT(*) AS n FROM booking WHERE status = 'ACTIVE' AND expires_at > ?").get(t).n
    const inUse = db.prepare("SELECT COUNT(*) AS n FROM table_occupancy WHERE kind <> 'BOOKING'").get().n
    return active + inUse
  }

  function store(actor) {
    const t = now()
    core.expireDue(t)
    return {
      store: storeView(t),
      notice: POLICY.NOTICES,
      bookingRules: POLICY.BOOKING_RULES,
      serverTime: iso(t)
    }
  }

  function map(actor) {
    const t = now()
    core.expireDue(t)
    const ctx = context(actor, t)
    const rows = db.prepare('SELECT * FROM billiard_table ORDER BY code').all()
    const items = rows.map((r) => tableItem(r, actor, ctx))
    return {
      businessDate: localDate(t),
      dateLabel: monthDayLabel(localDate(t)),
      accepting: ctx.accepting,
      store: storeView(t),
      myActive: activeSummary(actor, t),
      canReserve: !!(ctx.accepting && ctx.me.phone_authorized && !ctx.myActiveId),
      tables: items,
      serverTime: iso(t)
    }
  }

  function tableDetail(actor, idOrCode) {
    const t = now()
    core.expireDue(t)
    const ctx = context(actor, t)
    const key = String(idOrCode ?? '').trim()
    const row = db.prepare('SELECT * FROM billiard_table WHERE id = ? OR code = ?').get(key, key)
    if (!row) notFound('TABLE_NOT_FOUND', '球台不存在')
    return {
      ...tableItem(row, actor, ctx),
      depositAmount: yuan(core.depositCents()),
      holdMinutes: POLICY.HOLD_MINUTES,
      payMinutes: POLICY.PAY_MINUTES,
      accepting: ctx.accepting,
      myActive: activeSummary(actor, t),
      bookingRules: POLICY.BOOKING_RULES,
      serverTime: iso(t)
    }
  }

  return { home, store, map, tableDetail, storeView, activeSummary, activeRow, queueCount }
}

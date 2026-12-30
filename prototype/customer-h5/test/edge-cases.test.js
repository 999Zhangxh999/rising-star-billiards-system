import test from 'node:test'
import assert from 'node:assert/strict'
import { startApp, ok, at, TODAY, closeAll } from './helpers.js'
import { iso, localDate } from '../src/time.js'

const PHONE = { '1234': '13800008629', '5678': '13900004102' }

async function user(app, code, { authorize = true } = {}) {
  const a = await app.login(code)
  if (authorize && a.user.phoneAuthorized === false) await a.post('/api/v1/customer/phone/authorize', { code: PHONE[code] })
  return a
}

async function book(app, api, table) {
  const created = ok(await api.post('/api/v1/customer/reservations', { tableId: table, name: api.user.nickname }))
  return created
}

async function bookAndPay(app, api, table) {
  const created = await book(app, api, table)
  return ok(await api.post(`/api/v1/dev/payments/${created.paymentNo}/simulate-success`))
}

test.after(closeAll)

test('门店未营业：次日未打卡时不可预约，空闲台显示「暂不可约」', async () => {
  const { login, clockTo } = await startApp('19:00')
  clockTo('10:00', 24 * 3600) // 第二天 10:00，营业日还是前一天（已过 24:00）→ 未开班
  const a = await user({ login }, '1234') // 令牌按服务端时间 30 分钟过期，跨天需重新登录
  const home = ok(await a.get('/api/v1/customer/home'))
  assert.equal(home.store.statusText, '休息中')
  assert.equal(home.store.accepting, false)
  const map = ok(await a.get('/api/v1/customer/map'))
  const t = map.tables.find((x) => x.code === '03')
  assert.equal(t.state, 'CLOSED')
  assert.equal(t.stateText, '暂不可约')
  assert.equal(t.canReserve, false)
  assert.equal(t.blockReason, 'STORE_CLOSED')
  const res = await a.post('/api/v1/customer/reservations', { tableId: '03' })
  assert.equal(res.status, 409)
  assert.equal(res.code, 'BUSINESS_DAY_NOT_OPEN')
})

test('收班：有有效预约或使用中球台不能收班；收班后待支付单关闭，再开班恢复', async () => {
  const { login, call, clockTo } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const ops = await login('9012')

  // 有使用中球台 + 有效预约 → 不能收班
  const blocked = await a.post('/api/v1/dev/store/close')
  assert.equal(blocked.status, 409)
  assert.ok(['ACTIVE_RESERVATION_EXISTS', 'TABLE_IN_USE'].includes(blocked.code))

  // 清空：其他顾客取消有效预约，吧台关台
  for (const code of ['5678', '9012', '5566']) {
    const u = await login(code)
    const act = ok(await u.get('/api/v1/customer/reservations/active')).booking
    if (act) ok(await u.post(`/api/v1/customer/reservations/${act.bookingId}/cancel`))
  }
  for (const code of ['01', '02', '05', '07', '11']) ok(await a.post(`/api/v1/dev/staff/sessions/${code}/close`))

  // 留一笔待支付单：收班时会自动关闭
  const pending = await book(null, a, '06')
  const closed = ok(await a.post('/api/v1/dev/store/close'))
  assert.equal(closed.closedPending, 1)
  const pendingAfter = ok(await a.get(`/api/v1/customer/reservations/${pending.bookingId}`))
  assert.equal(pendingAfter.status, 'PAY_CLOSED')
  // 收班后再支付 → 未订到台，押金退回
  const late = ok(await a.post(`/api/v1/dev/payments/${pending.paymentNo}/simulate-success`))
  assert.equal(late.status, 'PAY_CONFLICT')
  assert.equal(late.conflictReason, 'PAY_TIMEOUT')
  assert.equal(late.depositState, 'REFUNDED')
  // 收班后不能预约
  const denied = await a.post('/api/v1/customer/reservations', { tableId: '03' })
  assert.equal(denied.code, 'BUSINESS_DAY_NOT_OPEN')
  // 重新开班后可以预约
  const opened = ok(await a.post('/api/v1/dev/store/open'))
  assert.equal(opened.alreadyOpen, false)
  ok(await a.post('/api/v1/customer/reservations', { tableId: '03' }))
})

test('待支付 15 分钟：19:14:59 支付仍成立；倒计时随服务端时间减少', async () => {
  const { login, clockTo } = await startApp('19:00')
  const a = await user({ login }, '1234')

  const first = await book({ login }, a, '03')
  assert.equal(first.payRemainingLabel, '15:00')
  clockTo('19:14', 59)
  const paid = ok(await a.post(`/api/v1/dev/payments/${first.paymentNo}/simulate-success`))
  assert.equal(paid.status, 'ACTIVE')
  assert.equal(paid.expiresAt, `${TODAY}T19:44:59+08:00`)
  // 倒计时按服务端时间：拨到 19:30:05 后剩 14:55（支付确认时刻带毫秒，故留 5 秒余量；令牌 19:30 过期，需重新登录）
  clockTo('19:30', 5)
  const a2 = await login('1234')
  const mid = ok(await a2.get(`/api/v1/customer/reservations/${first.bookingId}`))
  assert.ok([894, 895].includes(mid.remainingSeconds), '剩余应在 14:54-14:55 之间，实际 ' + mid.remainingLabel)
  assert.ok(['14:54', '14:55'].includes(mid.remainingLabel))
})

test('待支付超时关闭 → 之后再支付：未订到台（PAY_CONFLICT / PAY_TIMEOUT），押金原路退回', async () => {
  const { login, clockTo, app } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const created = await book({ login }, a, '03')
  clockTo('19:15', 1) // 刚过 pay_deadline（下单时刻带毫秒，晚 1 秒确保过期）
  const closed = ok(await a.get(`/api/v1/customer/reservations/${created.bookingId}`))
  assert.equal(closed.status, 'PAY_CLOSED')
  assert.equal(closed.statusText, '支付已关闭')
  assert.equal(closed.depositState, 'UNPAID')
  assert.equal(closed.depositStateText, '未支付')
  assert.equal(closed.canPay, false)
  // 支付晚到
  const result = ok(await a.post(`/api/v1/dev/payments/${created.paymentNo}/simulate-success`))
  assert.equal(result.status, 'PAY_CONFLICT')
  assert.equal(result.statusText, '未订到台')
  assert.equal(result.conflictReason, 'PAY_TIMEOUT')
  assert.equal(result.conflictText, '支付超时，本次预约未成立')
  assert.equal(result.refundStatus, 'SUCCESS')
  assert.equal(result.depositState, 'REFUNDED')
  assert.equal(result.depositStateText, '押金已退回')
  // 球台没有被占用
  const map = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map.tables.find((t) => t.code === '03').state, 'FREE')
  // 再次回调幂等：状态与退款都不变
  const again = ok(await a.post(`/api/v1/dev/payments/${created.paymentNo}/simulate-success`))
  assert.equal(again.status, 'PAY_CONFLICT')
  const refunds = app.db.prepare('SELECT COUNT(*) AS n FROM refund_order WHERE booking_id = ?').get(created.bookingId).n
  assert.equal(refunds, 1)
})

test('23:50 支付：保留到当日 24:00（剩 10:00），到 00:00 自动超时并扣留押金', async () => {
  const { login, clockTo, advance } = await startApp('19:00')
  clockTo('23:50')
  const a = await user({ login }, '1234')
  const created = await book({ login }, a, '06')
  assert.equal(created.payDeadline, `${nextDay()}T00:00:00+08:00`)
  assert.equal(created.payRemainingLabel, '10:00')
  const paid = ok(await a.post(`/api/v1/dev/payments/${created.paymentNo}/simulate-success`))
  assert.equal(paid.status, 'ACTIVE')
  assert.equal(paid.expiresAt, `${nextDay()}T00:00:00+08:00`)
  assert.equal(paid.remainingSeconds, 600)
  assert.equal(paid.remainingLabel, '10:00')
  assert.equal(paid.arriveBy, '00:00')
  // 23:59:59 仍在保留期
  clockTo('23:59', 59)
  const before = ok(await a.get(`/api/v1/customer/reservations/${paid.bookingId}`))
  assert.equal(before.status, 'ACTIVE')
  assert.equal(before.remainingSeconds, 1)
  assert.equal(before.remainingLabel, '00:01')
  // 到 24:00 → 超时，球台释放，押金扣除（快进 2 秒 → 次日 00:00:01）
  advance(2)
  const after = ok(await a.get(`/api/v1/customer/reservations/${paid.bookingId}`))
  assert.equal(after.status, 'TIMED_OUT')
  assert.equal(after.statusText, '已超时')
  assert.equal(after.depositState, 'FORFEITED')
  assert.equal(after.depositStateText, '押金已扣除')
  assert.equal(after.canAppeal, true)
  assert.equal(after.canCancel, false)
  const map = ok(await a.get('/api/v1/customer/map'))
  const t06 = map.tables.find((t) => t.code === '06')
  assert.equal(t06.state, 'CLOSED') // 已过 24:00 且次日未开班：球台空闲但暂不可约
  assert.equal(t06.blockReason, 'STORE_CLOSED')
})

function nextDay() {
  return localDate(at('12:00') + 24 * 3600 * 1000)
}

test('抢付：两人同时待支付，先支付者成立，后支付者未订到台并全额退款', async () => {
  const { login, app } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const c = await user({ login }, '5678') // 5678 预置的 04 预约先取消
  const cActive = ok(await c.get('/api/v1/customer/reservations/active')).booking
  ok(await c.post(`/api/v1/customer/reservations/${cActive.bookingId}/cancel`))

  const p1 = await book({ login }, a, '06')
  const p2 = await book({ login }, c, '06')
  assert.equal(p1.status, 'WAIT_PAY')
  assert.equal(p2.status, 'WAIT_PAY')
  const paid1 = ok(await a.post(`/api/v1/dev/payments/${p1.paymentNo}/simulate-success`))
  assert.equal(paid1.status, 'ACTIVE')
  const paid2 = ok(await c.post(`/api/v1/dev/payments/${p2.paymentNo}/simulate-success`))
  assert.equal(paid2.status, 'PAY_CONFLICT')
  assert.equal(paid2.conflictReason, 'TABLE_RESERVED')
  assert.equal(paid2.conflictText, '该球台刚刚已被其他顾客预约')
  assert.equal(paid2.refundStatus, 'SUCCESS')
  assert.equal(paid2.depositState, 'REFUNDED')
  // 两个视角看 06：小林 HELD，阿远 RESERVED(小林)
  const mapA = ok(await a.get('/api/v1/customer/map'))
  assert.equal(mapA.tables.find((t) => t.code === '06').state, 'HELD')
  const mapC = ok(await c.get('/api/v1/customer/map'))
  const seen = mapC.tables.find((t) => t.code === '06')
  assert.equal(seen.state, 'RESERVED')
  assert.equal(seen.reserverName, '小林')
  // 退款只发生一次
  const refunds = app.db.prepare('SELECT COUNT(*) AS n FROM refund_order WHERE booking_id = ?').get(p2.bookingId).n
  assert.equal(refunds, 1)
  // 阿远重新再约同一台：已被占用
  const retry = await c.post('/api/v1/customer/reservations', { tableId: '06' })
  assert.equal(retry.code, 'TABLE_NOT_AVAILABLE')
  assert.equal(retry.message, '该球台已被预约')
})

test('暂停预约：已有预约保留；暂停期间支付按冲突退款；现场开台也会造成冲突', async () => {
  const { login, clockTo } = await startApp('19:00')
  const a = await user({ login }, '1234')

  // 已有预约保留：5678 的 04 在暂停后仍为已预约，本人仍可验券/取消
  ok(await a.post('/api/v1/dev/staff/tables/04/pause'))
  const c = await user({ login }, '5678')
  assert.equal(ok(await c.get('/api/v1/customer/tables/04')).state, 'HELD')
  const map = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map.tables.find((t) => t.code === '04').state, 'RESERVED')
  // 暂停的台不能新约
  const paused = await a.post('/api/v1/customer/reservations', { tableId: '08' })
  assert.equal(paused.code, 'TABLE_RESERVATION_PAUSED')

  // 下单后暂停 → 支付冲突
  const p1 = await book({ login }, a, '06')
  ok(await a.post('/api/v1/dev/staff/tables/06/pause'))
  const conflict1 = ok(await a.post(`/api/v1/dev/payments/${p1.paymentNo}/simulate-success`))
  assert.equal(conflict1.status, 'PAY_CONFLICT')
  assert.equal(conflict1.conflictReason, 'TABLE_PAUSED')
  assert.equal(conflict1.depositState, 'REFUNDED')

  // 恢复后再约，但吧台直接开台 → 支付冲突 TABLE_IN_USE
  ok(await a.post('/api/v1/dev/staff/tables/06/resume'))
  const p2 = await book({ login }, a, '06')
  const session = ok(await a.post('/api/v1/dev/staff/sessions', { tableCode: '06', minutes: 60 }))
  assert.equal(session.tableCode, '06')
  const detail06 = ok(await a.get('/api/v1/customer/tables/06'))
  assert.equal(detail06.state, 'OCCUPIED')
  assert.equal(detail06.occupiedSinceLabel, '19:00')
  assert.equal(detail06.occupiedUntilLabel, '20:00')
  const conflict2 = ok(await a.post(`/api/v1/dev/payments/${p2.paymentNo}/simulate-success`))
  assert.equal(conflict2.status, 'PAY_CONFLICT')
  assert.equal(conflict2.conflictReason, 'TABLE_IN_USE')
  assert.equal(conflict2.depositState, 'REFUNDED')
  // 关台后空闲
  ok(await a.post('/api/v1/dev/staff/sessions/06/close'))
  assert.equal(ok(await a.get('/api/v1/customer/tables/06')).state, 'FREE')
})

test('同一顾客两笔待支付：先付的成立，后付的因重复有效预约转冲突退款', async () => {
  const { login } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const p1 = await book({ login }, a, '03')
  const p2 = await book({ login }, a, '06')
  const paid1 = ok(await a.post(`/api/v1/dev/payments/${p1.paymentNo}/simulate-success`))
  assert.equal(paid1.status, 'ACTIVE')
  const paid2 = ok(await a.post(`/api/v1/dev/payments/${p2.paymentNo}/simulate-success`))
  assert.equal(paid2.status, 'PAY_CONFLICT')
  assert.equal(paid2.conflictReason, 'DUPLICATE_ACTIVE')
  assert.equal(paid2.conflictText, '你已有一笔有效预约，本次未订到台')
  assert.equal(paid2.depositState, 'REFUNDED')
  // 06 没有被占用
  assert.equal(ok(await a.get('/api/v1/customer/tables/06')).state, 'FREE')
  assert.equal(ok(await a.get('/api/v1/customer/tables/03')).state, 'HELD')
})

test('收银台「取消支付」：关闭待支付单，不占台、不扣款；已成立后不能再取消支付', async () => {
  const { login } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const created = await book({ login }, a, '03')
  const cancelled = ok(await a.post(`/api/v1/customer/payments/${created.paymentNo}/cancel`))
  assert.equal(cancelled.status, 'PAY_CLOSED')
  assert.equal(cancelled.depositStateText, '未支付')
  assert.equal(ok(await a.get('/api/v1/customer/tables/03')).state, 'FREE')
  // 已关闭后再点支付 → 未订到台
  const late = ok(await a.post(`/api/v1/dev/payments/${created.paymentNo}/simulate-success`))
  assert.equal(late.status, 'PAY_CONFLICT')
  assert.equal(late.conflictReason, 'PAY_TIMEOUT')
  // 另起一笔并支付成功，再取消支付 → 409 引导去取消预约
  const second = await book({ login }, a, '06')
  ok(await a.post(`/api/v1/dev/payments/${second.paymentNo}/simulate-success`))
  const deny = await a.post(`/api/v1/customer/payments/${second.paymentNo}/cancel`)
  assert.equal(deny.status, 409)
  assert.equal(deny.code, 'BOOKING_ALREADY_PAID')
})

test('超时未到 → 申诉 → 门店受理补退押金；驳回则维持扣除', async () => {
  const { login, advance } = await startApp('19:00')
  let a = await user({ login }, '1234')
  const paid = await bookAndPay({ login }, a, '03')
  advance(30 * 60) // 19:30 → 到期
  a = await user({ login }, '1234') // 令牌 19:30 过期，重新登录
  const expired = ok(await a.get(`/api/v1/customer/reservations/${paid.bookingId}`))
  assert.equal(expired.status, 'TIMED_OUT')
  assert.equal(expired.depositState, 'FORFEITED')
  assert.equal(expired.appealReasons.join(','), 'OVERDUE_DISPUTE')
  // 过期后不能取消
  const cancel = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/cancel`)
  assert.equal(cancel.status, 409)
  assert.equal(cancel.code, 'BOOKING_EXPIRED')

  // 提交申诉
  const appeal = ok(await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE', description: '路上堵车，19:35 已到店' }))
  assert.equal(appeal.status, 'PENDING')
  assert.equal(appeal.statusText, '处理中')
  assert.equal(appeal.reasonText, '对超时扣款有异议')
  assert.equal(appeal.ticketNo, expired.ticketNo)
  const dup = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE' })
  assert.equal(dup.status, 409)
  assert.equal(dup.code, 'APPEAL_EXISTS')
  // 票根带出申诉状态，且暂时不能再申诉
  const withAppeal = ok(await a.get(`/api/v1/customer/reservations/${paid.bookingId}`))
  assert.equal(withAppeal.appeal.appealId, appeal.appealId)
  assert.equal(withAppeal.canAppeal, false)
  assert.equal(ok(await a.get('/api/v1/customer/appeals')).total, 1)

  // 门店受理 → 押金原路退回
  const accepted = ok(await a.post(`/api/v1/dev/staff/appeals/${appeal.appealId}/resolve`, { result: 'ACCEPTED', note: '核实 19:35 到店，退回押金' }))
  assert.equal(accepted.status, 'ACCEPTED')
  assert.equal(accepted.statusText, '已通过')
  const after = ok(await a.get(`/api/v1/customer/reservations/${paid.bookingId}`))
  assert.equal(after.status, 'TIMED_OUT')
  assert.equal(after.refundStatus, 'SUCCESS')
  assert.equal(after.depositState, 'REFUNDED')
  assert.equal(after.depositStateText, '押金已退回')
  assert.equal(after.appeal.status, 'ACCEPTED')
  // 不能重复处理
  const again = await a.post(`/api/v1/dev/staff/appeals/${appeal.appealId}/resolve`, { result: 'REJECTED' })
  assert.equal(again.status, 409)
  assert.equal(again.code, 'APPEAL_ALREADY_RESOLVED')

  // 第二位顾客：申诉被驳回，押金维持扣除
  const c = await user({ login }, '5678')
  const cPaid = await bookAndPay({ login }, c, '06')
  advance(30 * 60)
  const c2 = await user({ login }, '5678')
  const cAppeal = ok(await c2.post(`/api/v1/customer/reservations/${cPaid.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE' }))
  const rejected = ok(await c2.post(`/api/v1/dev/staff/appeals/${cAppeal.appealId}/resolve`, { result: 'REJECTED', note: '超过保留时间 20 分钟，未到店' }))
  assert.equal(rejected.status, 'REJECTED')
  assert.equal(rejected.statusText, '未通过')
  const cAfter = ok(await c2.get(`/api/v1/customer/reservations/${cPaid.bookingId}`))
  assert.equal(cAfter.depositState, 'FORFEITED')
  assert.equal(cAfter.refundStatus, null)
  assert.equal(cAfter.canAppeal, true) // 驳回后仍可在申诉期内重新提交
})

test('申诉校验：原因非法、不支持的原因、超过 7 天、描述过长', async () => {
  const { login, advance } = await startApp('19:00')
  const a0 = await user({ login }, '1234')
  // 有效期内不能申诉超时扣款
  const paid = await bookAndPay({ login }, a0, '03')
  let a = a0
  const notAllowed = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE' })
  assert.equal(notAllowed.status, 409)
  assert.equal(notAllowed.code, 'APPEAL_NOT_ALLOWED')
  const noRefund = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'REFUND_NOT_RECEIVED' })
  assert.equal(noRefund.code, 'APPEAL_NOT_ALLOWED')
  const badReason = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'WHATEVER' })
  assert.equal(badReason.status, 422)
  assert.equal(badReason.code, 'APPEAL_REASON_INVALID')
  // 超时后：描述过长（令牌过期后重新登录）
  advance(30 * 60)
  a = await user({ login }, '1234')
  const tooLong = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE', description: '字'.repeat(201) })
  assert.equal(tooLong.status, 422)
  assert.equal(tooLong.code, 'APPEAL_DESCRIPTION_TOO_LONG')
  // 超过 7 天申诉期
  advance(8 * 24 * 3600)
  a = await user({ login }, '1234')
  const late = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE' })
  assert.equal(late.status, 409)
  assert.equal(late.code, 'APPEAL_WINDOW_CLOSED')
})

test('退款进行中（REFUNDING）：票根显示「押金退回中」，可申请「退款未到账」，受理后到账', async () => {
  const { login } = await startApp('19:00')
  const a = await user({ login }, '1234')
  ok(await a.post('/api/v1/dev/refund-mode', { mode: 'REFUNDING' }))
  const paid = await bookAndPay({ login }, a, '03')
  const cancelled = ok(await a.post(`/api/v1/customer/reservations/${paid.bookingId}/cancel`))
  assert.equal(cancelled.status, 'CANCELLED')
  assert.equal(cancelled.refundStatus, 'REFUNDING')
  assert.equal(cancelled.refundStatusText, '原路退回中')
  assert.equal(cancelled.depositState, 'REFUNDING')
  assert.equal(cancelled.depositStateText, '押金退回中')
  assert.deepEqual(cancelled.appealReasons, ['REFUND_NOT_RECEIVED'])
  assert.equal(cancelled.canAppeal, true)
  // 原因不匹配
  const wrong = await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE' })
  assert.equal(wrong.code, 'APPEAL_NOT_ALLOWED')
  const appeal = ok(await a.post(`/api/v1/customer/reservations/${paid.bookingId}/appeals`, { reason: 'REFUND_NOT_RECEIVED' }))
  assert.equal(appeal.reasonText, '退款未到账')
  ok(await a.post(`/api/v1/dev/staff/appeals/${appeal.appealId}/resolve`, { result: 'ACCEPTED', note: '财务已重新发起退款' }))
  const after = ok(await a.get(`/api/v1/customer/reservations/${paid.bookingId}`))
  assert.equal(after.refundStatus, 'SUCCESS')
  assert.equal(after.depositStateText, '押金已退回')
  // 恢复立即到账模式
  assert.equal(ok(await a.post('/api/v1/dev/refund-mode', { mode: 'SUCCESS' })).refundMode, 'SUCCESS')
  const bad = await a.post('/api/v1/dev/refund-mode', { mode: 'LATER' })
  assert.equal(bad.status, 422)
})

test('到店验券：吧台按尾号验券 → 已验券、球台释放、押金退回；退款中时显示「押金退回中」', async () => {
  const { login } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const paid = await bookAndPay({ login }, a, '03')
  ok(await a.post('/api/v1/dev/refund-mode', { mode: 'REFUNDING' }))
  const done = ok(await a.post('/api/v1/dev/staff/verify', { tail: '8629' }))
  assert.equal(done.status, 'FULFILLED')
  assert.equal(done.statusText, '已验券')
  assert.equal(done.fulfilledAtLabel, '19:00')
  assert.equal(done.refundStatus, 'REFUNDING')
  assert.equal(done.depositStateText, '押金退回中')
  assert.equal(done.canAppeal, true)
  assert.equal(ok(await a.get('/api/v1/customer/tables/03')).state, 'FREE')
  // 尾号不存在
  const missing = await a.post('/api/v1/dev/staff/verify', { tail: '0000' })
  assert.equal(missing.status, 404)
  assert.equal(missing.code, 'BOOKING_NOT_FOUND')
  // 尾号格式
  const bad = await a.post('/api/v1/dev/staff/verify', { tail: '12a4' })
  assert.equal(bad.status, 422)
  assert.equal(bad.code, 'TAIL_INVALID')
  // 已验券的票不能再验（找不到 ACTIVE）→ 404
  const again = await a.post('/api/v1/dev/staff/verify', { tail: '8629' })
  assert.equal(again.status, 404)
})

test('验券边界：同尾号多笔需指定球台；超过保留时间不能验券（无法按尾号匹配）；迟到通融记 FULFILLED_LATE 且押金扣除', async () => {
  const { login, advance } = await startApp('19:00')
  // 造一个同尾号（4102）的顾客：手机号 13900004102 尾号与 5678 相同
  const c = await user({ login }, '5678')
  const twin = await login('4102')
  ok(await twin.post('/api/v1/customer/phone/authorize', { code: '13900004102' }))
  // 5678 取消 04 的预置预约，另约 03 并支付；twin 约 06 并支付
  const cActive = ok(await c.get('/api/v1/customer/reservations/active')).booking
  ok(await c.post(`/api/v1/customer/reservations/${cActive.bookingId}/cancel`))
  await bookAndPay({ login }, c, '03')
  await bookAndPay({ login }, twin, '06')
  // 同尾号两笔 ACTIVE → 需要指定球台
  const ambiguous = await c.post('/api/v1/dev/staff/verify', { tail: '4102' })
  assert.equal(ambiguous.status, 409)
  assert.equal(ambiguous.code, 'AMBIGUOUS_BOOKING')
  assert.equal(ambiguous.data.candidates.length, 2)
  const chosen = ok(await c.post('/api/v1/dev/staff/verify', { tail: '4102', tableCode: '06' }))
  assert.equal(chosen.status, 'FULFILLED')
  assert.equal(chosen.tableCode, '06')
  // 超时后按尾号无法验券（ACTIVE 已过期）
  advance(31 * 60)
  const c2 = await user({ login }, '5678') // 令牌过期，重新登录
  const expired = await c2.post('/api/v1/dev/staff/verify', { tail: '4102' })
  assert.equal(expired.status, 404)
  // 迟到通融：TIMED_OUT 的预约标记 FULFILLED_LATE，押金仍扣除
  const late = ok(await c2.post('/api/v1/dev/staff/verify', { tail: '4102', tableCode: '03', late: true }))
  assert.equal(late.status, 'FULFILLED_LATE')
  assert.equal(late.statusText, '已验券（迟到）')
  assert.equal(late.depositState, 'FORFEITED')
  assert.equal(late.refundStatus, null)
})

test('门店时间与重置：dev/clock 参数校验、dev/reset 恢复演示数据', async () => {
  const { login, call } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const bad = await a.post('/api/v1/dev/clock', { now: '明天上午' })
  assert.equal(bad.status, 422)
  assert.equal(bad.code, 'CLOCK_INVALID')
  const badAdvance = await a.post('/api/v1/dev/clock', { advanceSeconds: 'abc' })
  assert.equal(badAdvance.status, 422)
  const advanced = ok(await a.post('/api/v1/dev/clock', { advanceSeconds: 60 }))
  assert.equal(advanced.serverTime, `${TODAY}T19:01:00+08:00`)
  // 重置后回到种子状态，小林的授权被清空、历史票根 3 张
  ok(await a.post('/api/v1/dev/reset'))
  const a2 = await login('1234') // 重置后重新登录（不自动授权，验证授权信息已清空）
  const me = ok(await a2.get('/api/v1/customer/me'))
  assert.equal(me.user.phoneAuthorized, false)
  const list = ok(await a2.get('/api/v1/customer/reservations'))
  assert.equal(list.total, 3)
  assert.equal(ok(await a2.get('/api/v1/customer/home')).active, null)
  // 健康检查（无需登录）
  const health = await call('GET', '/api/v1/health')
  assert.equal(health.status, 200)
  assert.equal(health.data.status, 'UP')
  assert.ok(health.data.serverTime.endsWith('+08:00'))
  const h2 = ok(await call('GET', '/api/v1/dev/time', { token: a2.token }))
  assert.match(h2.serverTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/)
})

test('缺少必要参数或未知路由：404 与统一响应包', async () => {
  const { login } = await startApp('19:00')
  const a = await user({ login }, '1234')
  const notFound = await a.get('/api/v1/customer/nope')
  assert.equal(notFound.status, 404)
  assert.equal(notFound.code, 'NOT_FOUND')
  assert.equal(notFound.data, null)
  assert.ok(notFound.traceId)
  const unknownTable = await a.get('/api/v1/customer/tables/99')
  assert.equal(unknownTable.status, 404)
  assert.equal(unknownTable.code, 'TABLE_NOT_FOUND')
})

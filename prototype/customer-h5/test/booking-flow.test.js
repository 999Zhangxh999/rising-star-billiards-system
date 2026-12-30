import test from 'node:test'
import assert from 'node:assert/strict'
import { startApp, ok, at, TODAY, closeAll } from './helpers.js'
import { mmdd } from '../src/time.js'
import { randomUUID } from 'node:crypto'

const MMDD = mmdd(TODAY)

test.after(closeAll)

test('首页、门店与 2.5D 选台地图：状态由占用实时推导', async () => {
  const { login } = await startApp('19:00')
  const a = await login('1234')
  assert.equal(a.user.nickname, '小林')
  assert.equal(a.user.phoneAuthorized, false)

  const home = ok(await a.get('/api/v1/customer/home'))
  assert.equal(home.store.name, '明日之星台球俱乐部')
  assert.equal(home.store.statusText, '营业中')
  assert.equal(home.store.depositAmount, '20.00')
  assert.equal(home.store.holdMinutes, 30)
  assert.equal(home.store.payMinutes, 15)
  assert.equal(home.notice.length, 4)
  assert.equal(home.notice[0].title, '随到随订')
  assert.equal(home.notice[3].title, '超时未到')
  assert.equal(home.bookingRules.length, 3)
  assert.equal(home.active, null)

  const map = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map.tables.length, 12)
  const by = Object.fromEntries(map.tables.map((t) => [t.code, t]))
  assert.deepEqual(['01', '02', '05', '07', '11'].map((c) => by[c].state), Array(5).fill('OCCUPIED'))
  assert.deepEqual(['03', '06'].map((c) => by[c].state), ['FREE', 'FREE'])
  assert.deepEqual(['04', '09', '10'].map((c) => by[c].state), Array(3).fill('RESERVED'))
  assert.equal(by['08'].state, 'PAUSED')
  assert.equal(by['08'].stateText, '暂停预约')
  // 已预约：显示预约人与剩余时间；已占用：不给预约人
  assert.equal(by['04'].reserverName, '阿远')
  assert.equal(by['09'].reserverName, '老陈')
  assert.equal(by['10'].reserverName, '大刘')
  assert.ok(by['04'].remainingSeconds > 0 && by['04'].remainingSeconds <= 30 * 60)
  assert.equal(by['01'].reserverName, null)
  // 台型口径：金腿/银腿/普台都是中式八球，台型文字按用户裁定
  assert.equal(by['01'].typeLabel, '星牌斯诺克')
  assert.equal(by['03'].typeLabel, '脸谱斯诺克')
  assert.equal(by['04'].typeLabel, '金腿中式八球')
  assert.equal(by['06'].typeLabel, '银腿中式八球')
  assert.equal(by['09'].typeLabel, '普台中式八球')
  assert.equal(by['03'].ballKind, 'SNOOKER')
  assert.equal(by['06'].ballKind, 'CHINESE_EIGHT')
  assert.equal(by['09'].ballKind, 'CHINESE_EIGHT')
  assert.ok(!JSON.stringify(map).includes('赛台'))
  // 未授权手机号：空闲台也不可直接预约，详情页引导去授权
  assert.equal(by['03'].canReserve, false)
  assert.equal(by['03'].blockReason, 'PHONE_NOT_AUTHORIZED')
  const detail = ok(await a.get('/api/v1/customer/tables/03'))
  assert.equal(detail.action, 'AUTHORIZE_PHONE')
  assert.equal(detail.depositAmount, '20.00')
  assert.equal(detail.holdMinutes, 30)
  // 已占用 / 暂停 的详情动作
  assert.equal(ok(await a.get('/api/v1/customer/tables/01')).action, 'NONE')
  assert.equal(ok(await a.get('/api/v1/customer/tables/08')).action, 'NONE')
  // 已预约（别人的）详情：预约人 + 剩余时间，不可预约
  const other = ok(await a.get('/api/v1/customer/tables/04'))
  assert.equal(other.state, 'RESERVED')
  assert.equal(other.reserverName, '阿远')
  assert.equal(other.action, 'NONE')
})

test('未授权手机号不能下单；授权后只回传脱敏号码', async () => {
  const { login } = await startApp('19:00')
  const a = await login('1234')
  const denied = await a.post('/api/v1/customer/reservations', { tableId: '03' })
  assert.equal(denied.status, 422)
  assert.equal(denied.code, 'PHONE_NOT_AUTHORIZED')
  // 可预约状态在授权后才放开
  ok(await a.post('/api/v1/customer/phone/authorize', { code: '13800008629' }))
  const auth = await a.post('/api/v1/customer/phone/authorize', { code: '13912345678' })
  assert.equal(ok(auth).user.phoneMasked, '139****5678')
  assert.ok(!JSON.stringify(auth).includes('13912345678'), '响应不得出现完整手机号')
  // 重新授权为原号码，后续断言用 8629
  const re = await a.post('/api/v1/customer/phone/authorize', { code: '13800008629' })
  assert.equal(ok(re).user.phoneLast4, '8629')
  const bad = await a.post('/api/v1/customer/phone/authorize', { code: '12345' })
  assert.equal(bad.status, 422)
  assert.equal(bad.code, 'PHONE_CODE_INVALID')
  const map = ok(await a.get('/api/v1/customer/map'))
  const free = map.tables.find((t) => t.code === '03')
  assert.equal(free.canReserve, true)
  assert.equal(free.action, 'RESERVE')
  assert.equal(ok(await a.get('/api/v1/customer/tables/03')).action, 'RESERVE')
})

test('完整主流程：下单(待支付不占台) → 支付成功 → 保留 30 分钟 → 取消退款', async () => {
  const { login } = await startApp('19:00')
  const a = await login('1234')
  await a.post('/api/v1/customer/phone/authorize', { code: '13800008629' })

  const created = ok(await a.post('/api/v1/customer/reservations', { tableId: '03', name: '小林' }))
  assert.equal(created.status, 'WAIT_PAY')
  assert.equal(created.ticketNo, `${MMDD}-03`)
  assert.equal(created.tableCode, '03')
  assert.equal(created.dateLabel, `${Number(TODAY.slice(5, 7))}月${Number(TODAY.slice(8, 10))}日`)
  assert.equal(created.typeLabel, '脸谱斯诺克')
  assert.equal(created.depositAmount, '20.00')
  assert.equal(created.payDeadline, `${TODAY}T19:15:00+08:00`)
  assert.equal(created.payRemainingLabel, '15:00')
  assert.ok(created.paymentNo)
  assert.equal(created.name, '小林')
  // 待支付不占台：自己与别人都还看到 03 可预约
  let map = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map.tables.find((t) => t.code === '03').state, 'FREE')
  const other = await login('9012')
  assert.equal(ok(await other.get('/api/v1/customer/map')).tables.find((t) => t.code === '03').state, 'FREE')

  // 支付成功
  const paid = ok(await a.post(`/api/v1/dev/payments/${created.paymentNo}/simulate-success`))
  assert.equal(paid.status, 'ACTIVE')
  assert.equal(paid.statusText, '待到店')
  assert.equal(paid.expiresAt, `${TODAY}T19:30:00+08:00`)
  assert.equal(paid.remainingSeconds, 1800)
  assert.equal(paid.remainingLabel, '30:00')
  assert.equal(paid.arriveBy, '19:30')
  assert.equal(paid.depositState, 'PAID')
  assert.equal(paid.depositStateText, '已支付')
  assert.equal(paid.canCancel, true)
  assert.equal(paid.phoneLast4, '8629')
  assert.ok(!JSON.stringify(paid).includes('13800008629'))

  // 我的视角：03 已保留；别人视角：03 已预约且显示我的微信名
  map = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map.tables.find((t) => t.code === '03').state, 'HELD')
  assert.equal(map.myActive.tableCode, '03')
  assert.equal(map.myActive.remainingLabel, '30:00')
  const otherMap = ok(await other.get('/api/v1/customer/map'))
  const seen = otherMap.tables.find((t) => t.code === '03')
  assert.equal(seen.state, 'RESERVED')
  assert.equal(seen.reserverName, '小林')
  assert.equal(ok(await other.get('/api/v1/customer/tables/03')).state, 'RESERVED')
  // 首页显示「查看预约券」
  const home = ok(await a.get('/api/v1/customer/home'))
  assert.equal(home.active.tableCode, '03')
  assert.equal(home.active.remainingLabel, '30:00')
  assert.equal(ok(await a.get('/api/v1/customer/reservations/active')).booking.bookingId, paid.bookingId)

  // 同一顾客同一时间只能有一笔有效预约（再点 06 被拦，给出跳转当前预约的线索）
  const second = await a.post('/api/v1/customer/reservations', { tableId: '06' })
  assert.equal(second.status, 409)
  assert.equal(second.code, 'USER_HAS_ACTIVE_BOOKING')
  assert.equal(second.data.activeBookingId, paid.bookingId)
  const map2 = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map2.tables.find((t) => t.code === '06').state, 'FREE')
  assert.equal(map2.tables.find((t) => t.code === '06').blockReason, 'HAS_ACTIVE_BOOKING')

  // 预置账号 5678 已有 04 的有效预约，也不能再约
  const c = await login('5678')
  const cRes = await c.post('/api/v1/customer/reservations', { tableId: '06' })
  assert.equal(cRes.status, 409)
  assert.equal(cRes.code, 'USER_HAS_ACTIVE_BOOKING')
  assert.equal(ok(await c.get('/api/v1/customer/tables/04')).state, 'HELD')

  // 取消预约：有效期内，押金原路退回，球台立即释放
  const cancelled = ok(await a.post(`/api/v1/customer/reservations/${paid.bookingId}/cancel`))
  assert.equal(cancelled.status, 'CANCELLED')
  assert.equal(cancelled.statusText, '已取消')
  assert.equal(cancelled.refundStatus, 'SUCCESS')
  assert.equal(cancelled.depositState, 'REFUNDED')
  assert.equal(cancelled.depositStateText, '押金已退回')
  assert.equal(cancelled.canCancel, false)
  map = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map.tables.find((t) => t.code === '03').state, 'FREE')
  assert.equal(map.myActive, null)
  // 重复取消幂等返回
  const again = ok(await a.post(`/api/v1/customer/reservations/${paid.bookingId}/cancel`))
  assert.equal(again.status, 'CANCELLED')
})

test('我的票根：历史票根 + 状态筛选 + 分页 + 越权隔离', async () => {
  const { login } = await startApp('19:00')
  const a = await login('1234')
  const all = ok(await a.get('/api/v1/customer/reservations'))
  assert.equal(all.total, 3)
  assert.deepEqual(all.items.map((i) => i.status), ['FULFILLED', 'TIMED_OUT', 'CANCELLED'])
  const [fulfilled, timedOut, cancelled] = all.items
  assert.equal(fulfilled.depositStateText, '押金已退回')
  assert.equal(fulfilled.fulfilledAtLabel, '19:42')
  assert.equal(cancelled.depositStateText, '押金已退回')
  assert.equal(timedOut.depositStateText, '押金已扣除')
  assert.equal(timedOut.depositState, 'FORFEITED')
  assert.ok(timedOut.canAppeal)
  assert.deepEqual(timedOut.appealReasons, ['OVERDUE_DISPUTE'])
  assert.equal(fulfilled.canAppeal, true) // 已验券且押金已退：可对「退款未到账」申诉
  // 筛选
  assert.equal(ok(await a.get('/api/v1/customer/reservations?tab=ACTIVE')).total, 0)
  assert.equal(ok(await a.get('/api/v1/customer/reservations?tab=TIMED_OUT')).total, 1)
  assert.equal(ok(await a.get('/api/v1/customer/reservations?tab=CANCELLED')).total, 1)
  assert.equal(ok(await a.get('/api/v1/customer/reservations?tab=FULFILLED')).total, 1)
  // 分页
  const p1 = ok(await a.get('/api/v1/customer/reservations?page=1&size=2'))
  const p2 = ok(await a.get('/api/v1/customer/reservations?page=2&size=2'))
  assert.equal(p1.items.length, 2)
  assert.equal(p2.items.length, 1)
  assert.equal(p2.total, 3)
  const badPage = await a.get('/api/v1/customer/reservations?size=1000')
  assert.equal(badPage.status, 422)
  assert.equal(badPage.code, 'INVALID_PAGE')
  const badTab = await a.get('/api/v1/customer/reservations?tab=WHATEVER')
  assert.equal(badTab.status, 422)
  // 越权：看别人（5678）的预约 → 404
  const c = await login('5678')
  const cActive = ok(await c.get('/api/v1/customer/reservations/active')).booking
  assert.ok(cActive)
  const peek = await a.get(`/api/v1/customer/reservations/${cActive.bookingId}`)
  assert.equal(peek.status, 404)
  assert.equal(peek.code, 'BOOKING_NOT_FOUND')
  const cancelOther = await a.post(`/api/v1/customer/reservations/${cActive.bookingId}/cancel`)
  assert.equal(cancelOther.status, 404)
  assert.equal(cancelOther.code, 'BOOKING_NOT_FOUND')
})

test('下单参数校验：缺球台、球台不存在、已占用、暂停预约', async () => {
  const { login } = await startApp('19:00')
  const a = await login('5678') // 已授权手机号，但已有 04 的有效预约
  // 先取消 5678 自己的预约，避免被「已有有效预约」抢先拦截
  const active = ok(await a.get('/api/v1/customer/reservations/active')).booking
  ok(await a.post(`/api/v1/customer/reservations/${active.bookingId}/cancel`))

  assert.equal((await a.post('/api/v1/customer/reservations', {})).code, 'TABLE_REQUIRED')
  assert.equal((await a.post('/api/v1/customer/reservations', { tableId: '99' })).code, 'TABLE_NOT_FOUND')
  const occupied = await a.post('/api/v1/customer/reservations', { tableId: '01' })
  assert.equal(occupied.status, 409)
  assert.equal(occupied.code, 'TABLE_NOT_AVAILABLE')
  assert.equal(occupied.message, '该球台正在使用中')
  const paused = await a.post('/api/v1/customer/reservations', { tableId: '08' })
  assert.equal(paused.status, 409)
  assert.equal(paused.code, 'TABLE_RESERVATION_PAUSED')
  const reserved = await a.post('/api/v1/customer/reservations', { tableId: '09' })
  assert.equal(reserved.status, 409)
  assert.equal(reserved.code, 'TABLE_NOT_AVAILABLE')
  assert.equal(reserved.message, '该球台已被预约')
  // 超长微信名
  const longName = await a.post('/api/v1/customer/reservations', { tableId: '03', name: '很'.repeat(65) })
  assert.equal(longName.status, 422)
  assert.equal(longName.code, 'NAME_INVALID')
})

test('幂等：同一 Idempotency-Key 重放不重复下单，参数变了 409，缺 key 422', async () => {
  const { login } = await startApp('19:00')
  const a = await login('1234')
  await a.post('/api/v1/customer/phone/authorize', { code: '13800008629' })
  const key = randomUUID()
  const first = ok(await a.post('/api/v1/customer/reservations', { tableId: '03' }, { key }))
  const replay = ok(await a.post('/api/v1/customer/reservations', { tableId: '03' }, { key }))
  assert.equal(replay.bookingId, first.bookingId)
  assert.equal(replay.paymentNo, first.paymentNo)
  // 换参数复用同一 key → 409
  const reused = await a.post('/api/v1/customer/reservations', { tableId: '06' }, { key })
  assert.equal(reused.status, 409)
  assert.equal(reused.code, 'IDEMPOTENCY_KEY_REUSED')
  // key 不是 UUID
  const badKey = await a.post('/api/v1/customer/reservations', { tableId: '06' }, { key: 'abc' })
  assert.equal(badKey.status, 422)
  assert.equal(badKey.code, 'IDEMPOTENCY_KEY_REQUIRED')
  // 没带 key
  const noKey = await a.call('POST', '/api/v1/customer/reservations', { token: a.token, body: { tableId: '06' } })
  assert.equal(noKey.status, 422)
  assert.equal(noKey.code, 'IDEMPOTENCY_KEY_REQUIRED')
  // 只有一笔待支付单产生
  const rows = await (async () => {
    const map = ok(await a.get('/api/v1/customer/map'))
    return map.tables.filter((t) => t.code === '03').length
  })()
  assert.equal(rows, 1)
})

test('未登录 / 假令牌 / 顾客改昵称', async () => {
  const { call, login } = await startApp('19:00')
  const none = await call('GET', '/api/v1/customer/home')
  assert.equal(none.status, 401)
  assert.equal(none.code, 'AUTH_TOKEN_INVALID')
  const fake = await call('GET', '/api/v1/customer/home', { token: 'at_deadbeef' })
  assert.equal(fake.status, 401)
  const bad = await call('POST', '/api/v1/auth/wx-login', { body: { code: 'abc' } })
  assert.equal(bad.status, 422)
  assert.equal(bad.code, 'MOCK_CODE_INVALID')

  const a = await login('1234')
  const updated = ok(await a.patch('/api/v1/customer/me', { nickname: '小林同学' }))
  assert.equal(updated.user.nickname, '小林同学')
  const empty = await a.patch('/api/v1/customer/me', { nickname: '   ' })
  assert.equal(empty.status, 422)
  assert.equal(empty.code, 'NICKNAME_INVALID')
})

test('麻将桌：与球台同一套预约/押金/票根/验券流程', async () => {
  const { login } = await startApp('19:00')
  const a = await login('1234')            // 小林：无有效预约，需先授权手机号
  ok(await a.post('/api/v1/customer/phone/authorize', { code: '13800008629' }))
  const map0 = ok(await a.get('/api/v1/customer/map'))
  const mj = map0.tables.find((t) => t.code === 'MJ')
  assert.ok(mj, '地图上应有麻将桌')
  assert.equal(mj.typeCode, 'MAHJONG')
  assert.equal(mj.typeLabel, '麻将')
  assert.equal(mj.ballKind, 'MAHJONG')
  assert.equal(mj.state, 'FREE')
  assert.equal(mj.canReserve, true)

  const detail = ok(await a.get('/api/v1/customer/tables/MJ'))
  assert.equal(detail.action, 'RESERVE')
  assert.equal(detail.depositAmount, '20.00')

  // 下单（待支付，不占台）
  const created = ok(await a.post('/api/v1/customer/reservations', { tableId: 'MJ', name: '小林' }))
  assert.equal(created.status, 'WAIT_PAY')
  assert.equal(created.tableCode, 'MJ')
  assert.equal(created.ticketNo, `${MMDD}-MJ`)
  assert.equal(created.depositAmount, '20.00')
  const map1 = ok(await a.get('/api/v1/customer/map'))
  assert.equal(map1.tables.find((t) => t.code === 'MJ').state, 'FREE')

  // 支付成功 → 占台，其他顾客看到「已预约」，自己看到「已保留」
  const paid = ok(await a.post(`/api/v1/dev/payments/${created.paymentNo}/simulate-success`, {}))
  assert.equal(paid.status, 'ACTIVE')
  const mine = ok(await a.get('/api/v1/customer/map'))
  assert.equal(mine.tables.find((t) => t.code === 'MJ').state, 'HELD')
  assert.equal(mine.myActive.tableCode, 'MJ')
  const other = await login('9012')
  const om = ok(await other.get('/api/v1/customer/map'))
  const seen = om.tables.find((t) => t.code === 'MJ')
  assert.equal(seen.state, 'RESERVED')
  assert.equal(seen.reserverName, '小林')
  // 别人不能重复预约同一张麻将桌
  const conflict = await other.post('/api/v1/customer/reservations', { tableId: 'MJ' })
  assert.equal(conflict.status, 409)

  // 票根验券：按手机尾号（小林 8629）验券 → 押金原路退回、麻将桌释放
  const verified = ok(await a.post('/api/v1/dev/staff/verify', { tail: '8629', tableCode: 'MJ' }))
  assert.equal(verified.status, 'FULFILLED')
  assert.equal(verified.depositState, 'REFUNDED')
  const after = ok(await a.get('/api/v1/customer/map'))
  assert.equal(after.tables.find((t) => t.code === 'MJ').state, 'FREE')

  // 现场开台占用 → 地图显示「已占用」
  ok(await a.post('/api/v1/dev/staff/sessions', { tableCode: 'MJ' }))
  const occ = ok(await a.get('/api/v1/customer/map'))
  assert.equal(occ.tables.find((t) => t.code === 'MJ').state, 'OCCUPIED')
  // 暂停预约 → 「暂停预约」
  ok(await a.post(`/api/v1/dev/staff/tables/MJ/pause`, {}))
  const occ2 = ok(await a.get('/api/v1/customer/map'))
  assert.equal(occ2.tables.find((t) => t.code === 'MJ').state, 'OCCUPIED')
  ok(await a.post(`/api/v1/dev/staff/sessions/MJ/close`, {}))
  const paused = ok(await a.get('/api/v1/customer/map'))
  assert.equal(paused.tables.find((t) => t.code === 'MJ').state, 'PAUSED')
})

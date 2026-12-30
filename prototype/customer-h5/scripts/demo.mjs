/**
 * 明日之星台球俱乐部 · 顾客端演示脚本（按 84 屏原型的黄金路径跑一遍真实接口）
 *
 *   cd server && npm run demo
 *
 * 脚本在进程内启动后端（内存库 + 演示数据），通过 HTTP 调用所有接口并打印关键字段：
 *   登录 → 首页 → 2.5D 选台地图 → 授权手机号 → 球台详情 → 下单(待支付不占台) → 模拟支付(保留 30 分钟)
 *   → 地图已保留 → 取消退款 → 再下单 → 超时未到(扣留押金) → 押金申诉 → 门店受理补退 → 我的票根
 */
import { randomUUID } from 'node:crypto'
import { createApp } from '../src/app.js'

const app = createApp({ dbPath: ':memory:' })
const { url } = await app.listen(0)

async function api(method, path, body, token, write = false, allowError = false) {
  const headers = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  if (write) headers['idempotency-key'] = randomUUID()
  const res = await fetch(url + '/api/v1' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const json = await res.json()
  if (!res.ok && !allowError) {
    throw new Error(`${method} ${path} -> ${res.status} ${json.code} ${json.message}`)
  }
  return json
}

const log = (title, value) => console.log(`\n== ${title}\n` + (typeof value === 'string' ? value : JSON.stringify(value, null, 2)))
const fail = (step, json) => { console.error(`\n!! ${step} 失败:`, JSON.stringify(json)); process.exitCode = 1 }

try {
  // 1. 微信登录（四位模拟账号；1234 小林 尚未授权手机号）
  const login = await api('POST', '/auth/wx-login', { code: '1234' })
  let token = login.data.accessToken
  log('① 登录 wx-login(1234)', { user: login.data.user, expiresIn: login.data.expiresIn })

  // 说明：演示数据按当前时刻生成（04/09/10 三张「已预约」在 18~26 分钟后到期），这里不做时钟跳转。

  // 2. 首页
  const home = await api('GET', '/customer/home', undefined, token)
  log('② 首页 home', {
    store: `${home.data.store.name} · ${home.data.store.statusText}`,
    depositAmount: home.data.store.depositAmount,
    active: home.data.active,
    queueCount: home.data.queueCount,
    bookingRules: home.data.bookingRules
  })

  // 3. 选台地图：状态由当前事实推导
  const brief = (m) => m.data.tables.map((t) => `${t.code} ${t.typeLabel}/${t.stateText}${t.reserverName ? `(${t.reserverName})` : ''}`).join(' | ')
  const before = await api('GET', '/customer/map', undefined, token)
  log('③ 选台地图（授权前）', { canReserve: before.data.canReserve, tables: brief(before) })

  // 4. 未授权手机号不能下单
  const blocked = await api('POST', '/customer/reservations', { tableId: '03' }, token, true, true)
  log('④ 未授权下单被拒', `${blocked.code} · ${blocked.message}`)
  if (blocked.code !== 'PHONE_NOT_AUTHORIZED') fail('未授权校验', blocked)

  // 5. 授权手机号（只回传脱敏号码）
  const auth = await api('POST', '/customer/phone/authorize', { code: '13800008629' }, token, true)
  log('⑤ 授权手机号', auth.data.user)

  // 6. 球台详情 + 下单（待支付，不占台）
  const detail = await api('GET', '/customer/tables/03', undefined, token)
  log('⑥ 球台详情 03', { typeLabel: detail.data.typeLabel, stateText: detail.data.stateText, depositAmount: detail.data.depositAmount, rules: detail.data.bookingRules.length })
  const created = await api('POST', '/customer/reservations', { tableId: '03' }, token, true)
  log('⑦ 下单（待支付）', {
    bookingId: created.data.bookingId, statusText: created.data.statusText, ticketNo: created.data.ticketNo,
    paymentNo: created.data.paymentNo, payDeadlineLabel: created.data.payDeadlineLabel,
    payRemainingLabel: created.data.payRemainingLabel, depositStateText: created.data.depositStateText
  })
  const waiting = await api('GET', '/customer/map', undefined, token)
  log('   ↳ 待支付期间地图上的 03', waiting.data.tables.find((t) => t.code === '03').stateText)

  // 7. 模拟支付成功 → 保留 30 分钟（23:50 后自动压到当日 24:00）
  const paid = await api('POST', `/dev/payments/${created.data.paymentNo}/simulate-success`, {}, token)
  log('⑧ 模拟支付成功', {
    statusText: paid.data.statusText, arrivesBy: paid.data.arriveBy, remainingLabel: paid.data.remainingLabel,
    depositStateText: paid.data.depositStateText, canCancel: paid.data.canCancel
  })
  const held = await api('GET', '/customer/map', undefined, token)
  const t03 = held.data.tables.find((t) => t.code === '03')
  log('   ↳ 我的视角地图 03', { state: t03.state, stateText: t03.stateText, action: t03.action })
  const otherLogin = await api('POST', '/auth/wx-login', { code: '5678' })
  const otherMap = await api('GET', '/customer/map', undefined, otherLogin.data.accessToken)
  const o03 = otherMap.data.tables.find((t) => t.code === '03')
  log('   ↳ 他人视角地图 03', { state: o03.state, stateText: o03.stateText, reserverName: o03.reserverName, arriveBy: o03.arriveBy })

  // 8. 有效期内取消 → 押金原路退回
  const cancelled = await api('POST', `/customer/reservations/${created.data.bookingId}/cancel`, {}, token, true)
  log('⑨ 取消预约', { statusText: cancelled.data.statusText, refundStatusText: cancelled.data.refundStatusText, depositStateText: cancelled.data.depositStateText })

  // 9. 再订 03 并支付，快进 31 分钟 → 超时未到：球台释放、押金扣留
  const again = await api('POST', '/customer/reservations', { tableId: '03' }, token, true)
  const paid2 = await api('POST', `/dev/payments/${again.data.paymentNo}/simulate-success`, {}, token)
  log('⑩ 再次支付成立', { statusText: paid2.data.statusText, expiresAt: paid2.data.expiresAt })
  const moved = await api('POST', '/dev/clock', { advanceSeconds: 31 * 60 }, token)
  log('   ↳ 快进 31 分钟后服务端时间', moved.data.serverTime)
  // 快进超过 access 令牌 30 分钟有效期，重新登录拿新令牌（令牌按服务端时钟判定过期）
  token = (await api('POST', '/auth/wx-login', { code: '1234' })).data.accessToken
  const timedOut = await api('GET', `/customer/reservations/${again.data.bookingId}`, undefined, token)
  log('⑪ 超时未到', { statusText: timedOut.data.statusText, depositStateText: timedOut.data.depositStateText, canAppeal: timedOut.data.canAppeal, appealReasons: timedOut.data.appealReasons })

  // 10. 押金申诉 → 门店受理 → 补退押金
  const appeal = await api('POST', `/customer/reservations/${again.data.bookingId}/appeals`, { reason: 'OVERDUE_DISPUTE', description: '我已到店，吧台未核销' }, token, true)
  log('⑫ 提交押金申诉', { appealId: appeal.data.appealId, reasonText: appeal.data.reasonText, statusText: appeal.data.statusText })
  const resolved = await api('POST', `/dev/staff/appeals/${appeal.data.appealId}/resolve`, { result: 'ACCEPTED', note: '核对到店记录，退还押金' }, token)
  log('⑬ 门店受理（模拟）', { statusText: resolved.data.statusText, resolutionNote: resolved.data.resolutionNote })
  const refunded = await api('GET', `/customer/reservations/${again.data.bookingId}`, undefined, token)
  log('   ↳ 申诉通过后的票根', { statusText: refunded.data.statusText, refundStatusText: refunded.data.refundStatusText, depositStateText: refunded.data.depositStateText })

  // 11. 我的票根列表（含新单与种子里的 3 张历史票根）
  const tickets = await api('GET', '/customer/reservations?tab=ALL&page=1&size=20', undefined, token)
  log('⑭ 我的票根列表', { total: tickets.data.total, items: tickets.data.items.map((t) => `${t.ticketNo} ${t.statusText}/${t.depositStateText}`) })

  console.log('\n演示完成：以上全部为真实 HTTP 接口调用（Idempotency-Key 幂等、服务端时钟计算倒计时）。')
  console.log('想持续运行服务：cd server && npm start  （默认 http://127.0.0.1:8787，接口说明见 server/README.md）')
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  await app.close()
}

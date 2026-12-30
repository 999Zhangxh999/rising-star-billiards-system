import { randomUUID } from 'node:crypto'
import { createApp } from '../src/app.js'
import { seedDatabase } from '../src/seed.js'
import { localDate, parseTime, endOfLocalDay, iso } from '../src/time.js'

/** 测试统一用「运行时的本地日期」，避免跨午夜时日期漂移 */
export const TODAY = localDate(Date.now())

export function at(hhmm, extraSeconds = 0) {
  const [h, m, s = 0] = hhmm.split(':').map(Number)
  return parseTime(`${TODAY}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`) + extraSeconds * 1000
}

const apps = []

/** 关闭本文件里启动过的所有实例（每个测试文件在 test.after 里调用一次） */
export async function closeAll() {
  for (const a of apps.splice(0)) {
    try { await a.close() } catch { /* ignore */ }
  }
}

/**
 * 启动一个内存库实例：先把服务端时钟拨到 19:00，再写入演示数据
 * （这样 04/09/10 的「已预约」和 01/02/05/07/11 的「已占用」都在有效期内）。
 */
export async function startApp(hhmm = '19:00') {
  const app = createApp({ dbPath: ':memory:', seed: false })
  apps.push(app)
  app.clock.set(at(hhmm))
  seedDatabase(app.db, app.clock.now())
  const { url } = await app.listen(0)

  async function call(method, path, { body, token, key, headers = {} } = {}) {
    const h = { ...headers }
    if (body !== undefined) h['content-type'] = 'application/json'
    if (token) h.authorization = 'Bearer ' + token
    if (key) h['idempotency-key'] = key
    const res = await fetch(url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
    const json = await res.json()
    return { status: res.status, ...json }
  }

  async function login(code) {
    const r = await call('POST', '/api/v1/auth/wx-login', { body: { code } })
    if (r.status !== 200) throw new Error('login failed: ' + JSON.stringify(r))
    const token = r.data.accessToken
    const api = {
      token,
      user: r.data.user,
      get: (path, extra = {}) => call('GET', path, { token, ...extra }),
      post: (path, body = {}, extra = {}) => call('POST', path, { token, body, key: extra.key ?? randomUUID(), ...extra }),
      patch: (path, body = {}, extra = {}) => call('PATCH', path, { token, body, ...extra }),
      call
    }
    return api
  }

  /** 把服务端时间拨到今天的 hh:mm */
  function clockTo(hhmm, extraSeconds = 0) {
    app.clock.set(at(hhmm, extraSeconds))
  }
  /** 在当前服务端时间上快进秒数（同时触发过期扫描） */
  function advance(seconds) {
    app.clock.advance(seconds * 1000)
    app.core.expireDue(app.clock.now())
  }

  return { app, url, call, login, clockTo, advance, endOfDay: endOfLocalDay(app.clock.now()), iso }
}

/** 断言辅助：校验响应成功并返回 data */
export function ok(res) {
  if (res.status !== 200 || res.code !== 'OK') {
    throw new Error(`期望成功，实际 ${res.status} ${res.code} ${res.message}`)
  }
  return res.data
}

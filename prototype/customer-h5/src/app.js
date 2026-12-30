import http from 'node:http'
import { openDb } from './db.js'
import { createClock } from './clock.js'
import { createCore } from './core.js'
import { seedDatabase } from './seed.js'
import { createAuthService } from './auth.js'
import { createBookingService } from './booking.js'
import { createAppealService } from './appeals.js'
import { createCatalogService } from './catalog.js'
import { createDevService } from './dev.js'
import { createRouter, handleRequest } from './http.js'
import { iso } from './time.js'

/**
 * 明日之星台球俱乐部 · 顾客端后端（按 84 屏原型实现）
 * 所有接口前缀 /api/v1，统一响应包 { code, message, data, traceId }，响应头带 x-server-time。
 */
export function createApp({ dbPath = ':memory:', seed = true, clock: injectedClock } = {}) {
  const db = openDb(dbPath)
  const clock = injectedClock ?? createClock(db)
  if (seed && !db.prepare('SELECT 1 AS x FROM store_config WHERE id = 1').get()) {
    seedDatabase(db, clock.now())
  }

  const core = createCore({ db, clock })
  const auth = createAuthService({ db, clock })
  const bookings = createBookingService({ db, clock, core })
  const appeals = createAppealService({ db, clock, core })
  const catalog = createCatalogService({ db, clock, core })
  const dev = createDevService({ db, clock, core, bookings, appeals })

  const router = createRouter()
  const CUSTOMER = { auth: true, role: 'CUSTOMER' }
  const WRITE = { auth: true, role: 'CUSTOMER', idempotent: true }
  const DEV = { auth: true }
  const OPEN = { auth: false }

  /* ---------- 基础 / 登录 ---------- */
  router.add('GET', '/api/v1/health', () => ({ status: 'UP', serverTime: isoNow(clock) }), OPEN)
  router.add('POST', '/api/v1/auth/wx-login', (c) => auth.wxLogin(c.body), OPEN)
  router.add('POST', '/api/v1/auth/refresh', (c) => auth.refresh(c.body), OPEN)
  router.add('POST', '/api/v1/auth/logout', (c) => ({ loggedOut: auth.logout(c.headers['authorization']) }), OPEN)
  router.add('GET', '/api/v1/auth/me', (c) => auth.me(c.actor), { auth: true })

  /* ---------- 顾客端只读 ---------- */
  router.add('GET', '/api/v1/customer/home', (c) => catalog.home(c.actor), CUSTOMER)
  router.add('GET', '/api/v1/customer/store', (c) => catalog.store(c.actor), CUSTOMER)
  router.add('GET', '/api/v1/customer/me', (c) => auth.me(c.actor), CUSTOMER)
  router.add('GET', '/api/v1/customer/map', (c) => catalog.map(c.actor), CUSTOMER)
  router.add('GET', '/api/v1/customer/tables/:id', (c) => catalog.tableDetail(c.actor, c.params.id), CUSTOMER)
  router.add('GET', '/api/v1/customer/reservations/active', (c) => {
    const t = clock.now()
    core.expireDue(t)
    const row = bookings.activeRow(c.actor)
    return { booking: row ? bookings.detail(c.actor, row.id) : null, serverTime: isoNow(clock) }
  }, CUSTOMER)
  router.add('GET', '/api/v1/customer/reservations', (c) => bookings.list(c.actor, c.query), CUSTOMER)
  router.add('GET', '/api/v1/customer/reservations/:id', (c) => bookings.detail(c.actor, c.params.id), CUSTOMER)
  router.add('GET', '/api/v1/customer/appeals', (c) => appeals.list(c.actor), CUSTOMER)

  /* ---------- 顾客端写入（需要 Idempotency-Key） ---------- */
  router.add('PATCH', '/api/v1/customer/me', (c) => auth.updateNickname(c.actor, c.body), CUSTOMER)
  router.add('POST', '/api/v1/customer/phone/authorize', (c) => auth.authorizePhone(c.actor, c.body), WRITE)
  router.add('POST', '/api/v1/customer/reservations', (c) => bookings.create(c.actor, c.body), WRITE)
  router.add('POST', '/api/v1/customer/reservations/:id/cancel', (c) => bookings.cancel(c.actor, c.params.id), WRITE)
  router.add('POST', '/api/v1/customer/reservations/:id/appeals', (c) => appeals.create(c.actor, c.params.id, c.body), WRITE)
  router.add('POST', '/api/v1/customer/payments/:paymentNo/cancel', (c) => bookings.cancelPayment(c.actor, c.params.paymentNo), WRITE)

  /* ---------- 演示 / 模拟接口（吧台一侧，dev 环境） ---------- */
  router.add('GET', '/api/v1/dev/time', () => dev.currentTime(), DEV)
  router.add('POST', '/api/v1/dev/clock', (c) => dev.setClock(c.body), DEV)
  router.add('POST', '/api/v1/dev/store/open', (c) => dev.openStore(c.body), DEV)
  router.add('POST', '/api/v1/dev/store/close', () => dev.closeStore(), DEV)
  router.add('POST', '/api/v1/dev/store/deposit', (c) => dev.setDeposit(c.body), DEV)
  router.add('POST', '/api/v1/dev/refund-mode', (c) => dev.setRefundMode(c.body), DEV)
  router.add('POST', '/api/v1/dev/payments/:paymentNo/simulate-success', (c) => bookings.paySuccess(c.actor, c.params.paymentNo), DEV)
  router.add('POST', '/api/v1/dev/staff/verify', (c) => bookings.verifyByTail(c.body, 'staff01'), DEV)
  router.add('POST', '/api/v1/dev/staff/sessions', (c) => dev.openSession(c.body), DEV)
  router.add('POST', '/api/v1/dev/staff/sessions/:code/close', (c) => dev.closeSession({ tableCode: c.params.code }), DEV)
  router.add('POST', '/api/v1/dev/staff/tables/:code/pause', (c) => dev.pauseTable({ tableCode: c.params.code }, true), DEV)
  router.add('POST', '/api/v1/dev/staff/tables/:code/resume', (c) => dev.pauseTable({ tableCode: c.params.code }, false), DEV)
  router.add('POST', '/api/v1/dev/staff/appeals/:id/resolve', (c) => appeals.resolve(c.params.id, c.body, 'staff01'), DEV)
  router.add('POST', '/api/v1/dev/reset', () => dev.reset(), DEV)

  const server = http.createServer((req, res) => {
    handleRequest(req, res, router, { clock, auth, db }).catch((err) => {
      console.error('[FATAL]', err)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ code: 'INTERNAL_ERROR', message: '服务异常，请提供追踪号', data: null, traceId: null }))
    })
  })

  return {
    server, db, clock, core, auth, bookings, appeals, catalog, dev, router,
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => {
          const address = server.address()
          resolve({ port: address.port, host, url: `http://${host}:${address.port}` })
        })
      })
    },
    async close() {
      try { server.closeAllConnections?.() } catch { /* ignore */ }
      await new Promise((resolve) => server.close(() => resolve()))
      try { db.close() } catch { /* ignore */ }
    }
  }
}

function isoNow(clock) {
  return iso(clock.now())
}

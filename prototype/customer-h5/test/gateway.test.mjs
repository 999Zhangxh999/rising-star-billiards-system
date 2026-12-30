import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createGateway } from '../src/gateway.js'

async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port
}

async function fixture(t) {
  const state = { mysql: true, calls: [] }
  const origin = await listen(t, createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/api/v1/dev/integration') {
      return res.end(JSON.stringify({ data: { mysql: state.mysql, instance: 'test' } }))
    }
    let body = ''
    for await (const chunk of req) body += chunk
    state.calls.push({ url: req.url, headers: req.headers, method: req.method, body })
    res.writeHead(409)
    res.end(JSON.stringify({ code: 'TABLE_NOT_AVAILABLE' }))
  }))
  state.url = await listen(t, createGateway(origin))
  return state
}

test('customer gateway keeps authentication, request key, body, filters and business errors', async t => {
  const state = await fixture(t)
  const path = '/api/v1/customer/reservations'
  const key = crypto.randomUUID()
  const body = JSON.stringify({ tableId: '03' })
  const r = await fetch(state.url + path, { method: 'POST', body,
    headers: { authorization: 'Bearer local-test', 'idempotency-key': key, 'content-type': 'application/json' } })
  assert.equal(r.status, 409)
  assert.equal((await r.json()).code, 'TABLE_NOT_AVAILABLE')
  const [call] = state.calls
  assert.equal(call.method, 'POST')
  assert.equal(call.body, body)
  assert.equal(call.headers.authorization, 'Bearer local-test')
  assert.equal(call.headers['idempotency-key'], key)
  await fetch(state.url + path + '?tab=ALL&page=2')
  assert.equal(state.calls[1].url, path + '?tab=ALL&page=2')
  await fetch(state.url + '/api/v1/dev/payments/PAY' + 'A'.repeat(32) + '/simulate-success', { method: 'POST' })
  assert.equal(state.calls.length, 3)
})

test('no admin, staff, reset, traversal, source or database access through H5', async t => {
  const state = await fixture(t)
  for (const path of ['admin/tables', 'staff/reservations', 'dev/staff/verify', 'dev/reset',
    'dev/clock', 'customer/../dev/reset', 'customer/%2e%2e/admin/tables', 'customer/%2f..%2fdev/reset']) {
    assert.equal((await fetch(state.url + '/api/v1/' + path, { method: 'POST' })).status, 403)
  }
  for (const path of ['/console', '/src/index.js', '/.env.local', '/var/data.sqlite']) {
    assert.equal((await fetch(state.url + path)).status, 404)
  }
  assert.equal(state.calls.length, 0)
  const html = await (await fetch(state.url)).text()
  assert.match(html, /MySQL/)
  assert.doesNotMatch(html, /btnReset|btnVerify/)
})

test('rejects writes if MySQL is replaced by another database after startup', async t => {
  const state = await fixture(t)
  state.mysql = false
  const r = await fetch(state.url + '/api/v1/customer/reservations', { method: 'POST' })
  assert.equal(r.status, 503)
  assert.equal(state.calls.length, 0)
})

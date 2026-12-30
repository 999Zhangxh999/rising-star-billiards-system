import test from 'node:test'
import assert from 'node:assert/strict'
import { startApp, ok, closeAll } from './helpers.js'

test.after(closeAll)

test('统一响应包、serverTime 响应头、CORS 预检', async () => {
  const { url, login } = await startApp('19:00')
  const res = await fetch(url + '/api/v1/auth/wx-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: '1234' })
  })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('x-server-time'), /^\d{4}-\d{2}-\d{2}T19:00:00\+08:00$/)
  assert.equal(res.headers.get('access-control-allow-origin'), '*')
  const json = await res.json()
  assert.deepEqual(Object.keys(json).sort(), ['code', 'data', 'message', 'traceId'])
  assert.equal(json.code, 'OK')
  assert.equal(json.message, 'success')
  assert.ok(json.traceId)

  const preflight = await fetch(url + '/api/v1/customer/reservations', { method: 'OPTIONS' })
  assert.equal(preflight.status, 204)

  const a = await login('1234')
  const home = await a.get('/api/v1/customer/home')
  assert.match(home.traceId, /^[0-9a-f-]{36}$/)
})

test('错误响应结构：400 非法 JSON、404 未知路径、405 不支持的方法（按 404 处理）、401 未登录', async () => {
  const { url, login } = await startApp('19:00')
  const bad = await fetch(url + '/api/v1/auth/wx-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' })
  assert.equal(bad.status, 400)
  const badJson = await bad.json()
  assert.equal(badJson.code, 'BAD_REQUEST')
  assert.equal(badJson.data, null)

  const a = await login('1234')
  const noRoute = await fetch(url + '/api/v1/customer/unknown', { headers: { authorization: 'Bearer ' + a.token } })
  assert.equal(noRoute.status, 404)
  assert.equal((await noRoute.json()).code, 'NOT_FOUND')

  const wrongMethod = await fetch(url + '/api/v1/customer/home', { method: 'DELETE', headers: { authorization: 'Bearer ' + a.token } })
  assert.equal(wrongMethod.status, 404)

  const noToken = await fetch(url + '/api/v1/customer/reservations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.equal(noToken.status, 401)
  assert.equal((await noToken.json()).code, 'AUTH_TOKEN_INVALID')
})

test('登录响应包含 accessToken / refreshToken，refresh 轮换后旧 refresh 失效', async () => {
  const { call } = await startApp('19:00')
  const first = ok(await call('POST', '/api/v1/auth/wx-login', { body: { code: '5678' } }))
  assert.ok(first.accessToken.startsWith('at_'))
  assert.ok(first.refreshToken.startsWith('rt_'))
  assert.equal(first.user.nickname, '阿远')
  assert.equal(first.user.phoneMasked, '139****4102')
  const second = ok(await call('POST', '/api/v1/auth/refresh', { body: { refreshToken: first.refreshToken } }))
  assert.notEqual(second.accessToken, first.accessToken)
  const reused = await call('POST', '/api/v1/auth/refresh', { body: { refreshToken: first.refreshToken } })
  assert.equal(reused.status, 401)
  assert.equal(reused.code, 'AUTH_REFRESH_EXPIRED')
  // 新 access token 可用，旧 access token 仍可用到过期（JWT 风格短令牌；这里只校验新令牌）
  const me = await call('GET', '/api/v1/customer/me', { token: second.accessToken })
  assert.equal(ok(me).user.code, '5678')
  // 退出后令牌失效
  ok(await call('POST', '/api/v1/auth/logout', { token: second.accessToken }))
  const afterLogout = await call('GET', '/api/v1/customer/me', { token: second.accessToken })
  assert.equal(afterLogout.status, 401)
})

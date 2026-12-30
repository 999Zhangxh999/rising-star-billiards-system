// Local customer UI only. All business operations, including simulated payment, go to Spring.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const integration = '/api/v1/dev/integration'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' }

function allowed(method, path) {
  if (method === 'GET' && path === integration) return true
  if (method === 'POST' && (path === '/api/v1/auth/wx-login' ||
      /^\/api\/v1\/dev\/payments\/PAY[0-9A-F]{32}\/simulate-success$/.test(path))) return true
  return ['GET', 'POST', 'PATCH'].includes(method) && /^\/api\/v1\/customer\/[\w/-]+$/.test(path)
}

export async function checkDatabase(origin) {
  const res = await fetch(origin + integration, { signal: AbortSignal.timeout(4000), redirect: 'error' })
  const { data } = await res.json()
  if (!res.ok || data?.mysql !== true || !data.instance) throw new Error('MySQL backend required')
}

function fail(res, status, code, message) {
  res.writeHead(status, { 'Content-Type': 'application/json;charset=utf-8' })
  res.end(JSON.stringify({ code, message, data: null }))
}

async function proxy(origin, req, res, path, search) {
  if (!allowed(req.method, path)) return fail(res, 403, 'FORBIDDEN', '请由吧台或老板端操作')
  const headers = {}
  for (const key of ['content-type', 'authorization', 'idempotency-key']) {
    if (req.headers[key]) headers[key] = req.headers[key]
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 65536) return fail(res, 413, 'TOO_LARGE', '请求过大')
    chunks.push(chunk)
  }
  // Recheck before each operation in case a sandbox replaced Spring on this port.
  if (path !== integration) await checkDatabase(origin)
  const upstream = await fetch(origin + path + search, {
    method: req.method, headers, body: req.method === 'GET' ? undefined : Buffer.concat(chunks),
    redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  const body = Buffer.from(await upstream.arrayBuffer())
  res.writeHead(upstream.status, { 'Content-Type': 'application/json;charset=utf-8' })
  res.end(body)
}

export function createGateway(origin) {
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const { pathname, search } = new URL(req.url, 'http://127.0.0.1')
      if (pathname.startsWith('/api/')) return await proxy(origin, req, res, pathname, search)
      if (pathname === '/favicon.ico') return res.writeHead(204).end()
      const path = pathname === '/' ? '/index.html' : pathname
      if (req.method !== 'GET' || (!['/index.html', '/app.js', '/app.css'].includes(path) &&
          !/^\/assets\/[\w/-]+\.(jpg|png|json)$/.test(path))) {
        return fail(res, 404, 'NOT_FOUND', '资源不存在')
      }
      const body = await readFile(new URL('../public' + path, import.meta.url))
      res.writeHead(200, { 'Content-Type': types[extname(path)] })
      res.end(body)
    } catch (err) {
      if (err.code === 'ENOENT') return fail(res, 404, 'NOT_FOUND', '资源不存在')
      fail(res, 503, 'BACKEND_UNAVAILABLE', 'MySQL 后端不可用，请检查服务，刷新后核对订单')
    }
  })
}

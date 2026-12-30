import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppError, conflict, invalid, notFound, forbidden, unauthorized } from './errors.js'
import { iso } from './time.js'

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' }

export function createRouter() {
  const routes = []
  return {
    add(method, pattern, handler, opts = {}) {
      const keys = []
      const source = pattern
        .split('/')
        .map((seg) => {
          if (!seg.startsWith(':')) return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          keys.push(seg.slice(1))
          return '([^/]+)'
        })
        .join('/')
      routes.push({ method, pattern, regex: new RegExp('^' + source + '/?$'), keys, handler, opts })
    },
    match(method, pathname) {
      for (const route of routes) {
        if (route.method !== method) continue
        const m = route.regex.exec(pathname)
        if (!m) continue
        const params = {}
        route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]) })
        return { route, params }
      }
      return null
    },
    routes
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > 64 * 1024) { reject(new AppError(400, 'BAD_REQUEST', '请求体过大')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function parseJson(raw) {
  if (raw == null || raw.trim() === '') return {}
  try {
    const v = JSON.parse(raw)
    return v == null ? {} : v
  } catch {
    throw new AppError(400, 'BAD_REQUEST', '请求格式有误')
  }
}

const BASE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, idempotency-key',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS'
}

function send(res, status, payload, clock) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { ...BASE_HEADERS, 'content-length': Buffer.byteLength(body), 'x-server-time': iso(clock.now()) })
  res.end(body)
}

const ok = (data, traceId) => ({ code: 'OK', message: 'success', data, traceId })

/**
 * 统一请求处理：路由 → 鉴权 → 角色 → 幂等回执 → 业务处理 → 统一响应包
 * 响应包：{ code, message, data, traceId }；错误同样带 code/message，data 为附加信息（如冲突候选）。
 */
export async function handleRequest(req, res, router, deps) {
  const { clock, auth } = deps
  const traceId = randomUUID()
  if (req.method === 'OPTIONS') {
    res.writeHead(204, BASE_HEADERS)
    res.end()
    return
  }
  try {
    const url = new URL(req.url, 'http://localhost')
    const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname
    if (req.method === 'GET') {
      let rel = null
      if (pathname === '/') rel = 'index.html'
      else if (pathname === '/console') rel = 'console.html'
      else if (pathname === '/app.js' || pathname === '/app.css') rel = pathname.slice(1)
      else if (pathname.startsWith('/assets/')) rel = pathname.slice(1)
      if (rel) {
        const file = path.normalize(path.join(PUBLIC_DIR, rel))
        if (file.startsWith(PUBLIC_DIR) && existsSync(file) && statSync(file).isFile()) {
          const buf = readFileSync(file)
          res.writeHead(200, {
            'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'content-length': buf.length,
            'cache-control': rel.startsWith('assets/') ? 'public, max-age=300' : 'no-store'
          })
          res.end(buf)
          return
        }
      }
    }
    const found = router.match(req.method, pathname)
    if (!found) notFound('NOT_FOUND', '接口不存在')
    const { route, params } = found
    const opts = route.opts

    let actor = null
    let role = null
    if (opts.auth !== false) {
      const principal = auth.authenticate(req.headers['authorization'])
      if (!principal) unauthorized()
      actor = principal.userId
      role = principal.role
    }
    if (opts.role && role !== opts.role) forbidden()

    const raw = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : ''
    const body = raw ? parseJson(raw) : {}
    const query = Object.fromEntries(url.searchParams.entries())

    const run = () => route.handler({ params, query, body, actor, role, headers: req.headers, req })

    let data
    if (opts.idempotent) {
      const key = req.headers['idempotency-key']
      if (!key || !UUID_RE.test(String(key))) invalid('IDEMPOTENCY_KEY_REQUIRED', '请提供 UUID 请求标识')
      const t = clock.now()
      const digest = createHash('sha256').update(`${req.method}\n${pathname}\n${JSON.stringify(body ?? null)}`).digest('hex')
      const existing = deps.db.prepare('SELECT digest, response_json, expires_at FROM command_receipt WHERE actor = ? AND request_id = ?').get(actor, key)
      if (existing && existing.expires_at > t) {
        if (existing.digest !== digest) conflict('IDEMPOTENCY_KEY_REUSED', '请求标识已被其他操作使用')
        data = JSON.parse(existing.response_json)
      } else {
        data = run()
        deps.db.prepare('INSERT OR REPLACE INTO command_receipt(actor, request_id, digest, response_json, expires_at) VALUES (?,?,?,?,?)')
          .run(actor, key, digest, JSON.stringify(data ?? null), t + 24 * 3600 * 1000)
        deps.db.prepare('DELETE FROM command_receipt WHERE expires_at <= ?').run(t)
      }
    } else {
      data = run()
    }
    send(res, 200, ok(data, traceId), clock)
  } catch (err) {
    if (err instanceof AppError) {
      send(res, err.status, { code: err.code, message: err.message, data: err.data ?? null, traceId }, clock)
      return
    }
    console.error('[INTERNAL_ERROR]', traceId, err)
    send(res, 500, { code: 'INTERNAL_ERROR', message: '服务异常，请提供追踪号', data: null, traceId }, clock)
  }
}

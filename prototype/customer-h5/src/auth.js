import { randomBytes, randomUUID } from 'node:crypto'
import { tx } from './db.js'
import { forbidden, invalid, unauthorized, notFound } from './errors.js'
import { iso, MINUTE_MS } from './time.js'

const ACCESS_TTL_MS = 30 * MINUTE_MS
const REFRESH_TTL_MS = 7 * 24 * 60 * MINUTE_MS

export function maskPhone(phone) {
  if (!phone) return null
  const digits = String(phone)
  if (digits.length < 7) return '****'
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`
}

export function profileView(c) {
  const phone = c.phone || null
  const authorized = !!c.phone_authorized && !!phone
  return {
    id: c.id,
    role: 'CUSTOMER',
    code: c.code,
    nickname: c.nickname,
    phoneAuthorized: authorized,
    phoneMasked: authorized ? maskPhone(phone) : null,
    phoneLast4: authorized ? phone.slice(-4) : null
  }
}

export function createAuthService({ db, clock }) {
  const now = () => clock.now()
  const customerById = (id) => db.prepare('SELECT * FROM customer WHERE id = ?').get(id) ?? null

  function issue(userId, role, t) {
    const accessToken = 'at_' + randomBytes(18).toString('hex')
    const refreshToken = 'rt_' + randomBytes(18).toString('hex')
    const ins = db.prepare('INSERT INTO session_token(token, user_id, role, expires_at) VALUES (?,?,?,?)')
    ins.run(accessToken, userId, role, t + ACCESS_TTL_MS)
    ins.run(refreshToken, userId, role, t + REFRESH_TTL_MS)
    return { accessToken, refreshToken, tokenType: 'Bearer', expiresIn: Math.floor(ACCESS_TTL_MS / 1000) }
  }

  /** 模拟微信登录：code 为四位数字账号；首次登录自动建档（与仓库 MockWechatAuthGateway 一致） */
  function wxLogin(input) {
    const code = typeof input?.code === 'string' ? input.code.trim() : String(input?.code ?? '').trim()
    if (!/^[0-9]{4}$/.test(code)) invalid('MOCK_CODE_INVALID', '请输入四位模拟账号')
    return tx(db, () => {
      const t = now()
      let c = db.prepare('SELECT * FROM customer WHERE code = ?').get(code) ?? null
      if (!c) {
        const id = 'wx-' + code
        db.prepare('INSERT INTO customer(id, code, nickname, phone, phone_authorized) VALUES (?,?,?,NULL,0)').run(id, code, '球友' + code)
        c = customerById(id)
      }
      return { ...issue(c.id, 'CUSTOMER', t), user: profileView(c), serverTime: iso(t) }
    })
  }

  function refresh(input) {
    const token = typeof input?.refreshToken === 'string' ? input.refreshToken : ''
    if (!token.startsWith('rt_')) unauthorized('AUTH_TOKEN_INVALID', '请重新登录')
    return tx(db, () => {
      const t = now()
      const row = db.prepare('SELECT * FROM session_token WHERE token = ? AND role = ?').get(token, 'CUSTOMER')
      if (!row || row.expires_at <= t) unauthorized('AUTH_REFRESH_EXPIRED', '登录已过期，请重新登录')
      db.prepare('DELETE FROM session_token WHERE token = ?').run(token)
      const c = customerById(row.user_id)
      if (!c) unauthorized()
      return { ...issue(c.id, 'CUSTOMER', t), user: profileView(c), serverTime: iso(t) }
    })
  }

  /** 校验 Authorization 头，返回 { userId, role } 或 null */
  function authenticate(header) {
    if (!header || !String(header).startsWith('Bearer ')) return null
    const token = String(header).slice(7).trim()
    if (!token.startsWith('at_')) return null
    const row = db.prepare('SELECT * FROM session_token WHERE token = ?').get(token)
    if (!row || row.expires_at <= now()) return null
    return { userId: row.user_id, role: row.role, token }
  }

  function logout(header) {
    const auth = authenticate(header)
    if (auth) db.prepare('DELETE FROM session_token WHERE token = ?').run(auth.token)
    return true
  }

  function me(actor) {
    const c = customerById(actor)
    if (!c) notFound('CUSTOMER_NOT_FOUND', '找不到顾客')
    return { user: profileView(c), serverTime: iso(now()) }
  }

  /** 微信手机号授权（模拟）：把传入的手机号绑定到当前顾客，只对外返回脱敏号码与尾号 */
  function authorizePhone(actor, input) {
    const code = typeof input?.code === 'string' ? input.code.trim() : ''
    if (!/^1[3-9][0-9]{9}$/.test(code)) invalid('PHONE_CODE_INVALID', '手机号授权失败，请重试')
    return tx(db, () => {
      const t = now()
      const c = customerById(actor)
      if (!c) forbidden('FORBIDDEN', '仅顾客账号可操作')
      db.prepare('UPDATE customer SET phone = ?, phone_authorized = 1 WHERE id = ?').run(code, actor)
      db.prepare('INSERT INTO audit_log(id, actor, action, target, before_value, after_value, reason, at) VALUES (?,?,?,?,?,?,NULL,?)')
        .run(randomUUID(), actor, 'PHONE_AUTHORIZED', actor, c.phone_authorized ? 'AUTHORIZED' : 'NONE', maskPhone(code), t)
      return { user: profileView(customerById(actor)), serverTime: iso(t) }
    })
  }

  function updateNickname(actor, input) {
    const raw = input?.nickname
    const nickname = typeof raw === 'string' ? raw.trim() : ''
    if (nickname.length < 1 || nickname.length > 20) invalid('NICKNAME_INVALID', '微信名需为 1-20 个字')
    return tx(db, () => {
      const t = now()
      const c = customerById(actor)
      if (!c) forbidden('FORBIDDEN', '仅顾客账号可操作')
      db.prepare('UPDATE customer SET nickname = ? WHERE id = ?').run(nickname, actor)
      return { user: profileView(customerById(actor)), serverTime: iso(t) }
    })
  }

  return { wxLogin, refresh, authenticate, logout, me, authorizePhone, updateNickname, customerById, profileView, maskPhone }
}

/** 业务错误：HTTP 状态码 + 业务码 + 中文提示（与项目 docs/api.md 的 409/422/403/404/401 语义一致） */
export class AppError extends Error {
  constructor(status, code, message, data = null) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.code = code
    this.data = data
  }
}

/** 409：当前状态不允许（并发、重复、已变更） */
export function conflict(code, message, data = null) {
  throw new AppError(409, code, message, data)
}

/** 422：入参不合法，需要用户修正 */
export function invalid(code, message) {
  throw new AppError(422, code, message)
}

export function notFound(code, message) {
  throw new AppError(404, code, message)
}

export function unauthorized(code = 'AUTH_TOKEN_INVALID', message = '请重新登录') {
  throw new AppError(401, code, message)
}

export function forbidden(code = 'FORBIDDEN', message = '无操作权限') {
  throw new AppError(403, code, message)
}

/** 把分转成两位小数的元字符串，如 2000 → '20.00' */
export function yuan(cents) {
  if (cents == null) return null
  const n = Math.trunc(cents)
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** 把 '20' / '20.5' / '20.00' 解析为分；非法则抛 422 */
export function cents(input, code = 'AMOUNT_INVALID', message = '金额应为 0 至 999999.99，最多两位小数') {
  if (input == null || String(input).trim() === '') invalid('AMOUNT_REQUIRED', '请填写金额')
  const s = String(input).trim()
  if (!/^[0-9]{1,6}(\.[0-9]{1,2})?$/.test(s)) invalid(code, message)
  const [intPart, frac = ''] = s.split('.')
  return Number(intPart) * 100 + Number((frac + '00').slice(0, 2))
}

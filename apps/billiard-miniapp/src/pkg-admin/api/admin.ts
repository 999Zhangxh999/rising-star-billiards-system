import { ApiError } from '@star/api'

/** 统一错误码读取，便于页面在 409 时刷新、403 时不重试。 */
export function errorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.response.code : undefined
}

const REFRESH_CODES = new Set([
  'TABLE_NOT_AVAILABLE',
  'BUSINESS_DAY_CLOSED',
  'BUSINESS_DAY_NOT_CLOSED',
  'BUSINESS_DAY_MISMATCH',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_KEY_REUSED',
  'TABLE_RESERVATION_PAUSED',
  'PAY_CONFLICT',
])

/** 统一错误提示：409 先提示刷新，422 修正输入，403 越权不重试。 */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const code = error.response.code
    const message = error.response.message || '操作失败'
    if (REFRESH_CODES.has(code)) return `${message}，请刷新后重试`
    if (code === 'AUTH_FORBIDDEN' || code === 'FORBIDDEN' || code === 'ROLE_FORBIDDEN') {
      return '当前账号无此操作权限'
    }
    return message
  }
  return error instanceof Error ? error.message : '连接失败，请检查服务'
}

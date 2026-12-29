import { ApiError } from '@star/api'
import { api } from '../../services/request'
import type { Attendance, Breakdown, TableEdit, TableRow } from '../types'

/**
 * 分包内临时封装：packages/api 尚未提供的方法统一走 api.call。
 * api.call 内部已为所有非 GET 请求生成 UUID Idempotency-Key，并在 token 刷新重试时复用同一 key。
 * 负责人补全 packages/api 后，仅需把此处实现切回 api.admin.*。
 */
function query(params: Record<string, string | number | undefined> = {}) {
  const pairs = Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
  return pairs.length ? '?' + pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&') : ''
}

export const adminApi = {
  breakdown: (kind: 'channels' | 'tables', businessDayId?: string) =>
    api.call<Breakdown[]>(`/admin/reports/${kind}${query({ businessDayId })}`),

  attendance: (businessDayId?: string) =>
    api.call<Attendance[]>(`/admin/attendance${query({ businessDayId })}`),

  createTable: (body: Required<Pick<TableEdit, 'code' | 'type' | 'mapX' | 'mapY'>> & { enabled?: boolean }) =>
    api.call<TableRow>('/admin/tables', 'POST', body),

  editTable: (id: string, body: TableEdit) =>
    api.call<TableRow>(`/admin/tables/${id}`, 'PATCH', body),

  setTableEnabled: (id: string, enabled: boolean) =>
    api.call<TableRow>(`/admin/tables/${id}`, 'PATCH', { enabled }),
}

/** 统一错误提示：409 先提示刷新，422 修正输入，403 越权不重试。 */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const code = error.response.code
    const message = error.response.message || '操作失败'
    if (code === 'TABLE_NOT_AVAILABLE' || code === 'BUSINESS_DAY_CLOSED') {
      return `${message}，请刷新后重试`
    }
    if (code === 'AUTH_FORBIDDEN' || code === 'FORBIDDEN') return '当前账号无此操作权限'
    return message
  }
  return error instanceof Error ? error.message : '连接失败，请检查服务'
}

import Taro from '@tarojs/taro'
import { ApiError, requestId, type Envelope } from '@star/api'
import { api } from '../../services/request'
import type { AdminBooking } from '../utils/bookings'
import { contractModeLabel, mergeLegacyReservations, slicePage, type ContractPage } from './contract-utils'

export { contractModeLabel, mergeLegacyReservations, slicePage }
export type { ContractPage }

declare const API_ORIGIN: string

export interface ReservationsParams {
  businessDayId: string
  status?: string
  page?: number
  size?: number
}

export interface AppealItem {
  appealId: string
  dailyNo?: number
  businessDate?: string
  bookingId: string
  businessDayId?: string | null
  tableCode?: string | null
  name?: string | null
  phoneLast4?: string | null
  ticketNo?: string | null
  reason: string
  reasonText?: string
  description?: string | null
  status: string
  statusText?: string
  refundStatus?: string | null
  createdAt: string
  resolvedAt?: string | null
  resolutionNote?: string | null
}

export interface AppealParams {
  businessDayId?: string
  status?: string
  page?: number
  size?: number
}

export interface AppealResolveInput {
  result: 'ACCEPTED' | 'REJECTED'
  note?: string
}

function queryOf(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
  return pairs.length ? '?' + pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&') : ''
}

/**
 * 仅把「接口不存在」判为降级；403/409/422 等业务错误照常抛出。
 * 当前后端全局异常处理器把 Spring 的 NoResourceFoundException 统一映射为
 * BAD_REQUEST +「请检查路径和请求参数」，故该组合也代表正式契约路径尚未发布。
 */
function isMissingEndpoint(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  const { code, message } = error.response
  if (!code || code === 'NOT_FOUND' || code === 'NO_RESOURCE' || code === 'ENDPOINT_NOT_FOUND') return true
  return code === 'BAD_REQUEST' && message === '请检查路径和请求参数'
}

let supportsAdminReservations: boolean | undefined
let supportsAdminAppeals: boolean | undefined

/** 正式契约 GET /admin/reservations；整合分支未合入时合并 /staff/reservations 还原全量 8 状态。 */
export async function adminReservations(params: ReservationsParams): Promise<ContractPage<AdminBooking>> {
  const page = params.page ?? 1
  const size = params.size ?? 20
  const qs = queryOf({ businessDayId: params.businessDayId, status: params.status, page, size })
  if (supportsAdminReservations !== false) {
    try {
      const result = await api.call<ContractPage<AdminBooking>>('/admin/reservations' + qs)
      supportsAdminReservations = true
      return { ...result, mode: 'new' }
    } catch (error) {
      if (!isMissingEndpoint(error)) throw error
      supportsAdminReservations = false
    }
  }
  if (params.status) {
    const result = await api.call<ContractPage<AdminBooking>>('/staff/reservations' + qs)
    return { ...result, page, size, mode: 'legacy' }
  }
  // /staff/reservations 省略 status 会排除 WAIT_PAY 与 PAY_CLOSED，补齐两路后按创建时间倒序去重。
  const base = queryOf({ businessDayId: params.businessDayId, page: 1, size: 100 })
  const [main, waitPay, payClosed] = await Promise.all([
    api.call<ContractPage<AdminBooking>>('/staff/reservations' + base),
    api.call<ContractPage<AdminBooking>>('/staff/reservations' + base + '&status=WAIT_PAY'),
    api.call<ContractPage<AdminBooking>>('/staff/reservations' + base + '&status=PAY_CLOSED'),
  ])
  return mergeLegacyReservations([main.items, waitPay.items, payClosed.items], page, size)
}

/** 本地演练专用：用模拟顾客令牌独立请求，不覆盖老板登录态。 */
async function mockCustomerRequest<T>(token: string, path: string, method: 'GET' | 'POST' = 'GET', body?: object): Promise<T> {
  const result = await Taro.request<Envelope<T>>({
    url: API_ORIGIN + '/api/v1' + path,
    method,
    data: body,
    header: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    timeout: 10000,
  })
  const envelope = result.data
  if (envelope.code === 'OK') return envelope.data
  throw new ApiError(envelope)
}

async function mockCustomerToken(code: string): Promise<string> {
  const result = await Taro.request<Envelope<{ accessToken: string }>>({
    url: API_ORIGIN + '/api/v1/auth/wx-login',
    method: 'POST',
    data: { code },
    header: { 'Content-Type': 'application/json' },
    timeout: 10000,
  })
  if (result.data.code !== 'OK') throw new ApiError(result.data)
  return result.data.data.accessToken
}

async function mockAppeals(params: AppealParams): Promise<ContractPage<AppealItem>> {
  const page = params.page ?? 1
  const size = params.size ?? 20
  const [token1234, token5678, bookings] = await Promise.all([
    mockCustomerToken('1234'),
    mockCustomerToken('5678').catch(() => ''),
    adminReservations({ businessDayId: params.businessDayId ?? '', page: 1, size: 100 })
      .catch(() => ({ items: [] as AdminBooking[] })),
  ])
  const bookingMap = new Map<string, AdminBooking>()
  bookings.items.forEach(b => bookingMap.set(b.bookingId, b))
  const lists = await Promise.all([
    mockCustomerRequest<{ items: AppealItem[] }>(token1234, '/customer/appeals'),
    token5678 ? mockCustomerRequest<{ items: AppealItem[] }>(token5678, '/customer/appeals') : Promise.resolve({ items: [] }),
  ])
  const byId = new Map<string, AppealItem>()
  for (const item of [...lists[0].items, ...lists[1].items]) {
    const booking = bookingMap.get(item.bookingId)
    byId.set(item.appealId, {
      ...item,
      dailyNo: booking?.dailyNo,
      businessDayId: booking?.businessDayId ?? null,
      tableCode: booking?.tableCode ?? null,
      name: booking?.name ?? null,
      phoneLast4: booking?.phoneLast4 ?? null,
    })
  }
  let rows = [...byId.values()]
  if (params.status) rows = rows.filter(item => item.status === params.status)
  if (params.businessDayId) rows = rows.filter(item => item.businessDayId === params.businessDayId)
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  return slicePage(rows, page, size)
}

/** 正式契约 GET /admin/appeals；本地演练用模拟顾客申诉 + /dev 门店处理接口闭环。 */
export async function adminAppeals(params: AppealParams = {}): Promise<ContractPage<AppealItem>> {
  if (supportsAdminAppeals !== false) {
    try {
      const result = await api.call<ContractPage<AppealItem>>('/admin/appeals' + queryOf({
        businessDayId: params.businessDayId, status: params.status, page: params.page, size: params.size,
      }))
      supportsAdminAppeals = true
      return { ...result, mode: 'new' }
    } catch (error) {
      if (!isMissingEndpoint(error)) throw error
      supportsAdminAppeals = false
    }
  }
  return mockAppeals(params)
}

/** 首页轻量待办数：只探测正式管理员申诉接口，未合入时不触发本地演练请求。 */
export async function pendingAppealsCount(): Promise<number> {
  if (supportsAdminAppeals === false) return 0
  try {
    const result = await api.call<ContractPage<AppealItem>>('/admin/appeals?status=PENDING&page=1&size=1')
    supportsAdminAppeals = true
    return result.total
  } catch (error) {
    if (isMissingEndpoint(error)) {
      supportsAdminAppeals = false
      return 0
    }
    return 0
  }
}

/** 正式契约 GET /admin/appeals/{id}；本地演练从申诉列表定位。 */
export async function appealDetail(appealId: string): Promise<AppealItem> {
  if (supportsAdminAppeals !== false) {
    try {
      const result = await api.call<AppealItem>('/admin/appeals/' + encodeURIComponent(appealId))
      supportsAdminAppeals = true
      return result
    } catch (error) {
      if (!isMissingEndpoint(error)) throw error
      supportsAdminAppeals = false
    }
  }
  const page = await mockAppeals({ page: 1, size: 100 })
  const found = page.items.find(item => item.appealId === appealId)
  if (!found) throw new ApiError({ code: 'APPEAL_NOT_FOUND', message: '申诉不存在', traceId: '', data: null })
  return found
}

/**
 * 正式契约 PATCH /admin/appeals/{id}（UUID Idempotency-Key）。
 * 本地演练 POST /dev/staff/appeals/{id}/resolve（顾客令牌，仅 dev/test 可用）。
 */
export async function resolveAppeal(appealId: string, input: AppealResolveInput, retryKey = requestId()): Promise<AppealItem> {
  if (supportsAdminAppeals !== false) {
    try {
      const result = await api.call<AppealItem>(
        '/admin/appeals/' + encodeURIComponent(appealId), 'PATCH', input, retryKey,
      )
      supportsAdminAppeals = true
      return result
    } catch (error) {
      if (!isMissingEndpoint(error)) throw error
      supportsAdminAppeals = false
    }
  }
  const token = await mockCustomerToken('1234')
  return mockCustomerRequest<AppealItem>(
    token, '/dev/staff/appeals/' + encodeURIComponent(appealId) + '/resolve', 'POST', input,
  )
}


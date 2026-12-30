import { client, type Transport } from './transport'
import type {
  Arrival, Attendance, Board, Booking, Breakdown, Correction, CorrectionInput, Day, GroupInput, Ledger,
  Offer, OfferInput, Order, Overview, Page, Session, Shift, Table, TableInput,
} from './models'
export * from './models'
export * from './transport'

type Filters = Record<string, string | number | undefined>
function query(params: Filters = {}) {
  const pairs = Object.entries(params).filter(([, v]) => v !== undefined)
  return pairs.length ? '?' + pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&') : ''
}

export function createApi(transport: Transport) {
  const { call, refresh } = client(transport)
  const post = <T>(path: string, body: object = {}) => call<T>(path, 'POST', body)
  const editTable = (id: string, data: Partial<TableInput>, key?: string) =>
    call<Table>('/admin/tables/' + id, 'PATCH', data, key)
  async function login(path: string, body: object) {
    const session = await post<Session>(path, body)
    transport.save(session)
    return session
  }
  return {
    call, refresh,
    login: (username: string, password: string) => login('/auth/login', { username, password }),
    mockLogin: (code: string) => login('/auth/wx-login', { code }),
    async logout() {
      const refreshToken = transport.load()?.refreshToken
      try { await post('/auth/logout', refreshToken ? { refreshToken } : {}) }
      finally { transport.save(null) }
    },
    customer: {
      tables: () => call<Board>('/customer/tables'),
      reserve: (tableId: string, name?: string) => post<Booking>('/customer/reservations', { tableId, name }),
      history: (params?: Filters) => call<Page<Booking>>('/customer/reservations' + query(params)),
      detail: (id: string) => call<Booking>('/customer/reservations/' + id),
      cancel: (id: string) => post<Booking>('/customer/reservations/' + id + '/cancel'),
      simulate: (paymentNo: string) => post<Booking>('/dev/payments/' + paymentNo + '/simulate-success'),
    },
    staff: {
      current: () => call<Shift>('/staff/business-days/current'),
      clockIn: () => post<Day>('/staff/attendance/clock-in'),
      clockOut: (body: { allTablesCleared: boolean; noTablesInUse: boolean; lightsOff: boolean }) =>
        post<Day>('/staff/business-days/close-and-clock-out', body),
      tables: () => call<Board>('/staff/tables'),
      pause: (id: string, paused: boolean) => post('/staff/tables/' + id + (paused ? '/pause' : '/resume')),
      bookings: (params?: Filters) => call<Page<Booking>>('/staff/reservations' + query(params)),
      phone: (id: string) => call<{ phone: string }>('/staff/reservations/' + id + '/phone'),
      arrive: (id: string, body: Arrival) =>
        post<{ consumptionOrderId: string; status: string; refundStatus: string | null }>('/staff/reservations/' + id + '/open-session', body),
      refund: (id: string) => post<Booking>('/staff/reservations/' + id + '/refund-deposit'),
      revenue: (id: string, amount: string, reason?: string) =>
        post<Booking>('/staff/reservations/' + id + '/deposit-revenue', { amount, reason }),
      packages: () => call<Offer[]>('/staff/group-packages'),
      allPackages: () => call<Offer[]>('/staff/group-packages?includeDisabled=true'),
      createPackage: (input: OfferInput, key?: string) =>
        call<Offer>('/staff/group-packages', 'POST', input, key),
      editPackage: (id: string, input: Partial<OfferInput>, key?: string) =>
        call<Offer>('/staff/group-packages/' + id, 'PATCH', input, key),
      transfer: (id: string, fromTableId: string, toTableId: string, key?: string) =>
        call<Order>('/staff/consumptions/' + id + '/transfer', 'POST', { fromTableId, toTableId }, key),
      setContinuation: (id: string, continueAsRegular: boolean, key?: string) =>
        call<Order>('/staff/consumptions/' + id + '/continuation', 'PATCH', { continueAsRegular }, key),
      regular: (tableId: string) => post<Order>('/staff/consumptions/regular', { tableId }),
      group: (body: GroupInput) => post<Order>('/staff/consumptions/group', body),
      orders: (params?: Filters) => call<Page<Order>>('/staff/consumptions' + query(params)),
      close: (id: string, actualAmount?: string) => post<Order>('/staff/consumptions/' + id + '/close', { actualAmount }),
      correct: (id: string, field: 'actualAmount' | 'faceAmount', amount: string, reason: string) =>
        call<Order>('/staff/consumptions/' + id + '/amount', 'PATCH', { field, amount, reason }),
      ticket: () => post<{ ticket: string }>('/auth/ws-ticket'),
    },
    admin: {
      tables: () => call<Board>('/admin/tables'),
      editTable,
      createTable: (data: TableInput, key?: string) => call<Table>('/admin/tables', 'POST', data, key),
      setTableEnabled: (id: string, enabled: boolean, key?: string) => editTable(id, { enabled }, key),
      setReservationPaused: (id: string, reservationPaused: boolean, key?: string) =>
        editTable(id, { reservationPaused }, key),
      breakdown: (kind: 'channels' | 'tables', businessDayId?: string) =>
        call<Breakdown[]>('/admin/reports/' + kind + query({ businessDayId })),
      attendance: (businessDayId?: string) => call<Attendance[]>('/admin/attendance' + query({ businessDayId })),
      correct: (input: CorrectionInput, key?: string) => call<Correction>('/admin/corrections', 'POST', input, key),
      corrections: (params: { businessDayId: string; targetId?: string; page?: number; size?: number }) =>
        call<Page<Correction>>('/admin/corrections' + query(params)),
      days: (params?: Filters) => call<Page<Day>>('/admin/business-days' + query(params)),
      overview: (businessDayId?: string) => call<Overview>('/admin/overview' + query({ businessDayId })),
      ledger: (filters?: Filters) => call<Page<Ledger>>('/admin/reports/ledger' + query(filters)),
      deposit: (amount: string) => call<string>('/admin/config/deposit', 'PUT', { amount }),
      actual: (id: string, actualAmount: string, reason?: string, key?: string) =>
        call<Order>('/admin/consumptions/' + id + '/group-actual-amount', 'PATCH', { actualAmount, reason }, key),
    },
  }
}

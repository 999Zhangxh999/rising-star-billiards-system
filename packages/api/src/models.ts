export type Role = 'CUSTOMER' | 'STAFF' | 'ADMIN'
export type Amount = string
export type Timestamp = string
export type Session = {
  user: { id: string; role: Role }
  accessToken: string
  refreshToken: string | null
}
export type Page<T> = { items: T[]; total: number; page: number; size: number }
export interface Table {
  id: string
  code: string
  type: string
  enabled: boolean
  mapX: number
  mapY: number
  status: 'FREE' | 'RESERVED' | 'IN_USE_REGULAR' | 'IN_USE_GROUP' | 'DISABLED'
  canReserve: boolean
  reservationPaused: boolean
  pendingPayment: boolean
  refId: string | null
}
export type Board = { items: Table[]; serverTime: Timestamp; accepting: boolean; depositAmount: Amount }
export type BookingStatus = 'WAIT_PAY' | 'ACTIVE' | 'TIMED_OUT' | 'FULFILLED' | 'FULFILLED_LATE'
  | 'CANCELLED' | 'PAY_CONFLICT' | 'PAY_CLOSED'
export interface Booking {
  bookingId: string
  businessDayId: string
  tableId: string
  tableCode: string
  name: string
  phoneLast4: string
  maskedPhone: string | null
  status: BookingStatus
  depositAmount: Amount
  depositRevenue: Amount | null
  paymentNo: string | null
  createdAt: Timestamp
  paidAt: Timestamp | null
  expiresAt: Timestamp | null
  payDeadline: Timestamp
  refundStatus: string | null
  serverTime: Timestamp
}
export type Day = { id: string; status: 'OPEN' | 'CLOSED'; businessDate: string; openedAt: Timestamp; closedAt: Timestamp | null }
export type Shift = { day: Day | null; onDuty: boolean; serverTime: Timestamp }
export type OfferInput = {
  name: string
  channel: 'MEITUAN' | 'DOUYIN' | 'OTHER'
  minutes: number
  faceAmount: Amount
  enabled?: boolean
}
export type Offer = { id: string; name: string; minutes: number; channel: string; faceAmount: Amount; enabled: boolean }
export type GroupInput = { tableId: string; packageId: string; faceAmount: Amount; oldSystemOpened?: boolean }
export type Arrival = { tableId: string; type: 'REGULAR' } | (GroupInput & { type: 'GROUP' })
export interface Order {
  businessDayId: string
  bookingId: string | null
  packageId: string | null
  packageName: string | null
  plannedMinutes: number | null
  continueAsRegular: boolean
  sourceGroupId: string | null
  id: string
  type: 'REGULAR' | 'GROUP'
  tableId: string
  status: 'IN_USE' | 'CLOSED'
  faceAmount: Amount | null
  actualAmount: Amount | null
  startedAt: Timestamp
  plannedEndAt: Timestamp | null
  endedAt: Timestamp | null
}
export interface Overview {
  businessDayId: string | null
  regularActual: Amount
  groupFace: Amount
  groupActual: Amount
  totalActual: Amount
  depositRevenue: Amount
  unconfirmedGroupCount: number
  orderCount: number
  pendingCorrections: number
  occupiedCount: number
  activeBookingCount: number
  serverTime: Timestamp
}
export type Ledger = Pick<Order, 'id' | 'tableId' | 'startedAt' | 'endedAt' | 'faceAmount' | 'actualAmount'> & {
  type: Order['type'] | 'DEPOSIT'
  status: string
  businessDayId: string
  channel: string
  seconds: number
  needsRevenueCorrection: boolean
}

export type TableInput = Pick<Table, 'code' | 'type' | 'mapX' | 'mapY'>
  & Partial<Pick<Table, 'enabled' | 'reservationPaused'>>
export type Attendance = {
  businessDayId: string
  staffId: string
  clockInAt: Timestamp
  clockOutAt: Timestamp | null
}
export type Breakdown = {
  regularActual: Amount
  groupActual: Amount
  key: string
  orderCount: number
  faceAmount: Amount
  actualAmount: Amount
  seconds: number
}
export const channelLabels: Readonly<Record<string, string>> = {
  REGULAR: '常规消费', MEITUAN: '美团', DOUYIN: '抖音', OTHER: '其他', DEPOSIT: '超时押金',
}
export type CorrectionInput = {
  businessDayId: string
  targetId: string
  field: 'actualAmount' | 'faceAmount' | 'depositRevenue'
  expectedAmount: Amount
  amount: Amount
  reason: string
}
export type Correction = Pick<CorrectionInput, 'businessDayId' | 'targetId' | 'field'> & {
  id: string
  type: Ledger['type']
  oldAmount: Amount | null
  newAmount: Amount
  reason: string | null
  actor: string
  occurredAt: Timestamp
}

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
export type Offer = { id: string; name: string; minutes: number; channel: string; faceAmount: Amount }
export type GroupInput = { tableId: string; packageId: string; faceAmount: Amount; oldSystemOpened: true }
export type Arrival = { tableId: string; type: 'REGULAR' } | (GroupInput & { type: 'GROUP' })
export interface Order {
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
export type Ledger = Omit<Order, 'plannedEndAt' | 'type' | 'status'> & {
  type: Order['type'] | 'DEPOSIT'
  status: string
  channel: string
  seconds: number
  needsRevenueCorrection: boolean
}

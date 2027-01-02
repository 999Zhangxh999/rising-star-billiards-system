export type Role = 'CUSTOMER' | 'STAFF' | 'ADMIN'
export type Amount = string
export type Timestamp = string
export interface RefundTask {
  refundId: string
  bookingId: string
  paymentNo: string
  amount: Amount
  attempts: number
  nextAt: Timestamp
  lastError: string | null
}

export type Session = {
  user: { id: string; role: Role }
  accessToken: string
  refreshToken: string | null
}
export type Page<T> = { items: T[]; total: number; page: number; size: number }
// Format only the permanent server number, never the row position or UUID.
export function dailyNumber(value?: number | null): string {
  return value != null && Number.isSafeInteger(value) && value > 0 ? String(value).padStart(3,'0') : '—'
}
export const MAHJONG_ROOM = 'MJ'
export function tableName(code: string, suffix = ' 号台'): string {
  return code === MAHJONG_ROOM ? '麻将室' : code + suffix
}

export interface Table {
  id: string
  code: string
  type: string
  enabled: boolean
  mapX: number
  mapY: number
  status: 'FREE' | 'RESERVED' | 'IN_USE_REGULAR' | 'IN_USE_GROUP' | 'DISABLED'
  maintenance?: boolean
  hourlyRate?: Amount | null
  canReserve: boolean
  reservationPaused: boolean
  pendingPayment: boolean
  refId: string | null
}
export type Board = { items: Table[]; serverTime: Timestamp; accepting: boolean; depositAmount: Amount }
export type BookingStatus = 'WAIT_PAY' | 'ACTIVE' | 'TIMED_OUT' | 'FULFILLED' | 'FULFILLED_LATE'
  | 'CANCELLED' | 'PAY_CONFLICT' | 'PAY_CLOSED'
export interface Booking {
  dailyNo: number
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
  cancelledAt: Timestamp | null
  fulfilledAt: Timestamp | null
  timedOutAt: Timestamp | null
  conflictReason: string | null
  paidAt: Timestamp | null
  expiresAt: Timestamp | null
  payDeadline: Timestamp
  refundStatus: string | null
  serverTime: Timestamp
}
export type Day = { id: string; status: 'OPEN' | 'CLOSED'; businessDate: string; openedAt: Timestamp; closedAt: Timestamp | null }
export type Shift = { day: Day | null; onDuty: boolean; serverTime: Timestamp }
export type OfferInput = {
  applicableType: string
  name: string
  channel: 'MEITUAN' | 'DOUYIN' | 'OTHER'
  minutes: number
  faceAmount: Amount
  enabled?: boolean
}
export type Offer = { applicableType?: string | null; id: string; name: string; minutes: number; channel: string; faceAmount: Amount; enabled: boolean }
export type GroupInput = { tableId: string; packageId: string; faceAmount: Amount; oldSystemOpened?: boolean }
export type Arrival = { tableId: string; type: 'REGULAR' } | (GroupInput & { type: 'GROUP' })
export type Transfer = {
  orderId: string; fromTableId: string; toTableId: string; movedAt: Timestamp
  actor: string; fromRate: Amount | null
}
export interface Order {
  dailyNo: number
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
  status: 'IN_USE' | 'CLOSED' | 'VOIDED'
  voidBy?: string | null
  voidReason?: string | null
  applicableType?: string | null
  hourlyRate?: Amount | null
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
export type Ledger = Pick<Order, 'dailyNo' | 'id' | 'tableId' | 'startedAt' | 'endedAt' | 'faceAmount' | 'actualAmount'> & {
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
export type ReportBreakdown = Breakdown & { regularActual: Amount; groupActual: Amount }
export type Breakdown = {
  unconfirmedGroupCount?: number
  regularActual?: Amount
  groupActual?: Amount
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
  dailyNo: number
  oldAmount: Amount | null
  newAmount: Amount
  reason: string | null
  actor: string
  occurredAt: Timestamp
}

export type AppealStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED'
export type AppealReason = 'OVERDUE_DISPUTE' | 'REFUND_NOT_RECEIVED'
export type AppealInput = { reason: AppealReason; description?: string }
export type AppealDecision = { result: Exclude<AppealStatus, 'PENDING'>; note?: string }
export type AppealFilters = { businessDayId?: string; status?: AppealStatus; page?: number; size?: number }
export type BookingFilters = { businessDayId: string; status?: BookingStatus; page?: number; size?: number }
export type AdminBooking = Omit<Booking, 'maskedPhone' | 'paymentNo' | 'serverTime'> & {
  appealId: string | null
  appealStatus: AppealStatus | null
}
export type AppealRecord = {
  appealId: string
  bookingId: string
  reason: AppealReason
  description: string | null
  status: AppealStatus
  createdAt: Timestamp
  resolvedAt: Timestamp | null
  resolutionNote: string | null
}
export type ManagedAppeal = AppealRecord &
  Pick<Booking, 'businessDayId' | 'tableCode' | 'name' | 'phoneLast4' | 'depositAmount' | 'refundStatus'> &
  { resolvedBy: string | null; dailyNo: number; businessDate: string }
export type CustomerAppeal = AppealRecord & { ticketNo: string; statusText: string; reasonText: string }
export type TableTypeInfo = { typeCode: string; typeLabel: string; ballKind: string }
export type Ticket = Booking & TableTypeInfo & {
  ticketNo: string
  statusText: string
  depositState: string
  depositStateText: string
  canAppeal: boolean
  canPay: boolean
  canCancel: boolean
  appealReasons: AppealReason[]
  appeal: CustomerAppeal | null
  payRemainingSeconds: number | null
  remainingSeconds: number | null
}
export type CustomerProfile = {
  id: string; role: 'CUSTOMER'; code: string; nickname: string
  phoneAuthorized: boolean; phoneMasked: string | null; phoneLast4: string | null
}
export type ProfileResult = { user: CustomerProfile; serverTime: Timestamp }
export type StoreInfo = {
  counterOnline: boolean; bookingWindowOpen: boolean; bookingHint: string; hours: string
  name: string; status: 'OPEN' | 'CLOSED'; statusText: string; accepting: boolean
  depositAmount: Amount; payMinutes: number; holdMinutes: number
}
export type StorePage = {
  store: StoreInfo; notice: { seq: number; title: string; body: string }[]
  bookingRules: string[]; serverTime: Timestamp
}
export type ActiveSummary = Pick<Booking, 'dailyNo' | 'bookingId' | 'tableId' | 'tableCode' | 'status' | 'expiresAt' | 'payDeadline' | 'depositAmount'>
  & TableTypeInfo & { ticketNo: string; remainingSeconds: number; remainingLabel: string }
export type CustomerHome = StorePage & ProfileResult & { active: ActiveSummary | null; queueCount: number }
export type MapTable = Pick<Table, 'id' | 'code' | 'enabled' | 'reservationPaused' | 'canReserve' | 'mapX' | 'mapY' | 'pendingPayment'> & TableTypeInfo & {
  state: 'FREE' | 'HELD' | 'OCCUPIED' | 'RESERVED' | 'PAUSED' | 'CLOSED'
  stateText: string; action: string; blockReason: string | null; remainingSeconds: number | null
}
export type TableMap = {
  businessDate: string; accepting: boolean; store: StoreInfo; myActive: ActiveSummary | null
  canReserve: boolean; tables: MapTable[]; serverTime: Timestamp
}
export type CustomerTable = MapTable & Pick<StoreInfo, 'depositAmount' | 'holdMinutes' | 'payMinutes' | 'accepting'>
  & { myActive: ActiveSummary | null; bookingRules: string[]; serverTime: Timestamp }

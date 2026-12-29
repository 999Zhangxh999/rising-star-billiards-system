import type { Amount, Ledger, Table, Timestamp } from '@star/api'

export type { Amount, Ledger, Table, Timestamp }

/** GET /api/v1/admin/reports/{channels|tables} */
export interface Breakdown {
  key: string
  orderCount: number
  faceAmount: Amount
  actualAmount: Amount
  seconds: number
}

/** GET /api/v1/admin/attendance */
export interface Attendance {
  businessDayId: string
  staffId: string
  clockInAt: Timestamp
  clockOutAt: Timestamp | null
}

/** POST/PATCH /admin/tables 返回的 Row（不含 status/canReserve）；GET /admin/tables 返回 Table View。 */
export interface TableRow {
  id: string
  code: string
  type: string
  mapX: number
  mapY: number
  enabled: boolean
  reservationPaused: boolean
  kind: string | null
  refId: string | null
}

export interface TableEdit {
  code?: string
  type?: string
  mapX?: number
  mapY?: number
  enabled?: boolean
}

export type ChannelKey = 'REGULAR' | 'MEITUAN' | 'DOUYIN' | 'DEPOSIT' | 'OTHER_GROUP'

export interface ChannelDisplay {
  key: ChannelKey
  label: string
  amount: Amount
  percent: string
  orderCount: number
}

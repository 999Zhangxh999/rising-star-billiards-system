import type { Amount, Ledger, Table, Timestamp } from '@star/api'

export type {
  Amount, Attendance, Breakdown, Correction, CorrectionInput, Ledger, Table, TableInput, Timestamp,
} from '@star/api'

export type ChannelKey = 'REGULAR' | 'MEITUAN' | 'DOUYIN' | 'DEPOSIT' | 'OTHER_GROUP'

export interface ChannelDisplay {
  key: ChannelKey
  label: string
  amount: Amount
  percent: string
  orderCount: number
}

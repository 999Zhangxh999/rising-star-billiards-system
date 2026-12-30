import type { TagTone } from '../components/StatusTag'

export interface AppealStatusOption {
  key?: string
  label: string
}

export const APPEAL_STATUS_OPTIONS: AppealStatusOption[] = [
  { key: undefined, label: '全部状态' },
  { key: 'PENDING', label: '待处理' },
  { key: 'ACCEPTED', label: '已同意' },
  { key: 'REJECTED', label: '已驳回' },
]

const APPEAL_STATUS: Record<string, { label: string; tone: TagTone }> = {
  PENDING: { label: '待处理', tone: 'warn' },
  ACCEPTED: { label: '已同意', tone: 'success' },
  REJECTED: { label: '已驳回', tone: 'neutral' },
}

const REASON_LABEL: Record<string, string> = {
  OVERDUE_DISPUTE: '超时扣款异议',
  REFUND_NOT_RECEIVED: '退款未到账',
}

export function appealStatusOf(status: string): { label: string; tone: TagTone } {
  return APPEAL_STATUS[status] ?? { label: status, tone: 'neutral' }
}

export function appealReasonOf(reason: string, reasonText?: string): string {
  return reasonText || REASON_LABEL[reason] || reason
}

/** 退款中不等于已到账：只有 SUCCESS 才冲减原营业日押金收入。 */
export function appealRefundText(status: string | null | undefined): string {
  if (!status) return '未产生退款'
  if (status === 'REFUNDING') return '退款中（未冲减原日）'
  if (status === 'SUCCESS') return '已到账（冲减原日）'
  if (status === 'FAILED') return '退款失败'
  return status
}

export function appealOutcomeText(status: string, refundStatus?: string | null): string {
  if (status === 'PENDING') return '待核实处理'
  if (status === 'REJECTED') return '驳回为最终决定，不可再次申诉'
  if (status === 'ACCEPTED' && !refundStatus) return '已同意退款（到账状态以退款单为准）'
  return appealRefundText(refundStatus)
}

export function validAppealNote(note: string): boolean {
  return Array.from(note.trim()).length <= 200
}

export function maskedAppealPhone(phoneLast4: string | null | undefined): string {
  return phoneLast4 ? `****${phoneLast4}` : '—'
}

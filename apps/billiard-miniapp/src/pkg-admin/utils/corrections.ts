import type { Correction, CorrectionInput, Ledger } from '@star/api'
import { normalizeMoneyInput } from './money'

export interface CorrectionFieldOption {
  field: CorrectionInput['field']
  label: string
  expected: string | null
  tip: string
}

/** 按账目类型给出允许的更正字段。expectedAmount 一律取选中列原值。 */
export function correctionOptions(row: Ledger): CorrectionFieldOption[] {
  if (row.type === 'DEPOSIT') {
    return [{
      field: 'depositRevenue',
      label: '扣留押金收入',
      expected: row.actualAmount,
      tip: '上限为原押金；已退款的押金收入只能更正为 ¥0.00',
    }]
  }
  if (row.type === 'GROUP') {
    return [
      {
        field: 'faceAmount',
        label: '表面金额',
        expected: row.faceAmount,
        tip: '团购表面金额，更正后原营业日统计同步更新',
      },
      {
        field: 'actualAmount',
        label: '已确认实收',
        expected: row.actualAmount,
        tip: '未确认实收请先用「补录实收」确认，已确认的 ¥0.00 可在这里更正',
      },
    ]
  }
  return [{
    field: 'actualAmount',
    label: '实收金额',
    expected: row.actualAmount,
    tip: '常规单只允许更正实收金额，金额归原营业日',
  }]
}

export function correctionFieldLabel(field: Correction['field']): string {
  if (field === 'faceAmount') return '表面金额'
  if (field === 'depositRevenue') return '扣留押金收入'
  return '实收金额'
}

export function correctionTypeLabel(type: Correction['type']): string {
  if (type === 'GROUP') return '团购'
  if (type === 'DEPOSIT') return '超时押金'
  return '常规消费'
}

/** 服务端时间带 +08:00 偏移，仅截取展示，不用于推算营业日。 */
export function formatCorrectionTime(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value)
  return match ? `${match[1]} ${match[2]}` : value
}

export interface CorrectionDraftResult {
  input?: CorrectionInput
  error?: string
}

/** 生成 POST /admin/corrections 请求体；传最终金额而非差额，原因必填且不超过 200 字。 */
export function buildCorrectionInput(
  row: Ledger,
  field: CorrectionInput['field'],
  amountText: string,
  reasonText: string,
): CorrectionDraftResult {
  const option = correctionOptions(row).find(o => o.field === field)
  if (!option) return { error: '该账目不支持更正此字段' }
  if (option.expected == null) return { error: '原值未确认，请先补录实收' }
  const amount = normalizeMoneyInput(amountText)
  if (!amount || !/^\d{1,6}(?:\.\d{1,2})?$/.test(amount)) {
    return { error: '金额应为 0 至 999999.99，最多两位小数' }
  }
  if (field==='depositRevenue' && (!row.needsRevenueCorrection || amount!=='0.00')) {
    return {error:'仅已退款但尚未冲减的押金可以更正为零'}
  }
  const reason = reasonText.trim()
  if (!reason || reason.length > 200) return { error: '请填写更正原因（最多 200 字）' }
  if (amount === option.expected) return { error: '新旧金额相同，无需更正' }
  return {
    input: {
      businessDayId: row.businessDayId,
      targetId: row.id,
      field,
      expectedAmount: option.expected,
      amount,
      reason,
    },
  }
}

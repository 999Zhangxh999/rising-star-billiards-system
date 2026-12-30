import { describe, expect, it } from 'vitest'
import {
  APPEAL_STATUS_OPTIONS,
  appealOutcomeText,
  appealReasonOf,
  appealRefundText,
  appealStatusOf,
  maskedAppealPhone,
  validAppealNote,
} from './appeals'

describe('押金申诉展示口径', () => {
  it('状态筛选覆盖全部、待处理、已同意、已驳回', () => {
    expect(APPEAL_STATUS_OPTIONS.map(o => o.key)).toEqual([undefined, 'PENDING', 'ACCEPTED', 'REJECTED'])
    expect(appealStatusOf('PENDING')).toEqual({ label: '待处理', tone: 'warn' })
    expect(appealStatusOf('ACCEPTED').tone).toBe('success')
    expect(appealStatusOf('REJECTED').tone).toBe('neutral')
  })

  it('申诉原因与退款到账状态分列，退款中不冲减原日', () => {
    expect(appealReasonOf('OVERDUE_DISPUTE')).toBe('超时扣款异议')
    expect(appealReasonOf('REFUND_NOT_RECEIVED')).toBe('退款未到账')
    expect(appealReasonOf('CUSTOM', '自定义原因')).toBe('自定义原因')
    expect(appealRefundText('REFUNDING')).toContain('未冲减')
    expect(appealRefundText('SUCCESS')).toContain('冲减原日')
    expect(appealRefundText(null)).toBe('未产生退款')
    expect(appealOutcomeText('REJECTED')).toContain('最终决定')
    expect(appealOutcomeText('ACCEPTED')).toContain('以退款单为准')
    expect(appealOutcomeText('ACCEPTED', 'SUCCESS')).toContain('冲减原日')
  })

  it('处理意见最多 200 字，手机号只展示尾号 4 位', () => {
    expect(validAppealNote('已核对到店记录')).toBe(true)
    expect(validAppealNote('字'.repeat(200))).toBe(true)
    expect(validAppealNote('字'.repeat(201))).toBe(false)
    expect(maskedAppealPhone('1234')).toBe('****1234')
    expect(maskedAppealPhone(null)).toBe('—')
  })
})

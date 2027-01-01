import { describe, expect, it } from 'vitest'
import type { Ledger } from '@star/api'
import { buildCorrectionInput, correctionOptions, formatCorrectionTime } from './corrections'

function row(overrides: Partial<Ledger> = {}): Ledger {
  return {
    id: 'order-1', dailyNo: 1,
    businessDayId: 'day-1',
    tableId: '1',
    type: 'REGULAR',
    channel: 'REGULAR',
    status: 'CLOSED',
    faceAmount: null,
    actualAmount: '90.00',
    startedAt: '2026-12-29T10:00:00+08:00',
    endedAt: '2026-12-29T11:00:00+08:00',
    seconds: 3600,
    needsRevenueCorrection: false,
    ...overrides,
  }
}

describe('correctionOptions', () => {
  it('常规单只允许更正实收', () => {
    expect(correctionOptions(row()).map(o => o.field)).toEqual(['actualAmount'])
  })

  it('团购单可更正表面金额与已确认实收，未确认实收不可选', () => {
    const confirmed = row({ type: 'GROUP', channel: 'MEITUAN', faceAmount: '88.00', actualAmount: '0.00' })
    expect(correctionOptions(confirmed).map(o => [o.field, o.expected])).toEqual([
      ['faceAmount', '88.00'],
      ['actualAmount', '0.00'],
    ])
    const pending = row({ type: 'GROUP', channel: 'MEITUAN', faceAmount: '88.00', actualAmount: null })
    expect(correctionOptions(pending)[1].expected).toBeNull()
  })

  it('押金收入只更正扣留收入', () => {
    expect(correctionOptions(row({ type: 'DEPOSIT', channel: 'DEPOSIT', actualAmount: '20.00' })).map(o => [o.field, o.expected]))
      .toEqual([['depositRevenue', '20.00']])
  })
})

describe('buildCorrectionInput', () => {
  it('传最终金额与原值，原因必填且保留营业日与账目 ID', () => {
    const result = buildCorrectionInput(row(), 'actualAmount', '85.50', ' 核对收款单 ')
    expect(result.input).toEqual({
      businessDayId: 'day-1',
      targetId: 'order-1',
      field: 'actualAmount',
      expectedAmount: '90.00',
      amount: '85.50',
      reason: '核对收款单',
    })
  })

  it('允许更正为零元，拒绝空原因、重复金额与非法金额', () => {
    expect(buildCorrectionInput(row(), 'actualAmount', '0', '退款核销').input?.amount).toBe('0.00')
    expect(buildCorrectionInput(row(), 'actualAmount', '85.00', '  ').error).toContain('原因')
    expect(buildCorrectionInput(row(), 'actualAmount', '90.00', '重复').error).toContain('相同')
    expect(buildCorrectionInput(row(), 'actualAmount', '-1', '负数').error).toContain('金额')
    expect(buildCorrectionInput(row(), 'actualAmount', '12.345', '三位小数').error).toContain('金额')
    expect(buildCorrectionInput(row(), 'actualAmount', '1000000', '超出上限').error).toContain('金额')
  })

  it('未确认实收不能通过错账更正首次确认', () => {
    const pending = row({ type: 'GROUP', channel: 'DOUYIN', faceAmount: '58.00', actualAmount: null })
    expect(buildCorrectionInput(pending, 'actualAmount', '42.00', '补录').error).toContain('未确认')
    expect(buildCorrectionInput(pending, 'faceAmount', '60.00', '价格录错').input).toMatchObject({
      field: 'faceAmount',
      expectedAmount: '58.00',
      amount: '60.00',
    })
  })

  it('拒绝常规单更正不存在的字段', () => {
    expect(buildCorrectionInput(row(), 'faceAmount', '85.00', '错字段').error).toContain('不支持')
  })
})

describe('formatCorrectionTime', () => {
  it('仅截取东八区时间用于展示', () => {
    expect(formatCorrectionTime('2026-12-29T20:15:30+08:00')).toBe('2026-12-29 20:15')
  })
})

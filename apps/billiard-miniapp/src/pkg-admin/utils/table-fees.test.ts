import { describe, expect, it } from 'vitest'
import type { Breakdown, Ledger, Table } from '../types'
import { buildTableFeeRows, sumTableFees } from './table-fees'

function row(patch: Partial<Ledger>): Ledger {
  return {
    id: 'o1',
    tableId: '1',
    type: 'GROUP',
    channel: 'MEITUAN',
    status: 'CLOSED',
    faceAmount: '88.00',
    actualAmount: '60.00',
    startedAt: '2026-12-29T14:30:00+08:00',
    seconds: 3600,
    ...patch,
  } as Ledger
}

const tables = [
  { id: '1', code: '01' },
  { id: '2', code: '02' },
] as Table[]

describe('单台台费按平台显示价与常规消费分列', () => {
  it('团购按平台显示价计入台费，团购营收按实际到账入账', () => {
    const ledgerRows = [
      row({ id: 'g1', tableId: '1', faceAmount: '88.00', actualAmount: '60.00' }),
      row({ id: 'r1', tableId: '1', type: 'REGULAR', channel: 'REGULAR', faceAmount: null, actualAmount: '138.50' }),
      row({ id: 'r2', tableId: '1', type: 'REGULAR', channel: 'REGULAR', faceAmount: null, actualAmount: '0.10' }),
    ]
    const breakdowns: Breakdown[] = [
      { key: '1', orderCount: 3, faceAmount: '88.00', actualAmount: '198.60', seconds: 7200 },
    ]
    const [fee] = buildTableFeeRows(ledgerRows, breakdowns, tables)
    expect(fee.groupFaceAmount).toBe('88.00')
    expect(fee.regularActualAmount).toBe('138.60')
    expect(fee.tableFeeAmount).toBe('226.60')
    expect(fee.groupActualAmount).toBe('60.00')
    expect(fee.actualAmount).toBe('198.60')
    expect(fee.hasUnconfirmedGroup).toBe(false)
  })

  it('未确认团购实收不计收入但台费仍按平台显示价计入', () => {
    const ledgerRows = [row({ id: 'g1', faceAmount: '58.00', actualAmount: null })]
    const breakdowns: Breakdown[] = [
      { key: '1', orderCount: 1, faceAmount: '58.00', actualAmount: '0.00', seconds: 1200 },
    ]
    const [fee] = buildTableFeeRows(ledgerRows, breakdowns, tables)
    expect(fee.groupFaceAmount).toBe('58.00')
    expect(fee.tableFeeAmount).toBe('58.00')
    expect(fee.groupActualAmount).toBe('0.00')
    expect(fee.hasUnconfirmedGroup).toBe(true)
  })

  it('超时押金不计入台费，台费合计按整数分汇总', () => {
    const ledgerRows = [
      row({ id: 'g1', tableId: '1', faceAmount: '88.00', actualAmount: '40.00' }),
      row({ id: 'd1', tableId: '1', type: 'DEPOSIT', channel: 'DEPOSIT', faceAmount: null, actualAmount: '20.00' }),
      row({ id: 'g2', tableId: '2', faceAmount: '58.00', actualAmount: '0.00' }),
    ]
    const breakdowns: Breakdown[] = [
      { key: '1', orderCount: 1, faceAmount: '88.00', actualAmount: '40.00', seconds: 1800 },
      { key: '2', orderCount: 1, faceAmount: '58.00', actualAmount: '0.00', seconds: 1200 },
    ]
    const rows = buildTableFeeRows(ledgerRows, breakdowns, tables)
    expect(rows.map(r => r.code)).toEqual(['01', '02'])
    expect(rows[0].tableFeeAmount).toBe('88.00')
    expect(sumTableFees(rows)).toBe('146.00')
  })
})

it('换台使用服务端分摊结果，不能把整单金额重复算给最后一张台', () => {
  const [fee] = buildTableFeeRows([row({})], [{
    key:'1', seconds:600, orderCount:1, faceAmount:'22.00', regularActual:'0.00',
    groupActual:'15.00', actualAmount:'15.00', unconfirmedGroupCount:0,
  }],tables)
  expect(fee.tableFeeAmount).toBe('22.00')
  expect(fee.groupActualAmount).toBe('15.00')
  expect(fee.actualAmount).toBe('15.00')
})

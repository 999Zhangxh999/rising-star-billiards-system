import { describe, expect, it } from 'vitest'
import type { Ledger } from '@star/api'
import { buildLedgerCsv, ledgerFileName } from './export'

function row(patch: Partial<Ledger>): Ledger {
  return {
    id: 'o1', dailyNo: 3,
    tableId: '1',
    type: 'GROUP',
    channel: 'MEITUAN',
    status: 'CLOSED',
    faceAmount: '88.00',
    actualAmount: null,
    startedAt: '2026-12-29T14:30:00+08:00',
    seconds: 3900,
    ...patch,
  } as Ledger
}

describe('pkg-admin 账目导出', () => {
  it('带 BOM 与表头，团购未确认不被写成 0.00', () => {
    const csv = buildLedgerCsv([row({})], '12月29日', { '1': '01' })
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe('营业日,单号,球台,类型,开始时间,时长(分钟),表面金额,实收金额,状态')
    expect(lines[1]).toBe('12月29日,消费单 003,01号台,美团,14:30,65,88.00,待确认,已结束')
  })

  it('确认到账零元输出 0.00，常规单表面金额留空', () => {
    const csv = buildLedgerCsv([
      row({ actualAmount: '0.00' }),
      row({ type: 'REGULAR', channel: 'REGULAR', faceAmount: null, actualAmount: '138.50' }),
    ], '12月29日', { '1': '01' })
    const lines = csv.slice(1).split('\r\n')
    expect(lines[1]).toContain('88.00,0.00,已结束')
    expect(lines[2]).toBe('12月29日,消费单 003,01号台,常规消费,14:30,65,,138.50,已结束')
  })

  it('超时押金单列且不输出表面金额', () => {
    const csv = buildLedgerCsv([row({ type: 'DEPOSIT', channel: 'DEPOSIT', faceAmount: null, actualAmount: '20.00' })], '12月29日', {})
    const lines = csv.slice(1).split('\r\n')
    expect(lines[1]).toBe('12月29日,预约单 003,未关联球台,超时押金,14:30,65,,20.00,押金收入')
  })

  it('特殊字符按 CSV 规则转义', () => {
    const csv = buildLedgerCsv([row({})], '12月29日', { '1': '01,"A"' })
    expect(csv).toContain('"01,""A""号台"')
  })

  it('文件名保留营业日、球台与渠道筛选信息并剔除非法字符', () => {
    expect(ledgerFileName('12月29日', '01')).toBe('账目-12月29日-01号台.csv')
    expect(ledgerFileName('12月29日')).toBe('账目-12月29日-全部球台.csv')
    expect(ledgerFileName('12月29日', undefined, '美团')).toBe('账目-12月29日-全部球台-美团.csv')
  })
})

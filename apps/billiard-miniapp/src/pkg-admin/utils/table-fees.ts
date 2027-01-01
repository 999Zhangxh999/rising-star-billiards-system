import type { Breakdown, Ledger, Table } from '../types'
import { fromCents, sumCents } from './money'

export interface TableFeeRow {
  tableId: string
  code: string
  orderCount: number
  seconds: number
  /** 团购平台显示价合计，按 PRD 计入单台台费 */
  groupFaceAmount: string
  /** 常规消费实收，与团购在单台台费中分列 */
  regularActualAmount: string
  /** 单台台费合计 = 团购平台显示价 + 常规消费 */
  tableFeeAmount: string
  /** 团购已确认实际到账，营业收入按实收口径统计 */
  groupActualAmount: string
  /** 服务端按台汇总的实收（含常规与团购已确认实收，不含押金） */
  actualAmount: string
  /** 存在未确认到账的团购单；台费仍按平台显示价计入 */
  hasUnconfirmedGroup: boolean
}

/**
 * 按 PRD 5.4 / R7 / R18 拆分单台台费：
 * 团购按平台显示价计入台费并与常规消费分列，团购营收按实际到账金额入账。
 * 每台球台的营业收入（actualAmount）仍取服务端 breakdown，不用分页账目推导收入总额。
 */
export function buildTableFeeRows(
  ledgerRows: Ledger[],
  breakdowns: Breakdown[],
  tables: Table[],
): TableFeeRow[] {
  const codeMap = new Map<string, string>()
  tables.forEach(t => codeMap.set(t.id, t.code))
  const byTable = new Map<string, Ledger[]>()
  for (const row of ledgerRows) {
    if (row.type === 'DEPOSIT') continue
    const list = byTable.get(row.tableId) ?? []
    list.push(row)
    byTable.set(row.tableId, list)
  }
  return breakdowns.map(b => {
    const rows = byTable.get(b.key) ?? []
    const groupRows = rows.filter(r => r.type === 'GROUP')
    const regularActualAmount = b.regularActual ?? fromCents(sumCents(
      rows.filter(r => r.type === 'REGULAR').map(r => r.actualAmount),
    ))
    const groupFaceAmount = b.groupActual != null ? b.faceAmount : fromCents(sumCents(groupRows.map(r => r.faceAmount)))
    const groupActualAmount = b.groupActual ?? fromCents(sumCents(groupRows.map(r => r.actualAmount)))
    const tableFeeAmount = fromCents(sumCents([groupFaceAmount, regularActualAmount]))
    return {
      tableId: b.key,
      code: codeMap.get(b.key) ?? b.key,
      orderCount: b.orderCount,
      seconds: b.seconds,
      groupFaceAmount,
      regularActualAmount,
      tableFeeAmount,
      groupActualAmount,
      actualAmount: b.actualAmount,
      hasUnconfirmedGroup: b.unconfirmedGroupCount != null ? b.unconfirmedGroupCount>0 : groupRows.some(r => r.actualAmount == null),
    }
  }).sort((a, b) => a.code.localeCompare(b.code))
}

/** 单台台费合计按整数分相加，避免浮点误差。 */
export function sumTableFees(rows: TableFeeRow[]): string {
  return fromCents(sumCents(rows.map(r => r.tableFeeAmount)))
}

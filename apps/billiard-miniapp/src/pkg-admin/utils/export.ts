import { dailyNumber, tableName } from '@star/api'
import type { Ledger } from '@star/api'
import { formatClock, formatMoney, ledgerTypeLabel } from './money'

const HEADER = ['营业日', '单号', '球台', '类型', '开始时间', '时长(分钟)', '表面金额', '实收金额', '状态']

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

/**
 * 导出账目为 CSV 文本。金额保持字符串语义，团购未确认输出「待确认」而非 0.00；
 * 免费练球与未开台预约不在服务端账目中，天然不产生导出记录。
 */
export function buildLedgerCsv(
  rows: Ledger[],
  dayLabel: string,
  tableMap: Record<string, string>,
): string {
  const lines = [HEADER.join(',')]
  for (const row of rows) {
    const status = row.type === 'DEPOSIT' ? '押金收入' : row.status === 'CLOSED' ? '已结束' : '使用中'
    const cells = [
      dayLabel,
      (row.type==='DEPOSIT'?'预约单 ':'消费单 ')+dailyNumber(row.dailyNo),
      row.tableId==='UNALLOCATED'?'待分摊':tableMap[row.tableId] ? tableName(tableMap[row.tableId], '号台') : '未关联球台',
      ledgerTypeLabel(row.type, row.channel),
      formatClock(row.startedAt),
      String(Math.floor((row.seconds || 0) / 60)),
      row.type === 'GROUP' ? formatMoney(row.faceAmount, false) : '',
      formatMoney(row.actualAmount, false),
      status,
    ]
    lines.push(cells.map(escapeCsv).join(','))
  }
  return '\uFEFF' + lines.join('\r\n')
}

export function ledgerFileName(dayLabel: string, tableCode?: string, channelLabel?: string): string {
  const safeDay = dayLabel.replace(/[^\d年月日-]/g, '') || '营业日'
  const safeTable = tableCode ? tableName(tableCode, '号台') : '全部球台'
  const safeChannel = channelLabel ? `-${channelLabel.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '')}` : ''
  return `账目-${safeDay}-${safeTable}${safeChannel}.csv`
}

import type { Amount, ChannelKey, Table } from '../types'

/** 金额与 ID 全程保持字符串；计算占比/合计时转整数分，禁止浮点累加。 */
export function toCents(value: Amount | null | undefined): number {
  if (value == null || value === '') return 0
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) return 0
  const sign = match[1] === '-' ? -1 : 1
  const yuan = Number(match[2])
  const cents = Number((match[3] || '').padEnd(2, '0'))
  return sign * (yuan * 100 + cents)
}

export function fromCents(cents: number): Amount {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const yuan = Math.floor(abs / 100)
  const fen = abs % 100
  return `${sign}${yuan}.${String(fen).padStart(2, '0')}`
}

/** null / undefined 表示「待确认」；"0.00" 表示确认到账零元，两者严格分离。 */
export function formatMoney(value: Amount | null | undefined, showSymbol = true): string {
  if (value == null || value === '') return '待确认'
  const match = /^-?\d+(?:\.\d{1,2})?$/.exec(value.trim())
  if (!match) return value
  const cents = toCents(value)
  return (showSymbol ? '¥' : '') + fromCents(cents)
}

/** 仅用于占比展示；收入总额一律取服务端 overview.totalActual。 */
export function percentOf(part: Amount | null | undefined, total: Amount | null | undefined): string {
  const totalCents = toCents(total)
  if (totalCents === 0) return '0.0%'
  return ((toCents(part) / totalCents) * 100).toFixed(1) + '%'
}

export function sumCents(values: Array<Amount | null | undefined>): number {
  return values.reduce((acc, v) => acc + toCents(v), 0)
}

export function isValidMoneyInput(value: string): boolean {
  return /^\d+(?:\.\d{0,2})?$/.test(value.trim())
}

/** 提交给服务端的金额统一保留两位小数字符串。 */
export function normalizeMoneyInput(value: string): Amount | null {
  const trimmed = value.trim()
  if (!isValidMoneyInput(trimmed)) return null
  return fromCents(toCents(trimmed))
}

const CHANNEL_LABELS: Record<string, string> = {
  REGULAR: '常规消费',
  MEITUAN: '美团',
  DOUYIN: '抖音',
  DEPOSIT: '超时押金',
}

export function channelLabel(key: string): string {
  return CHANNEL_LABELS[key] || '其他团购'
}

export function channelKeyOf(key: string): ChannelKey {
  if (key === 'REGULAR' || key === 'MEITUAN' || key === 'DOUYIN' || key === 'DEPOSIT') return key
  return 'OTHER_GROUP'
}

const TABLE_STATUS: Record<Table['status'], string> = {
  FREE: '空闲',
  RESERVED: '已预约',
  IN_USE_REGULAR: '常规消费中',
  IN_USE_GROUP: '团购消费中',
  DISABLED: '已停用',
}

export function tableStatusLabel(status: Table['status']): string {
  return TABLE_STATUS[status] || status
}

/** 服务端时间戳带 +08:00 偏移，仅截取展示，不用于推算营业日。 */
export function formatClock(value: string | null | undefined): string {
  if (!value) return '—'
  const time = /T(\d{2}:\d{2})/.exec(value)
  return time ? time[1] : value.slice(11, 16)
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return date ? `${date[2]}月${date[3]}日` : value
}

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0 分钟'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} 小时 ${rest} 分` : `${hours} 小时`
}

export function ledgerTypeLabel(type: string, channel: string): string {
  if (type === 'DEPOSIT') return '超时押金'
  if (type === 'GROUP') return channelLabel(channel)
  return '常规消费'
}

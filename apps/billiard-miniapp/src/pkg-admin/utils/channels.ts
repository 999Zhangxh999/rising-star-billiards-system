import { channelLabels } from '@star/api'
import type { Breakdown, ChannelDisplay, ChannelKey } from '../types'
import { channelKeyOf, channelLabel, fromCents, toCents } from './money'

export const CHANNEL_ORDER: ChannelKey[] = ['REGULAR', 'MEITUAN', 'DOUYIN', 'OTHER_GROUP', 'DEPOSIT']

export interface ChannelOption {
  key?: string
  label: string
}

/** 账目页渠道筛选项：按服务端出现的渠道生成，首项为「全部渠道」。 */
export function channelOptionsOf(keys: string[]): ChannelOption[] {
  const sorted = [...keys].sort((a, b) => {
    const ia = CHANNEL_ORDER.indexOf(channelKeyOf(a))
    const ib = CHANNEL_ORDER.indexOf(channelKeyOf(b))
    return ia - ib || a.localeCompare(b)
  })
  return [{ key: undefined, label: '全部渠道' }, ...sorted.map(key => ({
    key,
    label: channelLabels[key] ?? channelLabel(key),
  }))]
}

/** 把服务端 channels breakdown 映射为经营首页五类收入构成。 */
export function toChannelDisplays(rows: Breakdown[]): ChannelDisplay[] {
  const map = new Map<ChannelKey, ChannelDisplay>()
  for (const row of rows) {
    const key = channelKeyOf(row.key)
    const prev = map.get(key)
    const label = key === 'OTHER_GROUP' && row.key !== 'OTHER_GROUP' ? channelLabel(row.key) : channelLabel(key)
    map.set(key, {
      key,
      label: prev ? prev.label : label,
      amount: prev ? fromCents(toCents(prev.amount) + toCents(row.actualAmount)) : row.actualAmount,
      percent: '',
      orderCount: (prev?.orderCount ?? 0) + row.orderCount,
    })
  }
  return CHANNEL_ORDER.filter(k => map.has(k)).map(k => map.get(k)!)
}

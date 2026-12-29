import type { Breakdown, ChannelDisplay, ChannelKey } from '../types'
import { channelKeyOf, channelLabel, fromCents, toCents } from './money'

export const CHANNEL_ORDER: ChannelKey[] = ['REGULAR', 'MEITUAN', 'DOUYIN', 'OTHER_GROUP', 'DEPOSIT']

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

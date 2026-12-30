import { Text, View } from '@tarojs/components'
import { channelLabel, formatMoney, percentOf, toCents } from '../utils/money'
import type { ChannelDisplay, ChannelKey } from '../types'
import './IncomeBars.css'

const ORDER: ChannelKey[] = ['REGULAR', 'MEITUAN', 'DOUYIN', 'OTHER_GROUP', 'DEPOSIT']
const COLORS: Record<ChannelKey, string> = {
  REGULAR: '#12634e',
  MEITUAN: '#d9a441',
  DOUYIN: '#c96f53',
  OTHER_GROUP: '#6f8f9c',
  DEPOSIT: '#8a9b6e',
}

export default function IncomeBars({ items, totalActual }: { items: ChannelDisplay[]; totalActual: string }) {
  const byKey = new Map<ChannelKey, ChannelDisplay>()
  items.forEach(it => byKey.set(it.key, it))
  const totalCents = toCents(totalActual)
  return <View className='adm-bars'>
    {ORDER.map(key => {
      const row = byKey.get(key)
      const amount = row?.amount ?? '0.00'
      const percent = percentOf(amount, totalActual)
      const width = totalCents > 0 ? Math.min(100, Math.max(0, (toCents(amount) / totalCents) * 100)) : 0
      return <View className='adm-bar-row' key={key}>
        <View className='adm-bar-head'>
          <Text className='adm-bar-label'>{channelLabel(key)}</Text>
          <Text className='adm-bar-amount'>{percent} · {formatMoney(amount)}</Text>
        </View>
        <View className='adm-bar-track'>
          <View className='adm-bar-fill' style={{ width: `${width}%`, background: COLORS[key] }} />
        </View>
      </View>
    })}
  </View>
}

import { tableName } from '@star/api'
import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Picker, Text, View } from '@tarojs/components'
import type { Day, Table } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import { formatDate, formatDuration } from '../../utils/money'
import type { Breakdown } from '../../types'
import './index.css'

interface UsageRow {
  table: Table
  seconds: number
  orderCount: number
}

export default function Usage() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [rows, setRows] = useState<UsageRow[]>([])
  const [loading, setLoading] = useState(false)

  async function load(day?: string) {
    setLoading(true)
    try {
      const [dayPage, board] = await Promise.all([api.admin.days({ size: 100 }), api.admin.tables()])
      setDays(dayPage.items)
      const target = day ?? dayId ?? dayPage.items[0]?.id
      setDayId(target)
      const breakdown: Breakdown[] = await api.admin.breakdown('tables', target)
      const map = new Map<string, Breakdown>()
      breakdown.forEach(b => map.set(b.key, b))
      setRows(board.items.map(table => ({
        table,
        seconds: map.get(table.id)?.seconds ?? 0,
        orderCount: map.get(table.id)?.orderCount ?? 0,
      })).sort((a, b) => b.seconds - a.seconds || a.table.code.localeCompare(b.table.code)))
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setLoading(false)
    }
  }
  useDidShow(() => { void load() })

  const maxSeconds = Math.max(1, ...rows.map(r => r.seconds))
  const dayIndex = Math.max(0, days.findIndex(d => d.id === dayId))
  const selectedDay = days.find(d => d.id === dayId)
  const totalSeconds = rows.reduce((acc, r) => acc + r.seconds, 0)

  return <View className='adm-usage'>
    <View className='adm-usage-head'>
      <Text className='adm-usage-title'>球台使用时长</Text>
      <Text className='adm-usage-note'>免费练球与未开台预约不计入；时长来自服务端统计</Text>
    </View>
    <View className='adm-card'>
      <Picker mode='selector' range={days.map(d => `${formatDate(d.businessDate)} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)}
        value={dayIndex}
        onChange={e => {
          const day = days[Number(e.detail.value)]
          if (day) void load(day.id)
        }}>
        <View className='adm-usage-day'>
          <Text>{selectedDay ? formatDate(selectedDay.businessDate) : '暂无营业日'} · 合计 {formatDuration(totalSeconds)}</Text>
          <Text className='adm-usage-switch'>切换</Text>
        </View>
      </Picker>
    </View>

    <View className='adm-card'>
      <View className='adm-card-title'>分布热区</View>
      <View className='adm-heat'>
        {rows.map(({ table, seconds }) => {
          const ratio = seconds / maxSeconds
          const size = 48 + Math.round(Math.sqrt(ratio) * 28)
          const opacity = seconds > 0 ? 0.35 + ratio * 0.65 : 0.2
          return <View className='adm-heat-dot' key={table.id}
            style={{
              left: `${table.mapX}%`,
              top: `${table.mapY}%`,
              width: `${size}px`,
              height: `${size}px`,
              opacity,
              background: seconds > 0 ? '#12634e' : '#9db4aa',
            }}>
            <Text>{tableName(table.code, '')}</Text>
          </View>
        })}
      </View>
      <View className='adm-heat-legend'>圆点越大表示用台时长越长；灰色球台当日无计时记录</View>
    </View>

    <View className='adm-card'>
      <View className='adm-card-title'>用台时长排行</View>
      {rows.length === 0 && !loading && <View className='adm-usage-empty'>暂无球台</View>}
      {rows.map(({ table, seconds, orderCount }, idx) => (
        <View className='adm-usage-row' key={table.id}>
          <Text className='adm-usage-rank'>{idx + 1}</Text>
          <Text className='adm-usage-code'>{tableName(table.code)}</Text>
          <Text className='adm-usage-meta'>{orderCount} 笔</Text>
          <Text className='adm-usage-duration'>{formatDuration(seconds)}</Text>
        </View>
      ))}
    </View>
  </View>
}

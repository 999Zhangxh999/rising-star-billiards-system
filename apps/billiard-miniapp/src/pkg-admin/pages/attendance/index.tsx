import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Picker, Text, View } from '@tarojs/components'
import type { Day } from '@star/api'
import { api } from '../../../services/request'
import { adminApi, describeError } from '../../api/admin'
import StatusTag from '../../components/StatusTag'
import { formatClock, formatDate, formatDuration } from '../../utils/money'
import type { Attendance } from '../../types'
import './index.css'

function workedSeconds(row: Attendance): number {
  if (!row.clockOutAt) return 0
  const start = Date.parse(row.clockInAt)
  const end = Date.parse(row.clockOutAt)
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.floor((end - start) / 1000) : 0
}

export default function AttendancePage() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [rows, setRows] = useState<Attendance[]>([])
  const [loading, setLoading] = useState(false)

  async function load(day?: string) {
    setLoading(true)
    try {
      const dayPage = await api.admin.days({ size: 100 })
      setDays(dayPage.items)
      const target = day ?? dayId ?? dayPage.items[0]?.id
      setDayId(target)
      setRows(await adminApi.attendance(target))
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setLoading(false)
    }
  }
  useDidShow(() => { void load() })

  const dayIndex = Math.max(0, days.findIndex(d => d.id === dayId))
  const selectedDay = days.find(d => d.id === dayId)
  const totalSeconds = rows.reduce((acc, r) => acc + workedSeconds(r), 0)
  const onDutyCount = rows.filter(r => !r.clockOutAt).length

  return <View className='adm-att'>
    <View className='adm-att-title'>考勤记录</View>
    <View className='adm-card'>
      <Picker mode='selector' range={days.map(d => `${formatDate(d.businessDate)} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)}
        value={dayIndex}
        onChange={e => {
          const day = days[Number(e.detail.value)]
          if (day) void load(day.id)
        }}>
        <View className='adm-att-day'>
          <Text>营业日：{selectedDay ? formatDate(selectedDay.businessDate) : '暂无营业日'}</Text>
          <Text className='adm-att-switch'>切换</Text>
        </View>
      </Picker>
    </View>
    {rows.length > 0 && <View className='adm-card adm-att-summary'>
      <View className='adm-att-summary-row'>
        <Text>打卡人数</Text><Text className='adm-att-strong'>{rows.length} 人</Text>
      </View>
      <View className='adm-att-summary-row'>
        <Text>在岗人数</Text><Text className='adm-att-strong'>{onDutyCount} 人</Text>
      </View>
      <View className='adm-att-summary-row'>
        <Text>工时合计</Text><Text className='adm-att-strong'>{formatDuration(totalSeconds)}</Text>
      </View>
    </View>}
    {rows.length === 0 && !loading && <View className='adm-card adm-att-empty'>当日暂无打卡记录</View>}
    {rows.map((row, idx) => (
      <View className='adm-card adm-att-row' key={`${row.businessDayId}-${row.staffId}-${idx}`}>
        <View className='adm-att-row-top'>
          <Text className='adm-att-staff'>员工 {row.staffId}</Text>
          <StatusTag text={row.clockOutAt ? '已收班' : '在岗'} tone={row.clockOutAt ? 'neutral' : 'success'} />
        </View>
        <View className='adm-att-meta'>上班 {formatClock(row.clockInAt)} · 下班 {formatClock(row.clockOutAt)}</View>
        <View className='adm-att-meta'>在岗时长 {formatDuration(workedSeconds(row))}</View>
      </View>
    ))}
  </View>
}

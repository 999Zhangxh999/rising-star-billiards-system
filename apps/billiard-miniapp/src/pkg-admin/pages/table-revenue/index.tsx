import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Text, View } from '@tarojs/components'
import type { Day, Overview, Table } from '@star/api'
import { api } from '../../../services/request'
import { adminApi, describeError } from '../../api/admin'
import { formatDate, formatDuration, formatMoney } from '../../utils/money'
import './index.css'

export default function TableRevenue() {
  const router = useRouter()
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [dayLabel, setDayLabel] = useState('')
  const [overview, setOverview] = useState<Overview>()
  const [rows, setRows] = useState<Array<{ tableId: string; code: string; orderCount: number; actualAmount: string; seconds: number }>>([])
  const [loading, setLoading] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const [dayPage, board] = await Promise.all([api.admin.days({ size: 100 }), api.admin.tables()])
      const target = router.params.businessDayId ?? dayId ?? dayPage.items[0]?.id
      const selected = (dayPage.items as Day[]).find(d => d.id === target)
      setDayId(target)
      setDayLabel(selected ? formatDate(selected.businessDate) : '当前或最近营业日')
      const [summary, breakdown] = await Promise.all([
        api.admin.overview(target),
        adminApi.breakdown('tables', target),
      ])
      setOverview(summary)
      const map: Record<string, Table> = {}
      board.items.forEach(t => { map[t.id] = t })
      setRows(breakdown.map(b => ({
        tableId: b.key,
        code: map[b.key]?.code ?? b.key,
        orderCount: b.orderCount,
        actualAmount: b.actualAmount,
        seconds: b.seconds,
      })).sort((a, b) => a.code.localeCompare(b.code)))
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  useDidShow(() => { void load() })

  return <View className='adm-trev'>
    <View className='adm-trev-head'>
      <Text className='adm-trev-title'>各台收入</Text>
      <Text className='adm-trev-sub'>{dayLabel} · 不含超时押金</Text>
    </View>
    {overview && <View className='adm-trev-total'>
      <Text>营业收入合计</Text>
      <Text className='adm-trev-amount'>{formatMoney(overview.totalActual)}</Text>
    </View>}
    {rows.length === 0 && !loading && <View className='adm-trev-empty'>暂无各台收入记录</View>}
    {rows.map(row => (
      <View className='adm-trev-card' key={row.tableId}
        hoverClass='adm-trev-hover'
        onClick={() => void Taro.navigateTo({
          url: `/pkg-admin/pages/ledger/index?businessDayId=${encodeURIComponent(dayId ?? '')}&tableId=${encodeURIComponent(row.tableId)}`,
        })}>
        <View className='adm-trev-card-top'>
          <Text className='adm-trev-code'>{row.code} 号台</Text>
          <Text className='adm-trev-money'>{formatMoney(row.actualAmount)}</Text>
        </View>
        <View className='adm-trev-meta'>{row.orderCount} 笔 · 用台 {formatDuration(row.seconds)}</View>
        <View className='adm-trev-link'>查看单台账目 &gt;</View>
      </View>
    ))}
  </View>
}

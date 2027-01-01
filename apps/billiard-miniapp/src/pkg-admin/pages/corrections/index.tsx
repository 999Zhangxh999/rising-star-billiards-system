import { dailyNumber } from '@star/api'
import { useState } from 'react'
import Taro, { useDidShow, useReachBottom, useRouter } from '@tarojs/taro'
import { Picker, Text, View } from '@tarojs/components'
import type { Correction, Day } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import { formatDate, formatMoney } from '../../utils/money'
import { correctionFieldLabel, correctionTypeLabel, formatCorrectionTime } from '../../utils/corrections'
import './index.css'

const SIZE = 20

export default function CorrectionsPage() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [items, setItems] = useState<Correction[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  const targetId = router.params.targetId

  async function fetchPage(targetDay: string | undefined, targetPage: number) {
    if (!targetDay) return
    setLoading(true)
    try {
      const result = await api.admin.corrections({
        businessDayId: targetDay,
        targetId,
        page: targetPage,
        size: SIZE,
      })
      setItems(prev => targetPage === 1 ? result.items : [...prev, ...result.items])
      setTotal(result.total)
      setPage(result.page)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  async function init(day?: string) {
    try {
      const dayPage = await api.admin.days({ size: 100 })
      setDays(dayPage.items)
      const target = day ?? dayId ?? dayPage.items[0]?.id
      setDayId(target)
      setItems([])
      await fetchPage(target, 1)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    }
  }

  useDidShow(() => { void init() })

  function loadMore() {
    if (loading || items.length >= total) return
    void fetchPage(dayId, page + 1)
  }
  useReachBottom(() => loadMore())

  const dayIndex = Math.max(0, days.findIndex(d => d.id === dayId))
  const selectedDay = days.find(d => d.id === dayId)
  const hasMore = items.length < total

  return <View className='adm-corr-page'>
    <View className='adm-corr-head'>
      <Text className='adm-corr-title'>日结更正记录</Text>
      <Text className='adm-corr-sub'>金额归原营业日，审计记实际操作时间</Text>
    </View>

    <View className='adm-card'>
      <Picker mode='selector' range={days.map(d => `${formatDate(d.businessDate)} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)}
        value={dayIndex}
        onChange={e => {
          const day = days[Number(e.detail.value)]
          if (!day || day.id === dayId) return
          setDayId(day.id)
          setItems([])
          void fetchPage(day.id, 1)
        }}>
        <View className='adm-corr-day'>
          <Text>营业日：{selectedDay ? formatDate(selectedDay.businessDate) : '暂无营业日'}</Text>
          <Text className='adm-corr-switch'>切换</Text>
        </View>
      </Picker>
      <View className='adm-corr-note'>
        含错账更正与团购实收确认/调整；共 {total} 条{targetId ? '（当前账目）' : ''}
      </View>
    </View>

    {items.length === 0 && !loading && <View className='adm-card adm-corr-empty'>当日暂无更正记录</View>}

    {items.map(row => (
      <View className='adm-card adm-corr-row' key={row.id}>
        <View className='adm-corr-row-top'>
          <Text className='adm-corr-row-type'>{correctionTypeLabel(row.type)} · {correctionFieldLabel(row.field)}</Text>
          <Text className='adm-corr-row-time'>{formatCorrectionTime(row.occurredAt)}</Text>
        </View>
        <View className='adm-corr-change'>
          <Text className='adm-corr-old'>{formatMoney(row.oldAmount)}</Text>
          <Text className='adm-corr-arrow'>&rarr;</Text>
          <Text className='adm-corr-new'>{formatMoney(row.newAmount)}</Text>
        </View>
        <View className='adm-corr-meta'>操作人 {row.actor} · {row.type==='DEPOSIT'?'预约单':'消费单'} {dailyNumber(row.dailyNo)}</View>
        <View className='adm-corr-reason'>原因：{row.reason || '团购实收确认/调整（未填原因）'}</View>
      </View>
    ))}

    {hasMore && <View className='adm-corr-more' hoverClass='adm-corr-hover' onClick={loadMore}>
      <Text>{loading ? '加载中...' : `加载更多（${items.length}/${total}）`}</Text>
    </View>}
    {!hasMore && items.length > 0 && <View className='adm-corr-end'>已显示全部记录</View>}
  </View>
}

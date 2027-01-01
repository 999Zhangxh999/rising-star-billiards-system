import { dailyNumber } from '@star/api'
import { tableName } from '@star/api'
import { useState } from 'react'
import Taro, { useDidShow, useReachBottom, useRouter } from '@tarojs/taro'
import { Picker, Text, View } from '@tarojs/components'
import type { Day } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import { adminReservations, contractModeLabel } from '../../api/contract'
import StatusTag from '../../components/StatusTag'
import { formatClock, formatDate, formatMoney } from '../../utils/money'
import {
  activeBookingCountOf,
  appealStatusLabel,
  BOOKING_STATUS_OPTIONS,
  bookingDeadlineLabel,
  bookingExtraLine,
  bookingStatusLabel,
  bookingStatusTone,
  depositOutcome,
  maskedBookingPhone,
  refundStatusLabel,
  type AdminBooking,
} from '../../utils/bookings'
import './index.css'

const SIZE = 20

export default function ReservationsPage() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [statusIndex, setStatusIndex] = useState(0)
  const [items, setItems] = useState<AdminBooking[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [mode, setMode] = useState<'new' | 'legacy'>('legacy')

  async function fetchPage(targetDay: string | undefined, targetPage: number, targetStatusIndex: number) {
    if (!targetDay) return
    setLoading(true)
    try {
      const status = BOOKING_STATUS_OPTIONS[targetStatusIndex]?.key
      const result = await adminReservations({
        businessDayId: targetDay,
        status,
        page: targetPage,
        size: SIZE,
      })
      setMode(result.mode)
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
      await fetchPage(target, 1, statusIndex)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    }
  }

  useDidShow(() => { void init() })

  function loadMore() {
    if (loading || items.length >= total) return
    void fetchPage(dayId, page + 1, statusIndex)
  }
  useReachBottom(() => loadMore())

  const dayIndex = Math.max(0, days.findIndex(d => d.id === dayId))
  const selectedDay = days.find(d => d.id === dayId)
  const selectedStatus = BOOKING_STATUS_OPTIONS[statusIndex]
  const hasMore = items.length < total

  return <View className='adm-res-page'>
    <View className='adm-res-head'>
      <Text className='adm-res-title'>预约情况</Text>
      <Text className='adm-res-sub'>按营业日查看预约明细 · 手机号仅展示脱敏尾号</Text>
    </View>

    <View className='adm-card'>
      <Picker mode='selector' range={days.map(d => `${formatDate(d.businessDate)} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)}
        value={dayIndex}
        onChange={e => {
          const day = days[Number(e.detail.value)]
          if (!day || day.id === dayId) return
          setDayId(day.id)
          setItems([])
          void fetchPage(day.id, 1, statusIndex)
        }}>
        <View className='adm-res-filter'>
          <Text>营业日：{selectedDay ? formatDate(selectedDay.businessDate) : '暂无营业日'}</Text>
          <Text className='adm-res-switch'>切换</Text>
        </View>
      </Picker>
      <Picker mode='selector' range={BOOKING_STATUS_OPTIONS.map(o => o.label)}
        value={statusIndex}
        onChange={e => {
          const index = Number(e.detail.value)
          if (index === statusIndex) return
          setStatusIndex(index)
          setItems([])
          void fetchPage(dayId, 1, index)
        }}>
        <View className='adm-res-filter'>
          <Text>状态：{selectedStatus?.label}</Text>
          <Text className='adm-res-switch'>切换</Text>
        </View>
      </Picker>
      <View className='adm-res-note'>
        共 {total} 条预约记录 · 待到店 {activeBookingCountOf(items)} 笔（当前已加载 {items.length} 条，记录数不等于去重人数）
      </View>
      <View className='adm-res-mode'>{contractModeLabel(mode)}</View>
    </View>

    {items.length === 0 && !loading && <View className='adm-card adm-res-empty'>当前筛选条件下暂无预约记录</View>}

    {items.map(row => (
      <View className='adm-card adm-res-row' key={row.bookingId}>
        <View className='adm-res-row-top'>
          <Text className='adm-res-table'>{tableName(row.tableCode)}</Text>
          <StatusTag text={bookingStatusLabel(row.status)} tone={bookingStatusTone(row.status)} />
        </View>
        <View className='adm-res-person'>
          <Text>{row.name}</Text>
          <Text className='adm-res-phone'>{maskedBookingPhone(row)}</Text>
        </View>
        <View className='adm-res-meta'>{bookingDeadlineLabel(row)} · 下单 {formatClock(row.createdAt)}</View>
        <View className='adm-res-money'>
          <Text>押金 {formatMoney(row.depositAmount)}</Text>
          <Text className='adm-res-deposit'>{depositOutcome(row)}</Text>
        </View>
        {(row.refundStatus || row.refundOrderNo) && (
          <View className='adm-res-extra'>退款：{refundStatusLabel(row.refundStatus)}
            {row.refundOrderNo ? ` · ${row.refundOrderNo.slice(0, 8)}` : ''}
          </View>
        )}
        {bookingExtraLine(row) && <View className='adm-res-extra'>{bookingExtraLine(row)}</View>}
        {appealStatusLabel(row.appealStatus) && (
          <View className='adm-res-appeal' hoverClass='adm-res-hover'
            onClick={() => void Taro.navigateTo({
              url: `/pkg-admin/pages/appeals/index?businessDayId=${encodeURIComponent(row.businessDayId)}&appealId=${encodeURIComponent(row.appealId ?? '')}`,
            })}>
            <Text>{appealStatusLabel(row.appealStatus)}</Text>
            <Text className='adm-res-appeal-link'>查看申诉 &gt;</Text>
          </View>
        )}
        <View className='adm-res-id'>预约单 {dailyNumber(row.dailyNo)}</View>
      </View>
    ))}

    {hasMore && <View className='adm-res-more' hoverClass='adm-res-hover' onClick={loadMore}>
      <Text>{loading ? '加载中...' : `加载更多（${items.length}/${total}）`}</Text>
    </View>}
    {!hasMore && items.length > 0 && <View className='adm-res-end'>已显示全部预约记录</View>}
  </View>
}

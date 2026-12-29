import { useState } from 'react'
import Taro, { useDidShow, useReachBottom, useRouter } from '@tarojs/taro'
import { Picker, Text, View } from '@tarojs/components'
import type { Day, Ledger, Table } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import GroupActualEditor from '../../components/GroupActualEditor'
import StatusTag from '../../components/StatusTag'
import { formatClock, formatDate, formatDuration, formatMoney, ledgerTypeLabel } from '../../utils/money'
import './index.css'

const SIZE = 20

export default function LedgerPage() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [tableMap, setTableMap] = useState<Record<string, string>>({})
  const [items, setItems] = useState<Ledger[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  const tableId = router.params.tableId
  const channel = router.params.channel

  async function fetchPage(targetDay: string | undefined, targetPage: number, append: boolean) {
    setLoading(true)
    try {
      const result = await api.admin.ledger({
        businessDayId: targetDay,
        tableId,
        channel,
        page: targetPage,
        size: SIZE,
      })
      setItems(prev => append ? [...prev, ...result.items] : result.items)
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
      const [dayPage, board] = await Promise.all([api.admin.days({ size: 100 }), api.admin.tables()])
      setDays(dayPage.items)
      const map: Record<string, string> = {}
      board.items.forEach(t => { map[t.id] = t.code })
      setTableMap(map)
      const target = day ?? dayId ?? dayPage.items[0]?.id
      setDayId(target)
      setItems([])
      await fetchPage(target, 1, false)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    }
  }

  useDidShow(() => { void init() })

  function loadMore() {
    if (loading || items.length >= total) return
    void fetchPage(dayId, page + 1, true)
  }
  useReachBottom(() => loadMore())

  const dayIndex = Math.max(0, days.findIndex(d => d.id === dayId))
  const selectedDay = days.find(d => d.id === dayId)
  const hasMore = items.length < total

  return <View className='adm-ledger'>
    <View className='adm-ledger-head'>
      <Text className='adm-ledger-title'>{tableId ? `单台账目 · ${tableMap[tableId] ?? ''}号台` : '全部账目'}</Text>
      <Text className='adm-ledger-count'>共 {total} 笔</Text>
    </View>

    <View className='adm-card'>
      <Picker mode='selector' range={days.map(d => `${formatDate(d.businessDate)} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)}
        value={dayIndex}
        onChange={e => {
          const day = days[Number(e.detail.value)]
          if (!day || day.id === dayId) return
          setDayId(day.id)
          setItems([])
          void fetchPage(day.id, 1, false)
        }}>
        <View className='adm-ledger-day'>
          <Text>营业日：{selectedDay ? formatDate(selectedDay.businessDate) : '全部'}</Text>
          <Text className='adm-ledger-switch'>切换</Text>
        </View>
      </Picker>
      <View className='adm-ledger-note'>团购按实际到账金额计入收入；超时扣除押金单列计入总收入</View>
    </View>

    {items.length === 0 && !loading && <View className='adm-card adm-ledger-empty'>暂无账目记录</View>}

    {items.map(entry => (
      <View className='adm-card adm-ledger-row' key={entry.id}>
        <View className='adm-ledger-row-top'>
          <Text className='adm-ledger-type'>{ledgerTypeLabel(entry.type, entry.channel)}</Text>
          <StatusTag
            text={entry.type === 'DEPOSIT' ? '押金收入' : entry.status === 'CLOSED' ? '已结束' : '使用中'}
            tone={entry.type === 'DEPOSIT' ? 'warn' : 'success'} />
        </View>
        <View className='adm-ledger-meta'>
          {tableMap[entry.tableId] ? `${tableMap[entry.tableId]} 号台` : '未关联球台'} · {formatClock(entry.startedAt)} · {formatDuration(entry.seconds)}
        </View>
        <View className='adm-ledger-money'>
          <Text>{entry.type === 'GROUP' ? `表面 ${formatMoney(entry.faceAmount, false)}` : '非团购单'}</Text>
          <Text>实收 {formatMoney(entry.actualAmount)}</Text>
        </View>
        {entry.type === 'GROUP' && <GroupActualEditor
          orderId={entry.id}
          faceAmount={entry.faceAmount}
          actualAmount={entry.actualAmount}
          onSaved={() => fetchPage(dayId, 1, false)}
        />}
      </View>
    ))}

    {hasMore && <View className='adm-ledger-more' hoverClass='adm-ledger-more-hover' onClick={loadMore}>
      <Text>{loading ? '加载中...' : `加载更多（${items.length}/${total}）`}</Text>
    </View>}
    {!hasMore && items.length > 0 && <View className='adm-ledger-end'>已显示全部账目</View>}
  </View>
}

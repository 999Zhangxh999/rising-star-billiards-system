import { tableName } from '@star/api'
import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Text, View } from '@tarojs/components'
import type { Day } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import { formatDate, formatDuration, formatMoney, fromCents, sumCents } from '../../utils/money'
import { buildTableFeeRows, sumTableFees, type TableFeeRow } from '../../utils/table-fees'
import './index.css'

export default function TableRevenue() {
  const router = useRouter()
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [dayLabel, setDayLabel] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [rows, setRows] = useState<TableFeeRow[]>([])
  const [loading, setLoading] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const [dayPage, board] = await Promise.all([api.admin.days({ size: 100 }), api.admin.tables()])
      const target = router.params.businessDayId ?? dayId ?? dayPage.items[0]?.id
      const selected = (dayPage.items as Day[]).find(d => d.id === target)
      setDayId(target)
      setDayLabel(selected ? formatDate(selected.businessDate) : '当前或最近营业日')
      const breakdown = await api.admin.breakdown('tables', target)
      setRows(buildTableFeeRows([], breakdown, board.items))
      setLoaded(true)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  useDidShow(() => { void load() })

  return <View className='adm-trev'>
    <View className='adm-trev-head'>
      <Text className='adm-trev-title'>各台收入与台费</Text>
      <Text className='adm-trev-sub'>{dayLabel} · 不含超时押金</Text>
    </View>
    {loaded && <View className='adm-trev-total'>
      <View className='adm-trev-total-line'>
        <Text>营业收入合计（按实收）</Text>
        <Text className='adm-trev-amount'>{formatMoney(fromCents(sumCents(rows.map(r=>r.actualAmount))))}</Text>
      </View>
      <View className='adm-trev-total-line adm-trev-total-fee'>
        <Text>单台台费合计（团购按平台显示价）</Text>
        <Text>{formatMoney(sumTableFees(rows))}</Text>
      </View>
    </View>}
    <View className='adm-trev-note'>台费按常规实收加团购显示价计算。营业收入只计已确认实收。换台按各段时长与单价的乘积分摊，缺少时价或有效时长的收入单列为待分摊。</View>
    {rows.length === 0 && !loading && <View className='adm-trev-empty'>暂无各台收入记录</View>}
    {rows.map(row => (
      <View className='adm-trev-card' key={row.tableId}
        hoverClass='adm-trev-hover'
        onClick={() => void Taro.navigateTo({
          url: `/pkg-admin/pages/ledger/index?businessDayId=${encodeURIComponent(dayId ?? '')}&tableId=${encodeURIComponent(row.tableId)}`,
        })}>
        <View className='adm-trev-card-top'>
          <Text className='adm-trev-code'>{row.tableId==='UNALLOCATED'?'待分摊':tableName(row.code)}</Text>
          <Text className='adm-trev-fee'>台费 {formatMoney(row.tableFeeAmount)}</Text>
        </View>
        <View className='adm-trev-meta'>{row.orderCount} 笔 · 用台 {formatDuration(row.seconds)}</View>
        <View className='adm-trev-line'>
          <Text>团购平台显示价</Text>
          <Text>{formatMoney(row.groupFaceAmount)}</Text>
        </View>
        <View className='adm-trev-line'>
          <Text>常规消费</Text>
          <Text>{formatMoney(row.regularActualAmount)}</Text>
        </View>
        <View className='adm-trev-line adm-trev-line-strong'>
          <Text>团购实际到账（营收）</Text>
          <Text>{formatMoney(row.groupActualAmount)}</Text>
        </View>
        <View className='adm-trev-line'>
          <Text>本台营业收入（实际到账）</Text>
          <Text>{formatMoney(row.actualAmount)}</Text>
        </View>
        {row.hasUnconfirmedGroup && <View className='adm-trev-alert'>存在未确认到账的团购单：台费按平台显示价计入，收入待确认后计入</View>}
        <View className='adm-trev-link'>查看单台账目 &gt;</View>
      </View>
    ))}
  </View>
}

import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Text, View } from '@tarojs/components'
import type { Table } from '@star/api'
import { api } from '../../../services/request'
import { adminApi, describeError } from '../../api/admin'
import AdminTabs from '../../components/AdminTabs'
import StatusTag, { type TagTone } from '../../components/StatusTag'
import type { Breakdown } from '../../types'
import { formatDuration, tableStatusLabel } from '../../utils/money'
import './index.css'

function toneOf(status: Table['status']): TagTone {
  if (status === 'DISABLED') return 'danger'
  if (status === 'IN_USE_REGULAR' || status === 'IN_USE_GROUP') return 'success'
  if (status === 'RESERVED') return 'warn'
  return 'neutral'
}

export default function Tables() {
  const router = useRouter()
  const [items, setItems] = useState<Table[]>([])
  const [seconds, setSeconds] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)

  async function load() {
    setBusy(true)
    try {
      const [board, rows] = await Promise.all([
        api.admin.tables(),
        adminApi.breakdown('tables', router.params.businessDayId),
      ])
      setItems(board.items)
      const map: Record<string, number> = {}
      rows.forEach((r: Breakdown) => { map[r.key] = r.seconds })
      setSeconds(map)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }
  useDidShow(() => { void load() })

  return <View className='adm-tables'>
    <View className='adm-tables-head'>
      <Text className='adm-tables-title'>实时台态</Text>
      <Text className='adm-tables-note'>只读查看 · 管理员不提供开关台或代客预约</Text>
    </View>
    {items.map(table => (
      <View className='adm-table-card' key={table.id}>
        <View className='adm-table-top'>
          <Text className='adm-table-code'>{table.code} 号台</Text>
          <StatusTag text={tableStatusLabel(table.status)} tone={toneOf(table.status)} />
        </View>
        <View className='adm-table-type'>{table.type}</View>
        <View className='adm-table-meta'>
          <Text>用台时长 {formatDuration(seconds[table.id] ?? 0)}</Text>
          {table.reservationPaused && <StatusTag text='线上预约暂停' tone='warn' />}
        </View>
      </View>
    ))}
    <View className='adm-tables-refresh' onClick={() => void load()} hoverClass='adm-tables-hover'>
      <Text>{busy ? '刷新中...' : '刷新台态'}</Text>
    </View>
    <View className='adm-tables-link' hoverClass='adm-tables-hover'
      onClick={() => void Taro.navigateTo({
        url: '/pkg-admin/pages/usage/index' + (router.params.businessDayId ? `?businessDayId=${encodeURIComponent(router.params.businessDayId)}` : ''),
      })}>
      <Text>用台时长统计与热区 &gt;</Text>
    </View>
    <AdminTabs active='tables' businessDayId={router.params.businessDayId} />
  </View>
}

import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Image, ScrollView, Text, View } from '@tarojs/components'
import type { Table } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import AdminTabs from '../../components/AdminTabs'
import StatusTag, { type TagTone } from '../../components/StatusTag'
import type { Breakdown } from '../../types'
import { formatDuration, tableStatusLabel } from '../../utils/money'
import { floorPlanSlot, MAP_LEGEND, tableMapAppearance } from '../../utils/table-map'
import FLOOR_PLAN_SRC from '../../../static/floor-plan.svg'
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
  const [selectedId, setSelectedId] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [zoomed, setZoomed] = useState(false)

  async function load() {
    setBusy(true)
    try {
      const [board, rows] = await Promise.all([
        api.admin.tables(),
        api.admin.breakdown('tables', router.params.businessDayId),
      ])
      setItems(board.items)
      setSelectedId(prev => prev && board.items.some(t => t.id === prev) ? prev : board.items[0]?.id)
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

  const selected = items.find(t => t.id === selectedId)

  return <View className='adm-tables'>
    <View className='adm-tables-head'>
      <Text className='adm-tables-title'>实时台态</Text>
      <Text className='adm-tables-note'>只读查看 · 管理员不提供开关台或代客预约</Text>
    </View>

    <View className='adm-map-card'>
      <View className='adm-map-head'>
        <View className='adm-map-title'>球房平面布置图</View>
        <View className='adm-map-zoom' hoverClass='adm-tables-hover' onClick={() => setZoomed(prev => !prev)}>
          {zoomed ? '适屏查看' : '放大查看'}
        </View>
      </View>
      <ScrollView className='adm-map-scroll' scrollX={zoomed} scrollY={false}>
        <View className={`adm-map${zoomed ? ' adm-map--zoomed' : ''}`}>
          <Image className='adm-map-plan' src={FLOOR_PLAN_SRC} mode='widthFix' />
          {items.map(table => {
            const appearance = tableMapAppearance(table.status)
            const slot = floorPlanSlot(table.code)
            return <View
              className={`adm-map-hit ${appearance.className}${selectedId === table.id ? ' adm-map-hit--selected' : ''}`}
              style={{
                left: `${table.mapX}%`,
                top: `${table.mapY}%`,
                width: `${slot.width}%`,
                height: `${slot.height}%`,
              }}
              hoverClass='adm-map-hover'
              key={table.id}
              onClick={() => setSelectedId(table.id)}>
              <View className='adm-map-status-dot' />
            </View>
          })}
        </View>
      </ScrollView>
      <View className='adm-map-legend'>
        {MAP_LEGEND.map(legend => (
          <View className='adm-map-legend-item' key={legend.status}>
            <View className={`adm-map-swatch ${legend.className}`} />
            <Text>{legend.label}</Text>
          </View>
        ))}
      </View>
      <View className='adm-map-note'>图上彩色边框与角标为实时台态，底图与经理提供的平面布置图一致</View>
      {selected && <View className='adm-map-detail'>
        <Text className='adm-map-detail-title'>{selected.code} 号台 · {tableMapAppearance(selected.status).label}</Text>
        <Text className='adm-map-detail-meta'>{selected.type} · 用台时长 {formatDuration(seconds[selected.id] ?? 0)}</Text>
        {selected.reservationPaused && <Text className='adm-map-detail-paused'>线上预约已暂停</Text>}
      </View>}
    </View>

    <View className='adm-tables-list-title'>球台明细</View>
    {items.map(table => (
      <View className={`adm-table-card${selectedId === table.id ? ' adm-table-card--selected' : ''}`} key={table.id}
        hoverClass='adm-table-hover'
        onClick={() => setSelectedId(table.id)}>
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

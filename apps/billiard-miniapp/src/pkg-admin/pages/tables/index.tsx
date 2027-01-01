import { MAHJONG_ROOM, tableName } from '@star/api'
import { useEffect, useRef, useState } from 'react'
import Taro, { useDidShow, useReady, useRouter } from '@tarojs/taro'
import { Canvas, ScrollView, Text, View } from '@tarojs/components'
import type { Table } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import AdminTabs from '../../components/AdminTabs'
import StatusTag, { type TagTone } from '../../components/StatusTag'
import type { Breakdown } from '../../types'
import { drawFloorPlan, hitTestFloorPlan, type FloorPlanTableState } from '../../utils/floor-plan-renderer'
import { formatDuration, tableStatusLabel } from '../../utils/money'
import { MAP_LEGEND, tableMapAppearance } from '../../utils/table-map'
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
  const [canvasWidth, setCanvasWidth] = useState(0)
  const canvasNode = useRef<any>()
  const canvasRect = useRef<{ left: number; top: number }>()

  function queryCanvas() {
    Taro.createSelectorQuery()
      .select('#admFloorPlan')
      .fields({ node: true, size: true, rect: true })
      .exec((res: any) => {
        const info = res?.[0]
        if (!info?.node) return
        canvasNode.current = info.node
        canvasRect.current = { left: info.left, top: info.top }
        setCanvasWidth(info.width)
      })
  }
  useReady(() => queryCanvas())
  useEffect(() => {
    const timer = setTimeout(queryCanvas, 60)
    return () => clearTimeout(timer)
  }, [zoomed])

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

  useEffect(() => {
    const node = canvasNode.current
    if (!node || canvasWidth <= 0) return
    const dpr = Taro.getSystemInfoSync().pixelRatio || 1
    node.width = Math.round(canvasWidth * dpr)
    node.height = Math.round(canvasWidth * dpr)
    const ctx = node.getContext('2d')
    if (!ctx) return
    const states: Record<string, FloorPlanTableState> = {}
    items.forEach(table => {
      states[table.code] = {
        status: table.status,
        selected: selectedId === table.id,
        paused: table.reservationPaused,
        pendingPayment: table.pendingPayment,
        duration: formatDuration(seconds[table.id] ?? 0),
      }
    })
    drawFloorPlan(ctx, { width: canvasWidth, height: canvasWidth, dpr, states })
  }, [canvasWidth, items, selectedId, seconds])

  function handleCanvasTap(event: any) {
    const rect = canvasRect.current
    if (!rect || canvasWidth <= 0) return
    const x = (event?.detail?.x ?? event?.touches?.[0]?.clientX ?? 0) - rect.left
    const y = (event?.detail?.y ?? event?.touches?.[0]?.clientY ?? 0) - rect.top
    const code = hitTestFloorPlan(x, y, canvasWidth, canvasWidth)
    const hit = code ? items.find(table => table.code === code) : undefined
    if (hit) setSelectedId(hit.id)
  }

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
          <Canvas
            id='admFloorPlan'
            type='2d'
            className='adm-map-canvas'
            style={{ height: `${canvasWidth}px` }}
            onClick={handleCanvasTap}
          />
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
      <View className='adm-map-note'>矢量绘制经理原稿平面布置图，球台状态、选中高亮与用台时长实时联动；点选球台查看明细</View>
      {selected && <View className='adm-map-detail'>
        <Text className='adm-map-detail-title'>{tableName(selected.code)} · {selected.maintenance?'维修暂停':tableMapAppearance(selected.status).label}</Text>
        <Text className='adm-map-detail-meta'>{selected.code === MAHJONG_ROOM ? '' : selected.type + ' · '}用台时长 {formatDuration(seconds[selected.id] ?? 0)}</Text>
        {selected.reservationPaused && <Text className='adm-map-detail-paused'>线上预约已暂停</Text>}
      </View>}
    </View>

    <View className='adm-tables-list-title'>球台与麻将室明细</View>
    {items.map(table => (
      <View className={`adm-table-card${selectedId === table.id ? ' adm-table-card--selected' : ''}`} key={table.id}
        hoverClass='adm-table-hover'
        onClick={() => setSelectedId(table.id)}>
        <View className='adm-table-top'>
          <Text className='adm-table-code'>{tableName(table.code)}</Text>
          <StatusTag text={table.maintenance?'维修暂停':tableStatusLabel(table.status)} tone={toneOf(table.status)} />
        </View>
        {table.code !== MAHJONG_ROOM && <View className='adm-table-type'>{table.type}</View>}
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

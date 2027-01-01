import { dailyNumber } from '@star/api'
import { tableName } from '@star/api'
import { useState } from 'react'
import Taro, { useDidShow, useReachBottom, useRouter } from '@tarojs/taro'
import { Picker, Text, View } from '@tarojs/components'
import type { Day, Ledger } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import CorrectionEditor from '../../components/CorrectionEditor'
import GroupActualEditor from '../../components/GroupActualEditor'
import StatusTag from '../../components/StatusTag'
import { buildLedgerCsv, ledgerFileName } from '../../utils/export'
import { channelOptionsOf, type ChannelOption } from '../../utils/channels'
import { formatClock, formatDuration, formatMoney, ledgerTypeLabel } from '../../utils/money'
import './index.css'

const SIZE = 20
const ALL_CHANNELS: ChannelOption = { key: undefined, label: '全部渠道' }

export default function LedgerPage() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [dayId, setDayId] = useState<string | undefined>(router.params.businessDayId)
  const [tableMap, setTableMap] = useState<Record<string, string>>({})
  const [items, setItems] = useState<Ledger[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [channelOptions, setChannelOptions] = useState<ChannelOption[]>([ALL_CHANNELS])
  const [channel, setChannel] = useState<string | undefined>(router.params.channel)
  const [activeEditor, setActiveEditor] = useState<{ id: string; kind: 'group' | 'correction' } | null>(null)

  const tableId = router.params.tableId

  async function fetchPage(targetDay: string | undefined, targetPage: number, append: boolean, targetChannel = channel) {
    setLoading(true)
    try {
      const result = await api.admin.ledger({
        businessDayId: targetDay,
        tableId,
        channel: targetChannel,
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
      const breakdown = await api.admin.breakdown('channels', target)
      const options = channelOptionsOf(breakdown.map(b => b.key))
      const nextChannel = channel && options.some(o => o.key === channel) ? channel : undefined
      setChannelOptions(options)
      setChannel(nextChannel)
      setDayId(target)
      setItems([])
      await fetchPage(target, 1, false, nextChannel)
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

  async function fetchAllRows(targetDay: string | undefined, targetChannel = channel): Promise<Ledger[]> {
    const all: Ledger[] = []
    for (let p = 1; ; p++) {
      const res = await api.admin.ledger({ businessDayId: targetDay, tableId, channel: targetChannel, page: p, size: 100 })
      all.push(...res.items)
      if (all.length >= res.total) break
      if (!res.items.length) throw new Error('账目已变化，请刷新后重试')
    }
    return all
  }

  async function exportLedger() {
    if (exporting) return
    if (total === 0) {
      Taro.showToast({ title: '暂无可导出账目', icon: 'none' })
      return
    }
    try {
      const choice = await Taro.showActionSheet({ itemList: ['复制账目文本', '导出文件并转发'] })
      if (choice.tapIndex !== 0 && choice.tapIndex !== 1) return
      setExporting(true)
      Taro.showLoading({ title: '正在导出...' })
      const rows = await fetchAllRows(dayId)
      const dayLabel = selectedDay?.businessDate ?? '营业日'
      const csv = buildLedgerCsv(rows, dayLabel, tableMap)
      const fileName = ledgerFileName(dayLabel, tableId ? tableMap[tableId] : undefined,
        channel ? channelOptions.find(o => o.key === channel)?.label : undefined)
      Taro.hideLoading()
      if (choice.tapIndex === 0) {
        await Taro.setClipboardData({ data: csv })
        Taro.showToast({ title: `已复制 ${rows.length} 笔账目`, icon: 'none' })
        return
      }
      const fs = Taro.getFileSystemManager()
      const csvPath = `${Taro.env.USER_DATA_PATH}/${fileName}`
      fs.writeFileSync(csvPath, csv, 'utf8')
      const share = (Taro as unknown as {
        shareFileMessage?: (o: { filePath: string; fileName: string }) => Promise<unknown>
      }).shareFileMessage
      if (share) {
        try {
          await share({ filePath: csvPath, fileName })
          return
        } catch (error) {
          const errMsg = String((error as { errMsg?: string })?.errMsg || '')
          if (errMsg.includes('cancel')) return
        }
      }
      const txtPath = `${Taro.env.USER_DATA_PATH}/${fileName.replace(/\.csv$/, '.txt')}`
      fs.writeFileSync(txtPath, csv, 'utf8')
      await Taro.openDocument({ filePath: txtPath, showMenu: true })
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setExporting(false)
    }
  }

  const dayIndex = Math.max(0, days.findIndex(d => d.id === dayId))
  const channelIndex = Math.max(0, channelOptions.findIndex(o => o.key === channel))
  const selectedDay = days.find(d => d.id === dayId)
  const selectedChannel = channelOptions.find(o => o.key === channel)
  const hasMore = items.length < total

  return <View className='adm-ledger'>
    <View className='adm-ledger-head'>
      <Text className='adm-ledger-title'>
        {tableId ? `单台账目 · ${tableId==='UNALLOCATED'?'待分摊':tableName(tableMap[tableId] ?? tableId, '号台')}` : '全部账目'}{channel ? ` · ${selectedChannel?.label ?? ''}` : ''}
      </Text>
      <Text className='adm-ledger-count'>共 {total} 笔</Text>
    </View>

    <View className='adm-card'>
      <Picker mode='selector' range={days.map(d => `${d.businessDate} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)}
        value={dayIndex}
        onChange={e => {
          const day = days[Number(e.detail.value)]
          if (!day || day.id === dayId) return
          void (async () => {
            try {
              const breakdown = await api.admin.breakdown('channels', day.id)
              const options = channelOptionsOf(breakdown.map(b => b.key))
              const nextChannel = channel && options.some(o => o.key === channel) ? channel : undefined
              setChannelOptions(options)
              setChannel(nextChannel)
              setDayId(day.id)
              setItems([])
              setActiveEditor(null)
              await fetchPage(day.id, 1, false, nextChannel)
            } catch (error) {
              Taro.showToast({ title: describeError(error), icon: 'none' })
            }
          })()
        }}>
        <View className='adm-ledger-day'>
          <Text>营业日：{selectedDay ? selectedDay.businessDate : '全部'}</Text>
          <Text className='adm-ledger-switch'>切换</Text>
        </View>
      </Picker>
      <Picker mode='selector' range={channelOptions.map(o => o.label)} value={channelIndex}
        onChange={e => {
          const option = channelOptions[Number(e.detail.value)]
          if (!option || option.key === channel) return
          setChannel(option.key)
          setItems([])
          setActiveEditor(null)
          void fetchPage(dayId, 1, false, option.key)
        }}>
        <View className='adm-ledger-day adm-ledger-filter'>
          <Text>渠道：{selectedChannel?.label ?? '全部渠道'}</Text>
          <Text className='adm-ledger-switch'>筛选</Text>
        </View>
      </Picker>
      <View className='adm-ledger-note'>团购按实际到账金额计入收入；超时扣除押金单列计入总收入。日结后错账更正金额归原营业日。</View>
      <View className='adm-ledger-tools'>
        {total > 0 && <View className='adm-ledger-export' hoverClass='adm-ledger-export-hover'
          onClick={() => void exportLedger()}>
          <Text>{exporting ? '导出中...' : '导出当前账目（复制 / 转发）'}</Text>
        </View>}
        <View className='adm-ledger-export adm-ledger-history' hoverClass='adm-ledger-export-hover'
          onClick={() => void Taro.navigateTo({
            url: '/pkg-admin/pages/corrections/index' + (dayId ? `?businessDayId=${encodeURIComponent(dayId)}` : ''),
          })}>
          <Text>更正记录与审计 &gt;</Text>
        </View>
      </View>
    </View>

    {tableId && <View className='adm-card'>单台账目仅展示分摊金额。确认团购实收或更正原单请进入「全部账目」。</View>}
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
          {selectedDay?.businessDate} · {entry.type==='DEPOSIT'?'预约单':'消费单'} {dailyNumber(entry.dailyNo)}
        </View>
        <View className='adm-ledger-meta'>
          {entry.tableId==='UNALLOCATED'?'待分摊':tableMap[entry.tableId] ? tableName(tableMap[entry.tableId]) : '未关联球台'} · {formatClock(entry.startedAt)} · {formatDuration(entry.seconds)}
        </View>
        <View className='adm-ledger-money'>
          <Text>{entry.type === 'GROUP' ? `表面 ${formatMoney(entry.faceAmount, false)}` : '非团购单'}</Text>
          <Text>实收 {formatMoney(entry.actualAmount)}</Text>
        </View>
        {entry.needsRevenueCorrection && <View className='adm-ledger-alert'>
          已退款但仍有扣留押金收入，请登记更正为零
        </View>}
        {!tableId && entry.type === 'GROUP' && <GroupActualEditor
          orderId={entry.id}
          faceAmount={entry.faceAmount}
          actualAmount={entry.actualAmount}
          open={activeEditor?.id === entry.id && activeEditor.kind === 'group'}
          onOpenChange={next => setActiveEditor(next ? { id: entry.id, kind: 'group' } : null)}
          onSaved={() => fetchPage(dayId, 1, false)}
        />}
        {!tableId && (entry.type!=='DEPOSIT'||entry.needsRevenueCorrection) && selectedDay?.status === 'CLOSED' && (
          activeEditor?.id === entry.id && activeEditor.kind === 'correction'
            ? <CorrectionEditor
              row={entry}
              onClose={() => setActiveEditor(null)}
              onSaved={() => fetchPage(dayId, 1, false)}
            />
            : <View className='adm-ledger-action' hoverClass='adm-ledger-export-hover'
              onClick={() => setActiveEditor({ id: entry.id, kind: 'correction' })}>
              <Text>登记更正</Text>
            </View>
        )}
      </View>
    ))}

    {hasMore && <View className='adm-ledger-more' hoverClass='adm-ledger-more-hover' onClick={loadMore}>
      <Text>{loading ? '加载中...' : `加载更多（${items.length}/${total}）`}</Text>
    </View>}
    {!hasMore && items.length > 0 && <View className='adm-ledger-end'>已显示全部账目</View>}
  </View>
}

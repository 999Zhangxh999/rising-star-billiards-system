import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Picker, Text, View } from '@tarojs/components'
import type { Day, Overview } from '@star/api'
import type { ChannelDisplay } from '../../types'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import { pendingAppealsCount } from '../../api/contract'
import AdminTabs from '../../components/AdminTabs'
import IncomeBars from '../../components/IncomeBars'
import StatusTag from '../../components/StatusTag'
import { formatDate, formatMoney } from '../../utils/money'
import { toChannelDisplays } from '../../utils/channels'
import './index.css'

export default function Home() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [selectedDayId, setSelectedDayId] = useState<string | undefined>(router.params.businessDayId)
  const [overview, setOverview] = useState<Overview>()
  const [channels, setChannels] = useState<ChannelDisplay[]>([])
  const [pendingAppeals, setPendingAppeals] = useState(0)
  const [busy, setBusy] = useState(false)

  async function load(dayId?: string) {
    setBusy(true)
    try {
      const dayPage = await api.admin.days({ size: 100 })
      setDays(dayPage.items)
      const target = dayId ?? selectedDayId ?? dayPage.items[0]?.id
      const [summary, breakdown, appeals] = await Promise.all([
        api.admin.overview(target),
        api.admin.breakdown('channels', target),
        pendingAppealsCount(),
      ])
      setOverview(summary)
      setSelectedDayId(summary.businessDayId ?? undefined)
      setChannels(toChannelDisplays(breakdown))
      setPendingAppeals(appeals)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  useDidShow(() => { void load() })

  const selectedDay = days.find(d => d.id === selectedDayId)
  const dayIndex = Math.max(0, days.findIndex(d => d.id === selectedDayId))

  function navigate(url: string) {
    void Taro.navigateTo({ url: url + (selectedDayId ? `?businessDayId=${encodeURIComponent(selectedDayId)}` : '') })
  }

  return <View className='adm-home'>
    <View className='adm-home-top'>
      <View className='adm-home-brand'>明日之星台球俱乐部 · 经营</View>
      <View className='adm-home-sub'>老板工作台</View>
    </View>

    <View className='adm-card adm-day-card'>
      <Picker mode='selector' range={days.map(d => `${formatDate(d.businessDate)} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)}
        value={dayIndex}
        onChange={e => {
          const idx = Number(e.detail.value)
          const day = days[idx]
          if (day) void load(day.id)
        }}>
        <View className='adm-day-picker'>
          <View>
            <View className='adm-day-label'>营业日</View>
            <View className='adm-day-value'>{selectedDay ? formatDate(selectedDay.businessDate) : '暂无营业日'}</View>
          </View>
          <View className='adm-day-right'>
            {selectedDay && <StatusTag text={selectedDay.status === 'OPEN' ? '营业中' : '已日结'}
              tone={selectedDay.status === 'OPEN' ? 'success' : 'neutral'} />}
            <Text className='adm-day-switch'>切换</Text>
          </View>
        </View>
      </Picker>
    </View>

    {overview && <View className='adm-card adm-hero'>
      <View className='adm-hero-label'>本营业收入（元）</View>
      <View className='adm-hero-amount'>{formatMoney(overview.totalActual)}</View>
      <View className='adm-hero-note'>团购按实际到账金额统计 · 表面金额不计入收入</View>
      <View className='adm-hero-stats'>
        <View className='adm-hero-stat'>
          <View className='adm-hero-stat-value'>{formatMoney(overview.groupFace)}</View>
          <View className='adm-hero-stat-label'>团购表面合计</View>
        </View>
        <View className='adm-hero-stat'>
          <View className='adm-hero-stat-value'>{overview.occupiedCount}</View>
          <View className='adm-hero-stat-label'>在台数</View>
        </View>
        <View className='adm-hero-stat'>
          <View className='adm-hero-stat-value'>{overview.activeBookingCount}</View>
          <View className='adm-hero-stat-label'>有效预约数</View>
        </View>
      </View>
      <View className='adm-hero-stats-note'>表面合计为团购平台显示价（不计入收入）；在台数与有效预约数由服务端实时统计</View>
      <View className='adm-entry' hoverClass='adm-entry-hover' onClick={() => navigate('/pkg-admin/pages/table-revenue/index')}>
        <Text>各台收入</Text><Text className='adm-entry-arrow'>&gt;</Text>
      </View>
    </View>}

    <View className='adm-card'>
      <View className='adm-card-title'>收入构成</View>
      <IncomeBars items={channels} totalActual={overview?.totalActual ?? '0.00'} />
      <View className='adm-card-foot'>金额与占比均由服务端统计，合计等于本营业收入</View>
    </View>

    <View className='adm-card'>
      <View className='adm-entry' hoverClass='adm-entry-hover' onClick={() => navigate('/pkg-admin/pages/ledger/index')}>
        <Text>全部账目</Text>
        <Text className='adm-entry-right'>
          {overview && overview.unconfirmedGroupCount > 0
            ? `待确认团购 ${overview.unconfirmedGroupCount} 笔` : `${overview?.orderCount ?? 0} 笔`}
          <Text className='adm-entry-arrow'> &gt;</Text>
        </Text>
      </View>
      <View className='adm-entry' hoverClass='adm-entry-hover' onClick={() => navigate('/pkg-admin/pages/reservations/index')}>
        <Text>预约情况</Text>
        <Text className='adm-entry-right'>
          {overview && overview.activeBookingCount > 0 ? `有效预约 ${overview.activeBookingCount} 笔` : ''}
          <Text className='adm-entry-arrow'> &gt;</Text>
        </Text>
      </View>
      <View className='adm-entry' hoverClass='adm-entry-hover' onClick={() => navigate('/pkg-admin/pages/appeals/index')}>
        <Text>押金申诉</Text>
        <Text className='adm-entry-right'>
          {pendingAppeals > 0 ? `待处理 ${pendingAppeals} 笔` : ''}
          <Text className='adm-entry-arrow'> &gt;</Text>
        </Text>
      </View>
      <View className='adm-entry' hoverClass='adm-entry-hover' onClick={() => navigate('/pkg-admin/pages/deposit/index')}>
        <Text>押金设置</Text><Text className='adm-entry-arrow'>&gt;</Text>
      </View>
      <View className='adm-entry' hoverClass='adm-entry-hover' onClick={() => navigate('/pkg-admin/pages/attendance/index')}>
        <Text>考勤记录</Text><Text className='adm-entry-arrow'>&gt;</Text>
      </View>
      <View className='adm-entry' hoverClass='adm-entry-hover' onClick={() => navigate('/pkg-admin/pages/corrections/index')}>
        <Text>日结更正记录</Text>
        <Text className='adm-entry-right'>
          {overview && overview.pendingCorrections > 0
            ? `待更正 ${overview.pendingCorrections} 笔` : ''}
          <Text className='adm-entry-arrow'> &gt;</Text>
        </Text>
      </View>
    </View>

    <View className='adm-refresh' onClick={() => void load()} hoverClass='adm-entry-hover'>
      <Text>{busy ? '刷新中...' : '刷新数据'}</Text>
    </View>

    <AdminTabs active='home' businessDayId={selectedDayId} />
  </View>
}

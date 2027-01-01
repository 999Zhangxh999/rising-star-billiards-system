import { dailyNumber } from '@star/api'
import { tableName } from '@star/api'
import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Input, Picker, Text, View } from '@tarojs/components'
import { requestId } from '@star/api'
import type { Day } from '@star/api'
import { api } from '../../../services/request'
import { describeError, errorCode } from '../../api/admin'
import {
  adminAppeals,
  contractModeLabel,
  resolveAppeal,
  type AppealItem,
  type AppealResolveInput,
} from '../../api/contract'
import StatusTag from '../../components/StatusTag'
import { formatClock, formatDate } from '../../utils/money'
import {
  APPEAL_STATUS_OPTIONS,
  appealOutcomeText,
  appealReasonOf,
  appealStatusOf,
  maskedAppealPhone,
  validAppealNote,
} from '../../utils/appeals'
import './index.css'

const REFRESH_CODES = new Set([
  'APPEAL_EXISTS', 'APPEAL_REJECTED', 'APPEAL_WINDOW_CLOSED',
  'APPEAL_ALREADY_RESOLVED', 'IDEMPOTENCY_KEY_REUSED', 'BUSINESS_DAY_CLOSED',
])

export default function AppealsPage() {
  const router = useRouter()
  const [days, setDays] = useState<Day[]>([])
  const [dayId, setDayId] = useState<string>(router.params.businessDayId ?? '')
  const [statusIndex, setStatusIndex] = useState(0)
  const [items, setItems] = useState<AppealItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<'new' | 'legacy'>('legacy')
  const [editing, setEditing] = useState<{ appealId: string; result: 'ACCEPTED' | 'REJECTED' } | null>(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const highlighted = router.params.appealId ?? ''

  async function load(targetDay = dayId, targetStatusIndex = statusIndex) {
    setLoading(true)
    try {
      const status = APPEAL_STATUS_OPTIONS[targetStatusIndex]?.key
      const result = await adminAppeals({
        businessDayId: targetDay || undefined,
        status,
        page: 1,
        size: 50,
      })
      setMode(result.mode)
      setItems(result.items)
      setTotal(result.total)
      setLoadError('')
    } catch (error) {
      setLoadError(describeError(error))
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  useDidShow(() => {
    void (async () => {
      try {
        const dayPage = await api.admin.days({ size: 100 })
        setDays(dayPage.items)
      } catch {
        // 营业日列表失败不阻断申诉列表
      }
      await load()
    })()
  })

  const dayLabels = ['全部营业日', ...days.map(d => `${formatDate(d.businessDate)} ${d.status === 'OPEN' ? '营业中' : '已日结'}`)]
  const dayIndex = dayId ? Math.max(0, days.findIndex(d => d.id === dayId)) + 1 : 0

  function startEdit(appealId: string, result: 'ACCEPTED' | 'REJECTED') {
    setEditing({ appealId, result })
    setNote('')
  }

  async function submitDecision() {
    if (!editing || submitting) return
    if (!validAppealNote(note)) {
      Taro.showToast({ title: '处理意见最多 200 字', icon: 'none' })
      return
    }
    const input: AppealResolveInput = { result: editing.result, note: note.trim() || undefined }
    setSubmitting(true)
    try {
      await resolveAppeal(editing.appealId, input, requestId())
      setEditing(null)
      setNote('')
      // 处理成功后重新读取原营业日报表，确保退款到账冲减后的汇总可见
      if (dayId) await api.admin.overview(dayId).catch(() => undefined)
      await load()
      Taro.showToast({ title: editing.result === 'ACCEPTED' ? '已同意，退款到账后原日冲减' : '已驳回', icon: 'none' })
    } catch (error) {
      const code = errorCode(error)
      if (code && REFRESH_CODES.has(code)) {
        Taro.showToast({ title: `${describeError(error)}，正在刷新`, icon: 'none' })
        setEditing(null)
        await load()
      } else {
        Taro.showToast({ title: describeError(error), icon: 'none' })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return <View className='adm-ap-page'>
    <View className='adm-ap-head'>
      <Text className='adm-ap-title'>押金申诉</Text>
      <Text className='adm-ap-sub'>同意后原路全额退押金 · 仅到账成功冲减原营业日 · 驳回为最终决定</Text>
    </View>

    <View className='adm-card'>
      <Picker mode='selector' range={dayLabels} value={dayIndex}
        onChange={e => {
          const index = Number(e.detail.value)
          const next = index === 0 ? '' : days[index - 1]?.id ?? ''
          if (next === dayId) return
          setDayId(next)
          setEditing(null)
          void load(next, statusIndex)
        }}>
        <View className='adm-ap-filter'>
          <Text>营业日：{dayId ? (days.find(d => d.id === dayId) ? formatDate(days.find(d => d.id === dayId)!.businessDate) : '指定营业日') : '全部营业日'}</Text>
          <Text className='adm-ap-switch'>切换</Text>
        </View>
      </Picker>
      <Picker mode='selector' range={APPEAL_STATUS_OPTIONS.map(o => o.label)} value={statusIndex}
        onChange={e => {
          const index = Number(e.detail.value)
          if (index === statusIndex) return
          setStatusIndex(index)
          setEditing(null)
          void load(dayId, index)
        }}>
        <View className='adm-ap-filter'>
          <Text>状态：{APPEAL_STATUS_OPTIONS[statusIndex]?.label}</Text>
          <Text className='adm-ap-switch'>切换</Text>
        </View>
      </Picker>
      <View className='adm-ap-note'>共 {total} 条申诉 · 处理人、时间与处理意见留痕</View>
      <View className='adm-ap-mode'>{contractModeLabel(mode)}</View>
    </View>

    {items.length === 0 && !loading && <View className='adm-card adm-ap-empty'>
      {loadError ? `加载失败：${loadError}` : '当前条件下暂无押金申诉'}
    </View>}

    {items.map(item => {
      const state = appealStatusOf(item.status)
      const isEditing = editing?.appealId === item.appealId
      return <View className={`adm-card adm-ap-row${highlighted === item.appealId ? ' adm-ap-row--focus' : ''}`} key={item.appealId}>
        <View className='adm-ap-row-top'>
          <Text className='adm-ap-reason'>{appealReasonOf(item.reason, item.reasonText)}</Text>
          <StatusTag text={state.label} tone={state.tone} />
        </View>
        {(item.tableCode || item.name || item.phoneLast4) && (
          <View className='adm-ap-person'>
            <Text>{item.tableCode ? tableName(item.tableCode) : ''}{item.name ? ` · ${item.name}` : ''}</Text>
            <Text className='adm-ap-phone'>{maskedAppealPhone(item.phoneLast4)}</Text>
          </View>
        )}
        {item.description && <View className='adm-ap-desc'>顾客说明：{item.description}</View>}
        <View className='adm-ap-meta'>提交 {formatClock(item.createdAt)}
          {item.resolvedAt ? ` · 处理 ${formatClock(item.resolvedAt)}` : ''}
        </View>
        <View className='adm-ap-meta'>{appealOutcomeText(item.status, item.refundStatus)}</View>
        {item.resolutionNote && <View className='adm-ap-meta'>处理意见：{item.resolutionNote}</View>}
        <View className='adm-ap-id'>预约单 {dailyNumber(item.dailyNo)} · {item.businessDate || item.createdAt.slice(0,10)}</View>

        {item.status === 'PENDING' && !isEditing && (
          <View className='adm-ap-actions'>
            <View className='adm-ap-btn adm-ap-btn--accept' hoverClass='adm-ap-hover'
              onClick={() => startEdit(item.appealId, 'ACCEPTED')}>同意并退款</View>
            <View className='adm-ap-btn adm-ap-btn--reject' hoverClass='adm-ap-hover'
              onClick={() => startEdit(item.appealId, 'REJECTED')}>驳回</View>
          </View>
        )}

        {isEditing && (
          <View className='adm-ap-editor'>
            <View className='adm-ap-editor-title'>
              {editing.result === 'ACCEPTED' ? '确认同意并原路退款' : '确认驳回（不可再次申诉）'}
            </View>
            <Input className='adm-ap-input' value={note} maxlength={200}
              placeholder='处理意见（选填，最多 200 字）' onInput={e => setNote(e.detail.value)} />
            <View className='adm-ap-actions'>
              <View className='adm-ap-btn adm-ap-btn--cancel' hoverClass='adm-ap-hover'
                onClick={() => { setEditing(null); setNote('') }}>取消</View>
              <View className='adm-ap-btn adm-ap-btn--accept' hoverClass='adm-ap-hover'
                onClick={() => void submitDecision()}>{submitting ? '提交中...' : '确认提交'}</View>
            </View>
          </View>
        )}
      </View>
    })}
  </View>
}

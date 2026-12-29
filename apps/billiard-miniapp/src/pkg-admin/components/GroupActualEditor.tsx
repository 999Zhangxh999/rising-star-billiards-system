import { useState } from 'react'
import Taro from '@tarojs/taro'
import { Button, Input, Text, View } from '@tarojs/components'
import { api } from '../../services/request'
import { describeError } from '../api/admin'
import { formatMoney, normalizeMoneyInput } from '../utils/money'
import type { Amount } from '../types'
import './GroupActualEditor.css'

export default function GroupActualEditor({
  orderId, faceAmount, actualAmount, open, onOpenChange, onSaved,
}: {
  orderId: string
  faceAmount: Amount | null
  actualAmount: Amount | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => Promise<void> | void
}) {
  const [draft, setDraft] = useState(actualAmount ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(value: string) {
    const amount = normalizeMoneyInput(value)
    if (!amount) {
      Taro.showToast({ title: '金额格式不正确，最多两位小数', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      await api.admin.actual(orderId, amount, reason.trim() || undefined)
      setDraft(amount)
      setReason('')
      onOpenChange(false)
      await onSaved()
      Taro.showToast({ title: '实收已保存', icon: 'success' })
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return <View className='adm-editor'>
    <View className='adm-editor-summary'>
      <Text>表面 {formatMoney(faceAmount, false)}</Text>
      <Text className={`adm-editor-actual ${actualAmount == null ? 'adm-editor-pending' : ''}`}>
        已确认实收 {formatMoney(actualAmount)}
      </Text>
    </View>
    {!open ? (
      <View className='adm-editor-trigger' hoverClass='adm-editor-hover' onClick={() => {
        setDraft(actualAmount ?? '')
        onOpenChange(true)
      }}>
        <Text>{actualAmount == null ? '补录实收' : '更正实收'}</Text>
      </View>
    ) : <View className='adm-editor-form'>
      <View className='adm-editor-line'>
        <Text className='adm-editor-label'>实收金额（元）</Text>
        <Input className='adm-editor-input' type='digit' value={draft}
          placeholder='请输入实际到账金额' onInput={e => setDraft(e.detail.value)} />
      </View>
      <View className='adm-editor-line'>
        <Text className='adm-editor-label'>备注（选填）</Text>
        <Input className='adm-editor-input' value={reason}
          placeholder='更正原因' onInput={e => setReason(e.detail.value)} />
      </View>
      <View className='adm-editor-tip'>未确认不参与收入统计；确认到账零元请显式点击下方可提交 ¥0.00。</View>
      <View className='adm-editor-actions'>
        <Button size='mini' className='adm-editor-zero' disabled={busy}
          onClick={() => void save('0.00')}>确认到账零元</Button>
        <Button size='mini' className='adm-editor-save' disabled={busy}
          onClick={() => void save(draft)}>保存实收</Button>
        <Button size='mini' className='adm-editor-cancel' disabled={busy}
          onClick={() => onOpenChange(false)}>取消</Button>
      </View>
    </View>}
  </View>
}

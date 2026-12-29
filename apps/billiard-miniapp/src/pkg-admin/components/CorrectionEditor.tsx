import { useState } from 'react'
import Taro from '@tarojs/taro'
import { Button, Input, Text, View } from '@tarojs/components'
import { requestId, type CorrectionInput, type Ledger } from '@star/api'
import { api } from '../../services/request'
import { describeError, errorCode } from '../api/admin'
import { formatMoney } from '../utils/money'
import { buildCorrectionInput, correctionFieldLabel, correctionOptions } from '../utils/corrections'
import './CorrectionEditor.css'

export default function CorrectionEditor({
  row, onSaved, onClose,
}: {
  row: Ledger
  onSaved: () => Promise<void> | void
  onClose: () => void
}) {
  const options = correctionOptions(row)
  const [field, setField] = useState<CorrectionInput['field']>(options[0].field)
  const [draft, setDraft] = useState(options[0].expected ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState(() => ({ key: requestId(), form: '' }))

  const current = options.find(o => o.field === field) ?? options[0]
  const form = `${field}|${draft}|${reason}`
  const key = token.form === form ? token.key : requestId()

  function selectField(next: CorrectionInput['field']) {
    const option = options.find(o => o.field === next)
    if (!option || option.expected == null) return
    setField(next)
    setDraft(option.expected)
  }

  async function submit() {
    const result = buildCorrectionInput(row, field, draft, reason)
    if (!result.input) {
      Taro.showToast({ title: result.error || '请检查输入', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      await api.admin.correct(result.input, key)
      setToken({ key: requestId(), form: '' })
      onClose()
      await onSaved()
      Taro.showToast({ title: '已更正，原营业日金额已更新', icon: 'success' })
    } catch (error) {
      if (errorCode(error) === 'VERSION_CONFLICT') {
        onClose()
        await onSaved()
      }
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return <View className='adm-correction'>
    <View className='adm-correction-head'>
      <Text className='adm-correction-title'>日结后错账更正</Text>
      <Text className='adm-correction-origin'>原值 {formatMoney(current.expected)}</Text>
    </View>

    {options.length > 1 && <View className='adm-correction-fields'>
      {options.map(option => {
        const disabled = option.expected == null
        return <View
          key={option.field}
          className={`adm-correction-field ${field === option.field ? 'adm-correction-field-active' : ''} ${disabled ? 'adm-correction-field-disabled' : ''}`}
          hoverClass='adm-correction-hover'
          onClick={() => selectField(option.field)}>
          <Text>{correctionFieldLabel(option.field)}</Text>
        </View>
      })}
    </View>}

    <View className='adm-correction-line'>
      <Text className='adm-correction-label'>{current.label}（元）</Text>
      <Input className='adm-correction-input' type='digit' value={draft}
        placeholder='请输入更正后的最终金额' onInput={e => setDraft(e.detail.value)} />
    </View>
    <View className='adm-correction-line'>
      <Text className='adm-correction-label'>更正原因（必填）</Text>
      <Input className='adm-correction-input' value={reason}
        placeholder='例如 核对现场收款凭证' maxlength={200} onInput={e => setReason(e.detail.value)} />
    </View>
    <View className='adm-correction-tip'>
      {current.tip}。金额归原营业日，操作时间与原因记入审计；提交后请刷新看板核对。
    </View>
    <View className='adm-correction-actions'>
      <Button size='mini' className='adm-correction-submit' disabled={busy} onClick={() => void submit()}>确认更正</Button>
      <Button size='mini' className='adm-correction-cancel' disabled={busy} onClick={onClose}>取消</Button>
    </View>
  </View>
}

import { useState } from 'react'
import Taro, { useDidShow } from '@tarojs/taro'
import { Button, Input, Text, View } from '@tarojs/components'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import { formatMoney, normalizeMoneyInput, toCents } from '../../utils/money'
import './index.css'

export default function Deposit() {
  const [current, setCurrent] = useState('20.00')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    try {
      const board = await api.admin.tables()
      setCurrent(board.depositAmount || '20.00')
      setDraft(board.depositAmount || '20.00')
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    }
  }
  useDidShow(() => { void load() })

  async function save() {
    const amount = normalizeMoneyInput(draft)
    if (!amount || toCents(amount) <= 0) {
      Taro.showToast({ title: '请输入大于 0 的金额，最多两位小数', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      await api.admin.deposit(amount)
      setCurrent(amount)
      await load()
      Taro.showToast({ title: '押金已更新', icon: 'success' })
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return <View className='adm-deposit'>
    <View className='adm-deposit-title'>押金设置</View>
    <View className='adm-card'>
      <View className='adm-deposit-label'>当前新预约押金</View>
      <View className='adm-deposit-current'>{formatMoney(current)}</View>
      <View className='adm-deposit-tip'>球台与麻将室共用此押金，默认 20 元。修改仅影响新预约，已有订单按原金额退款。</View>
    </View>
    <View className='adm-card'>
      <View className='adm-deposit-label'>调整为（元）</View>
      <Input className='adm-deposit-input' type='digit' value={draft}
        placeholder='例如 25.00' onInput={e => setDraft(e.detail.value)} />
      <Button className='adm-deposit-btn' disabled={busy} onClick={() => void save()}>保存押金金额</Button>
    </View>
  </View>
}

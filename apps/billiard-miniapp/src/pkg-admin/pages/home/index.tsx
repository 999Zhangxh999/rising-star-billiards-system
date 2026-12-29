import { useState } from 'react'
import { Button, Input, Text, View } from '@tarojs/components'
import { useDidShow } from '@tarojs/taro'
import type { Ledger, Overview } from '@star/api'
import { api, report } from '../../../services/request'

export default function Home() {
  const [data, setData] = useState<Overview>()
  const [ledger, setLedger] = useState<Ledger[]>([])
  const [deposit, setDeposit] = useState('')
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  async function refresh(action?: () => Promise<unknown>) {
    setBusy(true)
    try {
      if (action) await action()
      const [summary, board] = await Promise.all([api.admin.overview(), api.admin.tables()])
      setData(summary)
      setDeposit(board.depositAmount)
      const entries = await api.admin.ledger({ businessDayId: summary.businessDayId ?? undefined, size: 100 })
      setLedger(entries.items.filter(e => e.type === 'GROUP'))
    } catch (error) { report(error) }
    finally { setBusy(false) }
  }
  useDidShow(() => { void refresh() })

  return <View className='screen'>
    <View className='title'>经营概览</View>
    <View className='note'>当前或最近营业日 · 内部联调</View>
    {data && <View className='surface'>
      <View>已确认实收（元）</View>
      <View className='amount'>{data.totalActual}</View>
      <View className='row'><Text>常规实收</Text><Text>{data.regularActual}</Text></View>
      <View className='row'><Text>团购表面金额</Text><Text>团购已确认实收</Text></View>
      <View className='row'><Text>{data.groupFace}</Text><Text>{data.groupActual}</Text></View>
      <View className='row'><Text>手工押金收入</Text><Text>{data.depositRevenue}</Text></View>
      <View className='note'>待确认团购 {data.unconfirmedGroupCount} 笔 · 押金待更正 {data.pendingCorrections} 笔</View>
      <Button className='secondary' disabled={busy} onClick={() => refresh()}>刷新</Button>
    </View>}
    <View className='surface'>
      <View>新预约押金（元）</View>
      <Input type='digit' value={deposit} onInput={e => setDeposit(e.detail.value)} />
      <Button disabled={busy || !deposit} onClick={() => refresh(() => api.admin.deposit(deposit))}>保存押金</Button>
    </View>
    {ledger.map(e => <View className='surface' key={e.id}>
      <View>{e.channel} · {e.startedAt.slice(11, 16)} · 表面 ¥{e.faceAmount}</View>
      <Input type='digit' placeholder='未确认实收' value={amounts[e.id] ?? e.actualAmount ?? ''}
        onInput={event => setAmounts({ ...amounts, [e.id]: event.detail.value })} />
      <Button disabled={busy || !amounts[e.id]} onClick={() => refresh(() => api.admin.actual(e.id, amounts[e.id]))}>保存团购实收</Button>
    </View>)}
  </View>
}

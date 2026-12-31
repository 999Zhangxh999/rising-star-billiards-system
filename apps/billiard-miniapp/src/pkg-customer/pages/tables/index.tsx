import { MAHJONG_ROOM, tableName } from '@star/api'
import { useRef, useState } from 'react'
import { Button, Input, Text, View } from '@tarojs/components'
import { useDidHide, useDidShow, useUnload } from '@tarojs/taro'
import type { Board, Booking } from '@star/api'
import { api, report } from '../../../services/request'

const labels = { FREE: '空闲', RESERVED: '已预约', IN_USE_GROUP: '使用中', IN_USE_REGULAR: '使用中', DISABLED: '停用' }
const states = { WAIT_PAY: '等待支付', ACTIVE: '预约成功', TIMED_OUT: '已超时', FULFILLED: '已到店',
  FULFILLED_LATE: '已通融开台', CANCELLED: '已取消', PAY_CONFLICT: '未取得球台', PAY_CLOSED: '支付已关闭' }

export default function Tables() {
  const [board, setBoard] = useState<Board>()
  const [name, setName] = useState<string>()
  const [order, setOrder] = useState<Booking>()
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval>>()
  const current = useRef<string>()
  const sequence = useRef(0)

  async function reload() {
    const version = ++sequence.current
    try {
      const data = await api.customer.tables()
      const detail = current.current ? await api.customer.detail(current.current) : undefined
      if (version === sequence.current) {
        setBoard(data)
        setOrder(detail)
      }
    } catch (error) { report(error) }
  }
  function stop() { clearInterval(timer.current) }
  useDidShow(() => { stop(); void reload(); timer.current = setInterval(reload, 5000) })
  useDidHide(stop)
  useUnload(stop)

  async function run(action: () => Promise<Booking>) {
    setBusy(true)
    try {
      const result = await action()
      current.current = result.bookingId
      setOrder(result)
      await reload()
    } catch (error) { report(error) }
    finally { setBusy(false) }
  }

  return <View className='screen'>
    <View className='alert'>模拟支付 · 仅测试环境</View>
    <View className='title'>今日球台</View>
    <View className='note'>{board?.accepting ? '支付后最多保留 30 分钟，当日 24:00 截止' : '当前未开放预约'}</View>
    {order && <View className='surface'>
      <View className='row'><Text>{tableName(order.tableCode)} · 尾号 {order.phoneLast4}</Text><Text>{states[order.status]}</Text></View>
      {order.status === 'WAIT_PAY' && order.paymentNo &&
        <Button disabled={busy} onClick={() => run(() => api.customer.simulate(order.paymentNo!))}>模拟支付 ¥{order.depositAmount}</Button>}
      {order.status === 'ACTIVE' && <>
        <View>保留至 {order.expiresAt?.slice(0, 19).replace('T', ' ')}</View>
        <Button className='secondary' disabled={busy} onClick={() => run(() => api.customer.cancel(order.bookingId))}>取消并退回押金</Button>
      </>}
      {order.refundStatus === 'SUCCESS' && <View className='note'>模拟押金已退回</View>}
    </View>}
    <View className='surface'>
      <Input placeholder='称呼（默认模拟微信名）' maxlength={64} onInput={e => setName(e.detail.value)} />
      {board?.items.map(t => <View key={t.id} className='row'>
        <Text>{t.code === MAHJONG_ROOM ? '麻将室' : t.code + ' 号 · ' + t.type}</Text>
        {t.canReserve && !['ACTIVE', 'WAIT_PAY'].includes(order?.status ?? '') ?
          <Button size='mini' disabled={busy} onClick={() => run(() => api.customer.reserve(t.id, name, board.depositAmount))}>预约 ¥{board.depositAmount}</Button>
          : <Text className='note'>{t.reservationPaused ? '暂停预约' : labels[t.status]}</Text>}
      </View>)}
    </View>
  </View>
}

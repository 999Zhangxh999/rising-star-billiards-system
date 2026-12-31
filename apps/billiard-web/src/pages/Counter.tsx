import { MAHJONG_ROOM, tableName } from '@star/api'
import { Alert, App, Button, Space, Tag } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { SessionDialog, type Operation } from '../components/SessionDialog'
import { ShiftControls, type Run } from '../components/ShiftControls'

const labels = { FREE: '空闲', RESERVED: '已预约', IN_USE_REGULAR: '常规计时', IN_USE_GROUP: '团购计时', DISABLED: '停用' }
const polling = { refetchInterval: 5000, refetchIntervalInBackground: false }

export function Counter() {
  const cache = useQueryClient()
  const { message, modal } = App.useApp()
  const [operation, setOperation] = useState<Operation>()
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState(false)
  const shift = useQuery({ queryKey: ['shift'], queryFn: api.staff.current, ...polling })
  const board = useQuery({ queryKey: ['tables'], queryFn: api.staff.tables, ...polling })
  const queue = useQuery({ queryKey: ['queue'], queryFn: () => api.staff.bookings({ size: 100 }), ...polling })
  const onDuty = !!shift.data?.onDuty

  useEffect(() => {
    let closed = false
    let socket: WebSocket | undefined
    api.staff.ticket().then(({ ticket }) => {
      if (closed) return
      const scheme = location.protocol === 'https:' ? 'wss://' : 'ws://'
      socket = new WebSocket(scheme + location.host + '/ws/staff?ticket=' + ticket)
      socket.onopen = () => setLive(true)
      socket.onclose = () => setLive(false)
      socket.onmessage = () => {
        message.info('收到新预约')
        void cache.invalidateQueries()
      }
    }).catch(() => setLive(false))
    return () => { closed = true; socket?.close() }
  }, [cache, message])

  const run: Run = async action => {
    if (busy) return false
    setBusy(true)
    try {
      await action()
      message.success('操作成功')
      return true
    } catch (error) {
      message.error((error as Error).message)
      return false
    } finally {
      await cache.invalidateQueries()
      setBusy(false)
    }
  }

  return <main className='counter'>
    <header>
      <div className='brand'><span>8</span> 明日之星台球俱乐部</div>
      <Space wrap>
        <Tag color={live ? 'green' : 'orange'}>{live ? '实时连接' : '每 5 秒刷新'}</Tag>
        <ShiftControls onDuty={onDuty} run={run} busy={busy} />
        <Button type='text' onClick={() => api.logout().catch(() => message.warning('请重新登录')).finally(() => cache.clear())}>退出</Button>
      </Space>
    </header>
    <div className='row'>
      <h1>球台总览</h1>
      <span>{shift.data?.day?.businessDate ?? '未开班'} · {board.data?.accepting ? '开放预约' : '预约关闭'}</span>
    </div>
    {(board.error || shift.error || queue.error) && <Alert type='error' message='数据加载失败，请检查服务连接' />}
    <div className='grid'>
      {board.data?.items.map(t => <article key={t.id} data-state={t.status}>
        <div className='row'><strong>{tableName(t.code, '')}</strong><Tag>{labels[t.status]}</Tag></div>
        <p>{t.code === MAHJONG_ROOM ? '常规计时 / 团购' : t.type} {t.reservationPaused && ' · 暂停预约'}</p>
        {t.status === 'FREE' && <Button block disabled={!onDuty} onClick={() => setOperation({ table: t })}>开台</Button>}
        {t.status.startsWith('IN_USE') && <Button block disabled={!onDuty} onClick={() => setOperation({ table: t, closeId: t.refId! })}>关台</Button>}
        {t.status === 'RESERVED' && <small>请在下方核对预约单</small>}
      </article>)}
    </div>
    <h2>预约队列</h2>
    <section>
      {queue.data?.items.filter(b => ['ACTIVE','TIMED_OUT','FULFILLED_LATE'].includes(b.status)).map(b => {
        const table = board.data?.items.find(t => t.id === b.tableId)
        return <div className='row booking' key={b.bookingId}>
          <Space wrap>
            <b>{tableName(b.tableCode)}</b>
            <span>{b.name} · {b.maskedPhone}</span>
            <span>{dayjs(b.paidAt).format('HH:mm')} 预约</span>
            <Tag>{b.status === 'ACTIVE' ? '保留至 ' + dayjs(b.expiresAt).format('HH:mm') : b.status === 'TIMED_OUT' ? '已超时' : '已通融开台'}</Tag>
          </Space>
          <Space wrap>
            <Button disabled={!onDuty} onClick={async () => {
              try { modal.info({ title: '完整手机号 · 查看已留痕', content: (await api.staff.phone(b.bookingId)).phone }) }
              catch (e) { message.error((e as Error).message) }
            }}>查看号码</Button>
            {b.status !== 'FULFILLED_LATE' && table &&
              <Button type='primary' disabled={!onDuty || (b.status === 'TIMED_OUT' && table.status !== 'FREE')}
                onClick={() => setOperation({ table, bookingId: b.bookingId })}>
                {b.status === 'ACTIVE' ? '到店开台' : '通融开台'}
              </Button>}
            {b.status === 'FULFILLED_LATE' && !b.refundStatus &&
              <Button disabled={!onDuty || busy} onClick={() => modal.confirm({ title: '确认退回该笔预约押金？',
                onOk: () => run(() => api.staff.refund(b.bookingId)) })}>退押金</Button>}
            {b.refundStatus === 'SUCCESS' && <Tag>已退押金</Tag>}
          </Space>
        </div>
      })}
      {!queue.data?.items.some(b => ['ACTIVE','TIMED_OUT','FULFILLED_LATE'].includes(b.status)) && <small>暂无待处理预约</small>}
    </section>
    {operation && <SessionDialog operation={operation} run={run} busy={busy} done={() => setOperation(undefined)} />}
  </main>
}

import { Alert, App, Button, Drawer, Empty, Input, Pagination, Select, Space, Tabs, Tag } from 'antd'
import { tableName, ApiError, type Booking, type Table } from '@star/api'
import dayjs from 'dayjs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { Floor } from '../components/Floor'
import { Appeals } from '../components/Appeals'
import { Move, Packages } from '../components/Operations'
import { Ledgers } from '../components/Ledgers'
import { SessionDialog, type Operation } from '../components/SessionDialog'
import { ShiftControls, type Run } from '../components/ShiftControls'
import { Timer, serverNow } from '../components/Timer'
import { allPages, bookingLabels, canArrive, refundLabel, tableLabels } from '../counter'
import { useAuth } from '../stores/auth'

const polling = { refetchInterval: 5000, refetchIntervalInBackground: false }
const root = ['counter']
const pageSize = 8

export function Counter() {
  const cache = useQueryClient()
  const { message, modal } = App.useApp()
  const session = useAuth(s => s.session)
  const [operation, setOperation] = useState<Operation>()
  const [selected, selectTable] = useState<string>()
  const [tab, setTab] = useState('floor')
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(()=>sessionStorage.getItem('staff-review')==='1')
  const [live, setLive] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [status, setStatus] = useState<string | undefined>()
  const [page, setPage] = useState(1)
  const [tail, setTail] = useState('')
  const [tableFilter, setTableFilter] = useState<string>()
  const [now, setNow] = useState(Date.now)
  const writing = useRef(false)
  const refresh = useCallback(() => cache.invalidateQueries({ queryKey: root }), [cache])
  const me = useQuery({queryKey: [...root,'me',session?.user.id], queryFn: () => api.call<{user:{id:string;role:string};onDuty:boolean}>('/auth/me'), ...polling})
  const shift = useQuery({ queryKey: [...root, 'shift'], queryFn: api.staff.current, ...polling })
  const board = useQuery({ queryKey: [...root, 'tables'], queryFn: api.staff.tables, ...polling })
  const onDuty = shift.data?.onDuty === true
  const day = shift.data?.day
  const dayId = day?.id ?? ''
  const clock = board.data ? { serverTime: board.data.serverTime, receivedAt: board.dataUpdatedAt } : undefined
  const tables = board.data?.items ?? []
  const searching = tail.length > 0 || !!tableFilter
  const queue = useQuery({
    queryKey: [...root, 'queue', dayId, status, searching ? 'search' : page],
    enabled: !!dayId && tab === 'floor',
    queryFn: async () => searching
      ? { items: await allPages(p => api.staff.bookings({ businessDayId: dayId, status, page: p, size: 100 })), total: 0 }
      : api.staff.bookings({ businessDayId: dayId, status, page, size: pageSize }),
    ...polling,
  })
  const active = useQuery({
    queryKey: [...root, 'active-reservations', dayId, selected, tables.find(t=>t.id===selected)?.pendingPayment], enabled: !!dayId && !!selected,
    queryFn: () => allPages(p => api.staff.bookings({ businessDayId: dayId, status: tables.find(t=>t.id===selected)?.pendingPayment ? 'WAIT_PAY' : 'ACTIVE', page: p, size: 100 })),
    ...polling,
  })
  const orders = useQuery({
    queryKey: [...root, 'sessions', dayId], enabled: !!dayId && (tab === 'floor' || !!selected)
      && tables.some(t => t.status.startsWith('IN_USE')),
    queryFn: () => allPages(p => api.staff.orders({ page: p, size: 100 })), ...polling,
  })

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    const offline = () => setOnline(false)
    const reconnect = () => { setOnline(true); void refresh() }
    window.addEventListener('offline', offline)
    window.addEventListener('online', reconnect)
    return () => {
      window.clearInterval(tick)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', reconnect)
    }
  }, [refresh])

  useEffect(() => {
    const seen = new Set<string>()
    let stopped = false
    let socket: WebSocket | undefined
    let retry: number | undefined
    let attempt = 0
    const schedule = () => {
      if (stopped) return
      setLive(false)
      retry = window.setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(attempt++, 5)))
    }
    async function connect() {
      try {
        const { ticket } = await api.staff.ticket()
        if (stopped) return
        const scheme = location.protocol === 'https:' ? 'wss://' : 'ws://'
        socket = new WebSocket(scheme + location.host + '/ws/staff?ticket=' + encodeURIComponent(ticket))
        socket.onopen = () => { attempt = 0; setLive(true); void refresh() }
        socket.onmessage = event => {
          try {
            const id = JSON.parse(event.data).eventId
            if (id && seen.has(id)) return
            if (id) seen.add(id)
            if (seen.size > 500) seen.delete(seen.values().next().value!)
          } catch { /* unstructured notification still invalidates */ }
          void refresh()
        }
        socket.onerror = () => socket?.close()
        socket.onclose = schedule
      } catch { schedule() }
    }
    if (online) void connect()
    else setLive(false)
    return () => { stopped = true; window.clearTimeout(retry); socket?.close() }
  }, [online, refresh])

  const fresh = online && !!shift.data && !!board.data && !shift.error && !board.error
    && now - Math.min(shift.dataUpdatedAt, board.dataUpdatedAt) < 15000
  const available = me.data?.user.role === 'STAFF' && me.data.user.id === session?.user.id && !me.error && me.data.onDuty === onDuty && fresh && !uncertain
  const writable = available && onDuty && day?.status === 'OPEN'
  const run: Run = async action => {
    if (!available || writing.current) return false
    writing.current = true
    setBusy(true)
    try {
      await action()
      message.success('服务器已确认操作')
      return true
    } catch (error) {
      if (!(error instanceof ApiError)) { sessionStorage.setItem('staff-review','1'); setUncertain(true) }
      else if (/CONFLICT|OCCUPIED|ALREADY|EXPIRED/.test(error.response.code)) setOperation(undefined)
      await refresh()
      if (error instanceof ApiError) message.error([error.response.code,error.message,error.response.traceId].join(' · '))
      else message.error('未收到操作结果。请核对刷新后的状态和单据。')
      return false
    } finally {
      try { await refresh() } finally { writing.current = false; setBusy(false) }
    }
  }

  const table = tables.find(t => t.id === selected)
  const reservation = active.data?.find(b => b.bookingId === table?.refId && b.tableId === table.id)
  const order = orders.data?.find(o => o.id === table?.refId && o.tableId === table.id && o.status === 'IN_USE')
  const located = searching ? (queue.data?.items ?? []).filter(b =>
    (!tail || b.phoneLast4.endsWith(tail)) && (!tableFilter || b.tableId === tableFilter)) : []
  const results = searching ? located.slice((page - 1) * pageSize, page * pageSize) : queue.data?.items ?? []
  const occupancies = tables.filter(t => t.status.startsWith('IN_USE')).length
  const reservations = tables.filter(t => t.status === 'RESERVED' && !t.pendingPayment).length
  const blockers = [day && shift.data!.serverTime.slice(0,10) <= day.businessDate ? '次日零点后才能收班' : '', occupancies ? '使用中球台' : '', reservations ? '有效预约' : ''].filter(Boolean)
  const returnToFloor = () => setTab('floor')
  const arrival = (b: Booking, t: Table) => setOperation({ table: t, bookingId: b.bookingId })
  const canUse = writable && !busy

  function bookingCard(b: Booking) {
    const t = tables.find(row => row.id === b.tableId)
    return <article className='queue-item' key={b.bookingId}>
      <div className='row'><h3>{tableName(b.tableCode)}</h3><Tag color={b.status === 'ACTIVE' ? 'gold' : undefined}>{bookingLabels[b.status]}</Tag></div>
      <div className='row'><span>{b.name || '顾客'} · 尾号 {b.phoneLast4 || '未提供'}</span>
        {b.status === 'WAIT_PAY' && <Timer at={b.payDeadline} mode='remaining' sample={clock} expire={refresh} />}
        {b.status === 'ACTIVE' && <Timer at={b.expiresAt} mode='remaining' sample={clock} expire={refresh} />}</div>
      {b.status === 'WAIT_PAY' && <small>支付截止 {dayjs(b.payDeadline).format('MM-DD HH:mm:ss')}</small>}
      {b.status !== 'WAIT_PAY' && b.expiresAt && <small>保留至 {dayjs(b.expiresAt).format('MM-DD HH:mm:ss')}</small>}
      <small>下单 {dayjs(b.createdAt).format('MM-DD HH:mm:ss')}</small>
      {b.status==='TIMED_OUT' && t && (t.status!=='FREE'||!t.enabled) && <p>原台不可用，可另选空闲台现场开新单，原押金不自动退。</p>}
      <p className='refund'>{refundLabel(b.refundStatus)}</p>
      <Space wrap>
        <Button size='small' disabled={!canUse} onClick={async () => {
          try { modal.info({ title: '授权核验 · 查看已留痕', content: (await api.staff.phone(b.bookingId)).phone }) }
          catch (e) { message.error((e as Error).message) }
        }}>查看号码</Button>
        {(b.status === 'ACTIVE' || b.status === 'TIMED_OUT') && t && <Button size='small' type='primary'
          disabled={!canUse || queue.isError || !canArrive(b, t, dayId, serverNow(clock))}
          onClick={() => arrival(b, t)}>{b.status === 'ACTIVE' ? '核验并开台' : '通融开台'}</Button>}
        {b.status === 'FULFILLED_LATE' && b.refundStatus === null && <Button size='small' disabled={!canUse || queue.isError}
          onClick={() => modal.confirm({ title: '确认退回该笔预约押金？',
            content: '仅按服务器实际退款状态展示结果。', onOk: () => run(() => api.staff.refund(b.bookingId)) })}>退押金</Button>}
      </Space>
    </article>
  }

  return <main className='counter'>
    <header className='topbar'>
      <div className='brand'><span>8</span><div>明日之星台球俱乐部<small>内测 · 模拟登录、支付和退款</small></div></div>
      <Space wrap>
        <span>营业日 ID {dayId} · 员工 {session?.user.id}</span>
        <span>营业日 {day?.businessDate ?? '—'}</span>
        <Tag color={onDuty ? 'green' : 'default'}>{onDuty ? '已上班' : '未上班'}</Tag>
        <Tag color={live ? 'green' : 'orange'}>{live ? '实时连接' : '轮询更新'}</Tag>
        <ShiftControls onDuty={onDuty} run={run} busy={busy} available={available} blockers={blockers} />
        <Button type='text' disabled={busy} onClick={() => api.logout().catch(() => message.warning('会话已从本机清除'))
          .finally(() => cache.removeQueries({ queryKey: root }))}>退出</Button>
      </Space>
    </header>
    <div className='overview'>
      <div><h1>吧台工作台</h1><p>{day?.businessDate ?? '未开班'} · {board.data ? board.data.accepting ? '开放线上预约' : '线上预约关闭' : '等待营业状态'}</p></div>
      <div className='counts'>
        <div><strong>{board.data ? tables.filter(t => t.status === 'FREE').length : '—'}</strong><span>空闲</span></div>
        <div><strong>{board.data ? tables.filter(t=>t.pendingPayment).length : '—'}</strong><span>待支付</span></div><div><strong>{board.data ? reservations : '—'}</strong><span>已预约</span></div>
        <div><strong>{board.data ? occupancies : '—'}</strong><span>使用中</span></div>
      </div>
    </div>
    {(!live || !fresh) && <Alert showIcon type={fresh ? 'info' : 'warning'} className='connection-note'
      message={fresh ? '实时推送暂不可用 · 使用服务端定时刷新' : '等待最新营业状态 · 暂停操作'}
      action={<Button size='small' onClick={refresh}>重新读取</Button>} />}
    {uncertain && <Alert showIcon type='warning' className='connection-note' message='上一笔操作结果未知，请核对球台和单据'
      action={<Button disabled={!fresh || busy} onClick={() => modal.confirm({ title: '确认已核对服务器记录？',
        content: '请先从对应球台、消费单或押金记录确认是否已经生效。', onOk: () => {sessionStorage.removeItem('staff-review'); setUncertain(false)} })}>已核对</Button>} />}
    <Tabs activeKey={tab} onChange={setTab} items={[
      { key: 'floor', label: '球房总览' }, { key: 'orders', label: '消费单' }, { key: 'deposits', label: '押金记录' }, {key:'packages',label:'团购套餐'},{key:'appeals',label:'押金申诉'},
    ]} />
    {tab === 'floor' ? <div className='workbench'>
      <Floor tables={tables} select={selectTable} />
      <section className='panel queue-panel'>
        <div className='panel-head'><div><h2>预约核验</h2><p>先核对手机号尾号，再选择预约单开台</p></div></div>
        <div className='filters'>
          <Input aria-label='手机尾号' inputMode='numeric' placeholder='手机尾号' maxLength={4} value={tail}
            onChange={e => { setTail(e.target.value.replace(/[^0-9]/g, '')); setPage(1) }} />
          <Select aria-label='筛选球台' allowClear placeholder='全部球台' value={tableFilter}
            onChange={value => { setTableFilter(value); setPage(1) }}
            options={tables.map(t => ({ label: tableName(t.code), value: t.id }))} />
          <Select aria-label='预约状态' allowClear placeholder='全部状态' value={status}
            onChange={value => { setStatus(value); setPage(1) }}
            options={Object.entries(bookingLabels).map(([value, label]) => ({ value, label }))} />
        </div>
        {queue.isError && <Alert showIcon type='error' message='预约查询失败，暂不可核验' action={<Button onClick={() => queue.refetch()}>重试</Button>} />}
        {!queue.isError && !results.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={!dayId ? '开班后显示预约' : queue.isPending ? '读取预约中' : '暂无匹配预约'} />}
        {results.map(bookingCard)}
        <Pagination className='pager' size='small' current={page} pageSize={pageSize}
          total={searching ? located.length : queue.data?.total} showSizeChanger={false} onChange={setPage} />
      </section>
    </div> : tab==='appeals' ? <Appeals run={run} writable={available&&onDuty&&!busy}/> : tab==='packages' ? <Packages run={run} writable={writable&&!busy}/> : <Ledgers key={tab + dayId} kind={tab === 'orders' ? 'orders' : 'deposits'} dayId={dayId}
      tables={tables} writable={writable} busy={busy} run={run} />}
    <Drawer open={!!selected} width={440} onClose={() => selectTable(undefined)}
      title={table ? tableName(table.code) : '球台详情'}>
      {!table ? <Empty description='球台资料不可用，等待服务端更新' /> : <div className='detail'>
        <Space wrap><Tag>{table.pendingPayment ? '待支付锁台' : tableLabels[table.status]}</Tag><span>{table.type}</span>
          {table.reservationPaused && <Tag color='orange'>暂停线上预约</Tag>}</Space>
        {table.status === 'RESERVED' && (reservation && !active.isError ? bookingCard(reservation)
          : <Alert type='info' message='预约明细正在核对' />)}
        {table.status.startsWith('IN_USE') && (order && !orders.isError ? <section className='session-info'>
          <span>{order.type === 'GROUP' ? '团购剩余时间' : '常规已用时间'}</span>
          <Timer at={order.type === 'GROUP' ? order.plannedEndAt : order.startedAt}
            mode={order.type === 'GROUP' ? 'remaining' : 'elapsed'} sample={clock} expire={refresh} />
          <p>开始 {dayjs(order.startedAt).format('MM-DD HH:mm:ss')}</p>
          {order.plannedEndAt && <p>预计结束 {dayjs(order.plannedEndAt).format('MM-DD HH:mm:ss')}</p>}
          {order.type === 'GROUP' && <p>表面金额 ¥{order.faceAmount ?? '—'} · {order.actualAmount === null ? '实收未确认' : '实收 ¥' + order.actualAmount}</p>}
          <Move key={order.id} tables={tables} order={order} run={run} writable={canUse} finish={()=>selectTable(undefined)}
            expired={!!order.plannedEndAt && !(serverNow(clock)<Date.parse(order.plannedEndAt))}/>
          <Button danger disabled={!canUse} onClick={() => setOperation({ table, closeId: order.id })}>
            {order.type === 'GROUP' ? '提前关台' : '关台登记实收'}</Button>
        </section> : <Alert type='warning' message='找不到匹配的消费单，请重新读取' />)}
        {table.enabled && !table.pendingPayment && table.status === 'FREE' && <Button type='primary' disabled={!canUse} onClick={() => setOperation({ table })}>现场开台</Button>}
        {table.enabled && <Button disabled={!canUse} onClick={() => modal.confirm({
          title: table.reservationPaused ? '恢复线上预约？' : '暂停线上预约？',
          content: '已有预约与线下开台按原规则处理。',
          onOk: () => run(() => api.staff.pause(table.id, !table.reservationPaused)),
        })}>{table.reservationPaused ? '恢复线上预约' : '暂停线上预约'}</Button>}
        {table.status === 'DISABLED' && <p>此球台已停用，请联系管理员。</p>}
        <Button type='link' onClick={() => { returnToFloor(); setTableFilter(table.id); setPage(1); selectTable(undefined) }}>查看此台预约</Button>
      </div>}
    </Drawer>
    {operation && <SessionDialog operation={operation} busy={busy}
      eligible={canUse && !!tables.find(t => t.id === operation.table.id && t.enabled && !t.pendingPayment && t.status === operation.table.status && t.refId === operation.table.refId)}
      run={run} done={() => setOperation(undefined)} />}
  </main>
}

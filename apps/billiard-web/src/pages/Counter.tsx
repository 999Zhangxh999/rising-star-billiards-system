import { Alert, App, Button, Modal, Empty, Input, Pagination, Select, Space, Tag } from 'antd'
import { dailyNumber, tableName, ApiError, type Booking, type Table } from '@star/api'
import dayjs from 'dayjs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { Settings } from '../appearance'
import { menu, Navigation } from '../components/Navigation'
import { Floor } from '../components/Floor'
import { Appeals } from '../components/Appeals'
import { Move, Packages } from '../components/Operations'
import { Ledgers } from '../components/Ledgers'
import { SessionDialog, type Operation } from '../components/SessionDialog'
import { ShiftControls, type Run } from '../components/ShiftControls'
import { Timer, serverNow } from '../components/Timer'
import { allPages, estimate, bookingLabels, canArrive, refundLabel, tableLabels } from '../counter'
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
  const [status, setStatus] = useState('CURRENT')
  const [calendar, setCalendar] = useState('date')
  const [period, setPeriod] = useState('')
  const [cancel, setCancel] = useState<{id:string;tableId:string}>()
  const [reason, setReason] = useState('')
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
  useEffect(() => {
    void cache.invalidateQueries({queryKey: [...root, 'business-dates']})
  }, [cache, dayId])
  const clock = board.data ? { serverTime: board.data.serverTime, receivedAt: board.dataUpdatedAt } : undefined
  const tables = board.data?.items ?? []
  const queue = useQuery({
    queryKey: [...root, 'queue', dayId, status, period, tableFilter, tail, page],
    enabled: onDuty && tab === 'queue', gcTime: 0,
    queryFn: () => api.staff.searchBookings({period, phone:tail, tableId:tableFilter, status, page, size:pageSize}),
    ...polling,
  })
  const previous = useRef<Set<string> | undefined>(undefined)
  const chime = useRef<AudioContext | undefined>(undefined)
  useEffect(() => {
    function unlock() {
      if (!window.AudioContext) return
      chime.current ??= new AudioContext()
      void chime.current.resume().catch(()=>{})
    }
    window.addEventListener('pointerdown',unlock)
    return () => { window.removeEventListener('pointerdown',unlock); void chime.current?.close(); chime.current = undefined }
  },[])
  useEffect(() => {
    if (!board.data) return
    const paid = new Set(board.data.items.filter(t=>t.status==='RESERVED'&&!t.pendingPayment).map(t=>t.refId!))
    if (previous.current && [...paid].some(id=>!previous.current!.has(id))) {
      message.info('收到新的预约，请查看预约列表')
      const sound = chime.current
      if (sound?.state==='running') {
        const tone = sound.createOscillator()
        const gain = sound.createGain()
        tone.frequency.value=740
        tone.connect(gain).connect(sound.destination)
        gain.gain.setValueAtTime(0.1,sound.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.001,sound.currentTime+0.45)
        tone.start()
        tone.stop(sound.currentTime+0.45)
      }
    }
    previous.current=paid
  },[board.data,message])
  const active = useQuery({
    queryKey: [...root, 'active-reservations', dayId, selected, tables.find(t=>t.id===selected)?.pendingPayment], enabled: !!dayId && !!selected,
    queryFn: () => allPages(p => api.staff.bookings({ businessDayId: dayId, status: tables.find(t=>t.id===selected)?.pendingPayment ? 'WAIT_PAY' : 'ACTIVE', page: p, size: 100 })),
    ...polling,
  })
  const orders = useQuery({
    queryKey: [...root, 'sessions', dayId], enabled: !!dayId && (tab === 'floor' || !!selected)
      && tables.some(t => t.status.startsWith('IN_USE')),
    queryFn: api.staff.liveOrders, ...polling,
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
      message.success({key:'saved',content:'操作成功',duration:1.4})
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
  const order = orders.data?.orders.find(o => o.id === table?.refId && o.tableId === table.id && o.status === 'IN_USE')
  const results = queue.data?.items ?? []
  const fee = order && orders.data && !orders.isError ? estimate(order,orders.data.transfers,serverNow(clock)) : null
  const occupancies = tables.filter(t => t.status.startsWith('IN_USE')).length
  const reservations = tables.filter(t => t.status === 'RESERVED' && !t.pendingPayment).length
  const blockers = [day && shift.data!.serverTime.slice(0,10) <= day.businessDate ? '次日零点后才能收班' : '', occupancies ? '使用中球台' : '', reservations ? '有效预约' : ''].filter(Boolean)
  const clearFilters = () => {setStatus('CURRENT'); setPeriod(''); setTableFilter(undefined); setTail(''); setPage(1)}
  const arrival = (b: Booking, t: Table) => setOperation({ table: t, bookingId: b.bookingId })
  const canUse = writable && !busy

  function bookingCard(b: Booking) {
    const t = tables.find(row => row.id === b.tableId)
    return <article className='queue-item' key={b.bookingId}>
      <div className='row'><h3>{tableName(b.tableCode)} · 预约单 {dailyNumber(b.dailyNo)}</h3><Tag color={b.status === 'ACTIVE' ? 'gold' : undefined}>{bookingLabels[b.status]}</Tag></div>
      <div className='row'><span>{b.name || '顾客'} · {b.maskedPhone || '尾号 '+b.phoneLast4}</span>
        {b.status === 'WAIT_PAY' && <Timer at={b.payDeadline} mode='remaining' sample={clock} expire={refresh} />}
        {b.status === 'ACTIVE' && <Timer at={b.expiresAt} mode='remaining' sample={clock} expire={refresh} />}</div>
      {b.status === 'WAIT_PAY' && <small>支付截止 {dayjs(b.payDeadline).format('MM-DD HH:mm:ss')}</small>}
      {b.status !== 'WAIT_PAY' && b.expiresAt && <small>保留至 {dayjs(b.expiresAt).format('MM-DD HH:mm:ss')}</small>}
      <small>预约 {dayjs(b.createdAt).format('YYYY-MM-DD HH:mm:ss')} · 押金 ¥{b.depositAmount}</small>
      {b.status==='TIMED_OUT' && t && (t.status!=='FREE'||!t.enabled) && <p>原台不可用，可另选空闲台现场开新单，原押金不自动退。</p>}
      <p className='refund'>{b.refundStatus?refundLabel(b.refundStatus):
        b.status==='ACTIVE'?'已收押金 · 到店开台后自动退款':b.depositRevenue?'超时已入账 ¥'+b.depositRevenue:
        b.status==='WAIT_PAY'?'等待顾客支付':'未发生退款'}</p>
      <Space wrap>
        <Button size='small' disabled={!canUse} onClick={async () => {
          try { modal.info({ title: '授权核验 · 查看已留痕', content: (await api.staff.phone(b.bookingId)).phone }) }
          catch (e) { message.error((e as Error).message) }
        }}>查看号码</Button>
        {(b.status === 'ACTIVE' || b.status === 'TIMED_OUT') && t && <Button size='small' type='primary'
          disabled={!canUse || (tab==='queue' && queue.isError) || !canArrive(b, t, dayId, serverNow(clock))}
          onClick={() => arrival(b, t)}>{b.status === 'ACTIVE' ? '核验并开台' : '通融开台'}</Button>}
        {b.status === 'FULFILLED_LATE' && b.businessDayId===dayId && b.refundStatus === null && <Button size='small' disabled={!canUse || queue.isError}
          onClick={() => modal.confirm({ title: '确认退回该笔预约押金？',
            content: '仅按服务器实际退款状态展示结果。', onOk: () => run(() => api.staff.refund(b.bookingId)) })}>退押金</Button>}
      </Space>
    </article>
  }

  return <main className='counter'>
    <Navigation tab={tab} onChange={setTab} count={reservations}/>
    <div className="workspace">
    <header className="topbar">
      <div className="section-title"><h1>{menu.find(([key])=>key===tab)?.[1]}</h1>
        <span className={'signal '+(live && fresh?'ok':'')}>{live && fresh?'实时同步':'同步中'}</span>
      </div>
      <Space wrap><span className="identity">营业员 {session?.user.id} · {onDuty?'在岗':'未上班'}</span>
        <ShiftControls onDuty={onDuty} run={run} busy={busy} available={available} blockers={blockers}/>
        <Button type="text" disabled={busy} onClick={()=>api.logout().catch(()=>message.warning('会话已从本机清除'))
          .finally(()=>cache.removeQueries({queryKey:root}))}>退出</Button>
      </Space>
    </header>
    <div className="desk">
    <div className="dayline">
      <span>营业日　<b>{day?.businessDate ?? '未开班'}</b>　·　{board.data?.accepting?'开放线上预约':'线上预约关闭'}</span>
      <span>{board.data?'预约押金 ¥'+board.data.depositAmount:''}　 {clock?dayjs(serverNow(clock)).format('HH:mm:ss'):'—'}</span>
    </div>
    {(!live || !fresh) && <Alert showIcon type={fresh ? 'info' : 'warning'} className='connection-note'
      message={fresh ? '吧台连接中断 · 页面定时刷新，重连后自动核对预约开放状态' : '等待最新营业状态 · 暂停操作'}
      action={<Button size='small' onClick={refresh}>重新读取</Button>} />}
    {uncertain && <Alert showIcon type='warning' className='connection-note' message='上一笔操作结果未知，请核对球台和单据'
      action={<Button disabled={!fresh || busy} onClick={() => modal.confirm({ title: '确认已核对服务器记录？',
        content: '请先从对应球台、消费单或押金记录确认是否已经生效。', onOk: () => {sessionStorage.removeItem('staff-review'); setUncertain(false)} })}>已核对</Button>} />}
    {tab === 'floor' ? <Floor tables={tables} select={selectTable} orders={orders.data?.orders??[]} now={serverNow(clock)}/>
      : tab==='settings'? <Settings/>
      : tab==='queue'? <section className="panel">
        <div className="panel-head"><h2>预约记录 · {queue.data?.total??0} 笔</h2><small>按预约时间从早到晚排列</small></div>
        <div className="filters">
          <Select aria-label="预约状态" value={status} onChange={v=>{setStatus(v);setPage(1)}}
            options={[{value:'CURRENT',label:'进行中预约'},{value:'ALL',label:'全部预约（含历史）'},
              ...Object.entries(bookingLabels).map(([value,label])=>({value,label}))]}/>
          <Select aria-label="日期范围" value={calendar} onChange={v=>{setCalendar(v);setPeriod('');setPage(1)}}
            options={[{value:'date',label:'按日'},{value:'month',label:'按月'}]}/>
          <Input aria-label="预约日期" type={calendar} value={period} onChange={e=>{setPeriod(e.target.value);setPage(1)}}/>
          <Input aria-label="手机号或尾号" inputMode="numeric" allowClear placeholder="手机号或尾号" maxLength={11}
            value={tail} onChange={e=>{setTail(e.target.value.replace(/[^0-9]/g,''));setPage(1)}}/>
          <Select aria-label="筛选球台" allowClear placeholder="全部场地" value={tableFilter}
            onChange={v=>{setTableFilter(v);setPage(1)}} options={tables.map(t=>({label:tableName(t.code),value:t.id}))}/>
          <Button onClick={clearFilters}>重置</Button>
        </div>
        {queue.isError && <Alert showIcon type="error" message="预约查询失败，暂不可核验" action={<Button onClick={()=>queue.refetch()}>重试</Button>}/>}
        {!queue.isError && !results.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={!onDuty?'请先打卡上班':queue.isPending?'读取预约中':'暂无匹配预约'}/>}
        <div className="bookings">{!queue.isError && results.map(bookingCard)}</div>
        <Pagination className="pager" current={page} pageSize={pageSize} total={queue.data?.total} showSizeChanger={false} onChange={setPage}/>
      </section>
      : tab==='appeals'? <Appeals run={run} writable={canUse}/>
      : tab==='packages'? <Packages tables={tables} run={run} writable={canUse}/>
      : <Ledgers key={tab+dayId} kind={tab==='orders'?'orders':'deposits'} dayId={dayId} tables={tables} writable={writable} busy={busy} run={run}/>}
    </div></div>
    <Modal centered open={!!selected} width={520} footer={null} onCancel={() => selectTable(undefined)}
      title={table ? tableName(table.code) : '球台详情'}>
      {!table ? <Empty description='球台资料不可用，等待服务端更新' /> : <div className='detail'>
        <Space wrap><Tag>{table.maintenance ? "暂停使用 · 维修中" : table.pendingPayment ? '待支付锁台' : tableLabels[table.status]}</Tag><span>{table.type} · {table.hourlyRate?'¥'+table.hourlyRate+'/小时':'时价待配置'}</span>
          {table.reservationPaused && <Tag color='orange'>暂停线上预约</Tag>}</Space>
        {table.status === 'RESERVED' && (reservation && !active.isError ? bookingCard(reservation)
          : <Alert type='info' message='预约明细正在核对' />)}
        {table.status.startsWith('IN_USE') && (order && !orders.isError ? <section className='session-info'>
          <span>{order.type === 'GROUP' ? '团购剩余时间' : '常规已用时间'}</span>
          <Timer at={order.type === 'GROUP' ? order.plannedEndAt : order.startedAt}
            mode={order.type === 'GROUP' ? 'remaining' : 'elapsed'} sample={clock} expire={refresh} />
          {order.type==='REGULAR' ? <p>预估费用　<b>{fee===null?'暂不可估算':'¥'+fee}</b> · 结账按现场实收登记</p>
            : <p>已使用 <Timer at={order.startedAt} mode="elapsed" sample={clock} expire={refresh}/></p>}
          {order.businessDayId !== dayId && <Tag color="gold">跨日消费 · 结账记入开台营业日</Tag>}
          <p>开始 {dayjs(order.startedAt).format('MM-DD HH:mm:ss')}</p>
          {order.plannedEndAt && <p>预计结束 {dayjs(order.plannedEndAt).format('MM-DD HH:mm:ss')}</p>}
          {order.type === 'GROUP' && <p>表面金额 ¥{order.faceAmount ?? '—'} · {order.actualAmount === null ? '实收未确认' : '实收 ¥' + order.actualAmount}</p>}
          <Move key={order.id} tables={tables} order={order} run={run} writable={canUse} finish={()=>selectTable(undefined)}
            expired={!!order.plannedEndAt && !(serverNow(clock)<Date.parse(order.plannedEndAt))}/>
          <Button danger disabled={!canUse} onClick={() => setOperation({ table, closeId: order.id })}>
            {order.type === 'GROUP' ? '提前关台' : '关台登记实收'}</Button>
          {order.actualAmount===null && <Button type="text" danger disabled={!canUse}
            onClick={()=>{setReason('');setCancel({id:order.id,tableId:table.id})}}>撤销误开台</Button>}
        </section> : <Alert type='warning' message='找不到匹配的消费单，请重新读取' />)}
        {table.enabled && !table.pendingPayment && table.status === 'FREE' && <Button type='primary' disabled={!canUse} onClick={() => setOperation({ table })}>现场开台</Button>}
        {table.enabled && !table.maintenance && <Button disabled={!canUse} onClick={() => modal.confirm({
          title: table.reservationPaused ? '恢复线上预约？' : '暂停线上预约？',
          content: '已有预约与线下开台按原规则处理。',
          onOk: () => run(() => api.staff.pause(table.id, !table.reservationPaused)),
        })}>{table.reservationPaused ? '恢复线上预约' : '暂停线上预约'}</Button>}
        {(table.maintenance || table.status==='FREE') && <Button danger={!table.maintenance} disabled={!canUse}
          onClick={()=>modal.confirm({title:table.maintenance?'结束维修，取消暂停使用？':'暂停使用并标记维修？',
            content:'维修期间不可预约、开台或换入。恢复时沿用原有线上预约设置。',
            onOk:()=>run(()=>api.staff.maintenance(table.id,!table.maintenance))})}>
          {table.maintenance?'取消暂停使用':'暂停使用（维修）'}</Button>}
        {!table.enabled && <p>此球台已停用，请联系管理员。</p>}
        <Button type='link' onClick={() => { clearFilters(); setTab('queue'); setStatus('ALL'); setTableFilter(table.id); selectTable(undefined) }}>查看此台预约</Button>
      </div>}
    </Modal>
    {cancel && <Modal open title="撤销误开台" okText="确认撤销" okButtonProps={{danger:true,disabled:!canUse||!reason.trim()||order?.id!==cancel.id}}
      onCancel={()=>setCancel(undefined)} onOk={async()=>{
        if (canUse && order?.id===cancel.id && reason.trim() && await run(()=>api.staff.voidSession(cancel.id,cancel.tableId,reason.trim()))) {
          setCancel(undefined); selectTable(undefined)
        }
      }}>
      <p>将释放场地，消费单保留撤销记录，不计收入与用时。关联预约、押金退款和外部团购券保持原状态。</p>
      <Input.TextArea placeholder="填写撤销原因" value={reason} maxLength={200} onChange={e=>setReason(e.target.value)}/>
    </Modal>}
    {operation && <SessionDialog operation={operation} busy={busy}
      eligible={canUse && !!tables.find(t => t.id === operation.table.id && t.enabled && !t.pendingPayment && t.status === operation.table.status && t.refId === operation.table.refId)}
      run={run} done={closed => {
        setOperation(undefined)
        if (closed) selectTable(undefined)
      }} />}
  </main>
}

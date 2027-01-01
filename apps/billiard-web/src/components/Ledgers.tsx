import { Alert, Button, Empty, Input, Modal, Pagination, Popconfirm, Select, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {dailyNumber, tableName, type Booking, type Order, type Table as BallTable } from '@star/api'
import dayjs from 'dayjs'
import { BusinessDate, useBusinessDates } from './BusinessDate'
import { api } from '../api/client'
import { bookingLabels, money, refundLabel } from '../counter'
import type { Run } from './ShiftControls'

type Edit = { number: string; title: string; original: string | null; submit: (amount: string, reason: string) => Promise<unknown> }
export function AmountDialog({ edit, busy, finish, run }: {
  edit: Edit; busy: boolean; finish: () => void; run: Run
}) {
  const [amount, setAmount] = useState(edit.original ?? '')
  const [reason, setReason] = useState('')
  const normalized = money(amount)
  return <Modal open title={edit.title} okText='确认更正' confirmLoading={busy} keyboard={!busy}
    maskClosable={!busy} onCancel={busy ? undefined : finish}
    okButtonProps={{ disabled: busy || normalized === null || !reason.trim() || busy }}
    onOk={async () => {
      if (!busy && normalized !== null && reason.trim() && await run(() => edit.submit(normalized, reason.trim()))) finish()
    }}>
    <p>消费单 {edit.number} · 原值 {edit.original === null ? '未登记' : '¥' + edit.original}</p>
    <Space direction='vertical' className='full'>
      <Input aria-label='新金额' placeholder='新金额，零元请明确填 0' inputMode='decimal' value={amount}
        status={amount && normalized === null ? 'error' : undefined} onChange={e => setAmount(e.target.value)} />
      <Input.TextArea aria-label='更正原因' placeholder='更正原因' maxLength={200} value={reason}
        onChange={e => setReason(e.target.value)} />
    </Space>
  </Modal>
}

export function Ledgers({ kind, dayId, tables, writable, busy, run }: {
  kind: 'orders' | 'deposits'; dayId: string; tables: BallTable[]; writable: boolean; busy: boolean; run: Run
}) {
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<string>()
  const [edit, setEdit] = useState<Edit>()
  const days=useBusinessDates()
  const [selected,setSelected]=useState<string>()
  const businessDayId=selected || dayId || days.data?.[0]?.id
  const historical=!!businessDayId && businessDayId!==dayId
  const canEdit=writable && !historical
  const orders = useQuery({ queryKey: ['counter', 'orders', businessDayId, page],
    queryFn: () => api.staff.orders({businessDayId, page, size: 20 }), enabled: kind === 'orders' && !!businessDayId, refetchInterval: 5000 })
  const deposits = useQuery({ queryKey: ['counter', 'deposits', businessDayId, page, status],
    queryFn: () => api.staff.bookings({ businessDayId, page, size: 20, status }),
    enabled: kind === 'deposits' && !!businessDayId, refetchInterval: 5000 })
  const query = kind === 'orders' ? orders : deposits
  if (!businessDayId && !days.isError) return <Empty description={days.isPending?'正在读取营业日':'暂无营业日记录'} />
  const display = (amount: string | null) => amount === null ? '未确认' : '¥' + amount
  return <section className='panel ledger'>
    <div className='panel-head'><div><h2>{kind === 'orders' ? '消费单' : '预约押金记录'}</h2>
      <p>{historical?'历史营业日 · 仅供查看':'当前营业日'} · 按开班日期归档</p></div>
      <Space wrap>
      <span>营业日</span>
      <BusinessDate value={businessDayId} onChange={id=>{setSelected(id);setPage(1);setEdit(undefined)}}/>
      {historical && dayId && <Button onClick={()=>{setSelected(undefined);setPage(1)}}>返回当前营业日</Button>}
      {kind === 'deposits' && <Select allowClear placeholder='按预约状态' style={{ width: 180 }}
        options={Object.entries(bookingLabels).map(([value, label]) => ({ value, label }))}
        onChange={value => { setStatus(value); setPage(1) }} />}
      </Space>
    </div>
    {days.isError && <Alert type="error" message="营业日列表读取失败" action={<Button onClick={()=>days.refetch()}>重试</Button>}/>}
    {query.isError && <Alert type='error' message='单据读取失败' action={<Button onClick={() => query.refetch()}>重试</Button>} />}
    {kind === 'orders' ? <Table<Order> rowKey='id' pagination={false} loading={orders.isPending}
      dataSource={orders.data?.items} scroll={{ x: 760 }} columns={[
        { title: '消费单号', render: (_,o) => dailyNumber(o.dailyNo) },
        { title: '球台', render: (_, o) => tableName(tables.find(t => t.id === o.tableId)?.code ?? o.tableId) },
        { title: '类型', render: (_, o) => o.type === 'GROUP' ? '团购' : '常规' },
        { title: '状态', render: (_, o) => <Tag>{o.status === 'IN_USE' ? '使用中' : o.status === 'VOIDED' ? '已撤销' : '已关台'}</Tag> },
        { title: '开始时间', render: (_, o) => dayjs(o.startedAt).format('MM-DD HH:mm') },
        { title: '表面金额', render: (_, o) => o.type === 'GROUP' ? display(o.faceAmount) : '—' },
        { title: '实际到账', render: (_, o) => display(o.actualAmount) },
        { title: '操作', render: (_, o) => o.status === 'VOIDED' ? <span>{o.voidReason} · 员工 {o.voidBy} · {dayjs(o.endedAt).format('HH:mm')}</span> : <Button disabled={!canEdit || busy || orders.isError || (o.type === 'REGULAR' && o.status !== 'CLOSED')}
          onClick={() => setEdit({ number: dailyNumber(o.dailyNo),
            title: o.type === 'GROUP' ? '更正团购表面金额' : '更正常规实收',
            original: o.type === 'GROUP' ? o.faceAmount : o.actualAmount,
            submit: (amount, reason) => api.staff.correct(o.id, o.type === 'GROUP' ? 'faceAmount' : 'actualAmount', amount, reason, (o.type==='GROUP'?o.faceAmount:o.actualAmount) ?? undefined),
          })}>更正</Button> },
      ]} /> : <Table<Booking> rowKey='bookingId' pagination={false} loading={deposits.isPending}
      dataSource={deposits.data?.items} scroll={{ x: 840 }} columns={[
        { title: '预约单号', render: (_,b) => dailyNumber(b.dailyNo) },
        { title: '球台', render: (_, b) => tableName(b.tableCode) },
        { title: '手机尾号', dataIndex: 'phoneLast4' },
        { title: '预约时间', render: (_, b) => dayjs(b.createdAt).format('MM-DD HH:mm') },
        { title: '预约状态', render: (_, b) => bookingLabels[b.status] },
        { title: '预约押金', render: (_, b) => display(b.depositAmount) },
        { title: '退款', render: (_, b) => refundLabel(b.refundStatus) },
        { title: '押金收入', render: (_, b) => display(b.depositRevenue) },
        { title: '入账说明', render: (_, b) => {
          if (b.refundStatus === 'SUCCESS') return '已全额退回'
          if (b.status === 'FULFILLED_LATE' && !b.refundStatus) return <Popconfirm
            title={'确认原路退回 ¥' + b.depositAmount + ' 押金？'} description='仅在退款成功后冲减原营业日收入。'
            onConfirm={()=>run(()=>api.staff.refund(b.bookingId))}>
            <Button size='small' disabled={!canEdit || busy || deposits.isError || b.businessDayId !== dayId}>通融退押金</Button>
          </Popconfirm>
          if (['TIMED_OUT','FULFILLED_LATE'].includes(b.status)) return '超时自动入账'
          return '不计收入'
        } },
      ]} />}
    <Pagination className='pager' current={page} pageSize={20} total={query.data?.total} onChange={setPage} showSizeChanger={false} />
    {edit && <AmountDialog edit={edit} busy={busy || !canEdit} run={run} finish={() => setEdit(undefined)} />}
  </section>
}

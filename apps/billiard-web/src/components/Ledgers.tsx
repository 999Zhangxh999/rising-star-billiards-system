import { Alert, Button, Empty, Input, Modal, Pagination, Select, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Booking, Order, Table as BallTable } from '@star/api'
import dayjs from 'dayjs'
import { api } from '../api/client'
import { bookingLabels, money, refundLabel } from '../counter'
import type { Run } from './ShiftControls'

type Edit = { id: string; title: string; original: string | null; submit: (amount: string, reason: string) => Promise<unknown> }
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
    <p>单据 {edit.id} · 原值 {edit.original === null ? '未登记' : '¥' + edit.original}</p>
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
  const orders = useQuery({ queryKey: ['counter', 'orders', dayId, page],
    queryFn: () => api.staff.orders({ page, size: 20 }), enabled: kind === 'orders' && !!dayId, refetchInterval: 5000 })
  const deposits = useQuery({ queryKey: ['counter', 'deposits', dayId, page, status],
    queryFn: () => api.staff.bookings({ businessDayId: dayId, page, size: 20, status }),
    enabled: kind === 'deposits' && !!dayId, refetchInterval: 5000 })
  const query = kind === 'orders' ? orders : deposits
  if (!dayId) return <Empty description='暂无可查询的当前营业日' />
  const display = (amount: string | null) => amount === null ? '未确认' : '¥' + amount
  return <section className='panel ledger'>
    <div className='panel-head'><div><h2>{kind === 'orders' ? '消费单' : '预约押金记录'}</h2>
      <p>当前营业日 · 金额以服务器记录为准</p></div>
      {kind === 'deposits' && <Select allowClear placeholder='按预约状态' style={{ width: 180 }}
        options={Object.entries(bookingLabels).map(([value, label]) => ({ value, label }))}
        onChange={value => { setStatus(value); setPage(1) }} />}
    </div>
    {query.isError && <Alert type='error' message='单据读取失败' action={<Button onClick={() => query.refetch()}>重试</Button>} />}
    {kind === 'orders' ? <Table<Order> rowKey='id' pagination={false} loading={orders.isPending}
      dataSource={orders.data?.items} scroll={{ x: 760 }} columns={[
        { title: '消费单', dataIndex: 'id', ellipsis: true },
        { title: '球台', render: (_, o) => tables.find(t => t.id === o.tableId)?.code ?? 'ID ' + o.tableId },
        { title: '类型', render: (_, o) => o.type === 'GROUP' ? '团购' : '常规' },
        { title: '状态', render: (_, o) => <Tag>{o.status === 'IN_USE' ? '使用中' : '已关台'}</Tag> },
        { title: '开始时间', render: (_, o) => dayjs(o.startedAt).format('MM-DD HH:mm') },
        { title: '表面金额', render: (_, o) => o.type === 'GROUP' ? display(o.faceAmount) : '—' },
        { title: '实际到账', render: (_, o) => display(o.actualAmount) },
        { title: '操作', render: (_, o) => <Button disabled={!writable || busy || orders.isError || (o.type === 'REGULAR' && o.status !== 'CLOSED')}
          onClick={() => setEdit({ id: o.id,
            title: o.type === 'GROUP' ? '更正团购表面金额' : '更正常规实收',
            original: o.type === 'GROUP' ? o.faceAmount : o.actualAmount,
            submit: (amount, reason) => api.staff.correct(o.id, o.type === 'GROUP' ? 'faceAmount' : 'actualAmount', amount, reason),
          })}>更正</Button> },
      ]} /> : <Table<Booking> rowKey='bookingId' pagination={false} loading={deposits.isPending}
      dataSource={deposits.data?.items} scroll={{ x: 840 }} columns={[
        { title: '预约单', dataIndex: 'bookingId', ellipsis: true },
        { title: '球台', dataIndex: 'tableCode' },
        { title: '手机尾号', dataIndex: 'phoneLast4' },
        { title: '预约状态', render: (_, b) => bookingLabels[b.status] },
        { title: '预约押金', render: (_, b) => display(b.depositAmount) },
        { title: '退款', render: (_, b) => refundLabel(b.refundStatus) },
        { title: '人工押金收入', render: (_, b) => display(b.depositRevenue) },
        { title: '操作', render: (_, b) => <Button disabled={!writable || busy || deposits.isError || b.depositRevenue === null || b.refundStatus === 'SUCCESS' || !['TIMED_OUT', 'FULFILLED_LATE'].includes(b.status)}
          onClick={() => setEdit({ id: b.bookingId, title: '更正押金收入（不触发退款）', original: b.depositRevenue,
            submit: (amount, reason) => api.staff.revenue(b.bookingId, amount, reason),
          })}>{b.depositRevenue === null ? '未登记' : '更正收入'}</Button> },
      ]} />}
    <Pagination className='pager' current={page} pageSize={20} total={query.data?.total} onChange={setPage} showSizeChanger={false} />
    {edit && <AmountDialog edit={edit} busy={busy || !writable} run={run} finish={() => setEdit(undefined)} />}
  </section>
}

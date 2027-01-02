import { App, Alert, Checkbox, Input, Modal, Radio, Select, Space } from 'antd'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { channelLabels, tableName, type Table } from '@star/api'
import { money, refundLabel } from '../counter'
import { api } from '../api/client'
import type { Run } from './ShiftControls'

export interface Operation { table: Table; bookingId?: string; closeId?: string }
export function SessionDialog({ operation, run, done, busy, eligible }: {
  operation: Operation; run: Run; done: (closed: boolean) => void; busy: boolean; eligible: boolean
}) {
  const { message } = App.useApp()
  const { table, bookingId, closeId } = operation
  const [group, setGroup] = useState(false)
  const [packageId, setPackage] = useState('')
  const [amount, setAmount] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const offers = useQuery({ queryKey: ['counter','offers'], queryFn: api.staff.packages, enabled: group })
  const validOffers = offers.data?.filter(o => o.enabled && (!o.applicableType || o.applicableType === table.type)) ?? []
  const validVoucher = confirmed && !offers.isError && validOffers.some(o => o.id === packageId)
  const regularClose = closeId && table.status === 'IN_USE_REGULAR'

  async function submit() {
    const normalized = money(amount)
    if (!eligible || busy || (group && !validVoucher) || ((regularClose || group) && normalized === null)) return
    const tableId = table.id
    const offer = { tableId, packageId, faceAmount: normalized ?? "" } as const
    const success = await run(() => {
      if (closeId) return api.staff.close(closeId, regularClose ? normalized! : undefined)
      if (bookingId) return api.staff.arrive(bookingId, group ? { ...offer, type: 'GROUP' } : { tableId, type: 'REGULAR' }).then(result => { message.info(result.status==='FULFILLED_LATE' ? '通融开台成功，可在押金记录中另行确认全额退款' : refundLabel(result.refundStatus)) })
      return group ? api.staff.group(offer) : api.staff.regular(tableId)
    })
    if (success) done(Boolean(closeId))
  }

  return <Modal open title={tableName(table.code) + ' · ' + (closeId ? '关台' : bookingId ? '预约到店开台' : '现场开台')}
    onCancel={busy ? undefined : () => done(false)} maskClosable={!busy} keyboard={!busy} onOk={submit} confirmLoading={busy} okText={closeId ? '确认关台' : '确认开台'}
    okButtonProps={{ disabled: !eligible || busy || Boolean(regularClose && money(amount) === null) || (group && (!validVoucher || money(amount) === null)) }}>
    <Space direction='vertical' size='middle' style={{ width: '100%' }}>
      {!eligible && !busy && <Alert type='warning' message='当前球台状态有变化，重新核对后再操作' />}
      {!closeId && <Radio.Group value={group} onChange={e => {setGroup(e.target.value); setConfirmed(false); setPackage(''); setAmount('')}}
        options={[{ label: '常规计时', value: false }, { label: '团购倒计时', value: true }]} />}
      {group && <>
        {offers.isError && <Alert type='error' message='套餐加载失败，请稍后重试' />}
        <Select style={{ width: '100%' }} placeholder='选择已独立核销的套餐'
          notFoundContent={'暂无适用套餐 · ' + table.type} value={packageId || undefined}
          options={validOffers.map(p => ({ label: (channelLabels[p.channel] ?? p.channel) + " · " + p.name + " · " + p.minutes + " 分钟 · ¥" + p.faceAmount, value: p.id }))}
          onChange={id => { setConfirmed(false); setPackage(id); setAmount(validOffers.find(p => p.id === id)?.faceAmount ?? '') }} />
        <Checkbox checked={confirmed} onChange={e => setConfirmed(e.target.checked)}>确认团购券已在外部平台核销</Checkbox>
      </>}
      {(group || regularClose) && <Input addonBefore={group ? '表面金额 ¥' : '现场实收 ¥'}
        inputMode='decimal' status={amount && money(amount) === null ? 'error' : undefined} value={amount} onChange={e => setAmount(e.target.value)} placeholder='请输入金额，免费请填 0' />}
      {closeId && !regularClose && <p>确认结束团购倒计时并释放球台？实收由老板录入。</p>}
    </Space>
  </Modal>
}

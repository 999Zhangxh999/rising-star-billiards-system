import { MAHJONG_ROOM, tableName } from '@star/api'
import { Checkbox, Input, Modal, Radio, Select, Space } from 'antd'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Table } from '@star/api'
import { api } from '../api/client'
import type { Run } from './ShiftControls'

export interface Operation { table: Table; bookingId?: string; closeId?: string }
export function SessionDialog({ operation, run, done, busy }: {
  operation: Operation; run: Run; done: () => void; busy: boolean
}) {
  const { table, bookingId, closeId } = operation
  const [group, setGroup] = useState(false)
  const [packageId, setPackage] = useState('')
  const [amount, setAmount] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const offers = useQuery({ queryKey: ['offers'], queryFn: api.staff.packages, enabled: group })
  const regularClose = closeId && table.status === 'IN_USE_REGULAR'

  async function submit() {
    const tableId = table.id
    const offer = { tableId, packageId, faceAmount: amount, oldSystemOpened: true } as const
    const success = await run(() => {
      if (closeId) return api.staff.close(closeId, regularClose ? amount : undefined)
      if (bookingId) return api.staff.arrive(bookingId, group ? { ...offer, type: 'GROUP' } : { tableId, type: 'REGULAR' })
      return group ? api.staff.group(offer) : api.staff.regular(tableId)
    })
    if (success) done()
  }

  return <Modal open title={tableName(table.code) + ' · ' + (closeId ? '关台' : bookingId ? '预约到店开台' : '现场开台')}
    onCancel={done} onOk={submit} confirmLoading={busy} okText={closeId ? '确认关台' : '确认开台'}
    okButtonProps={{ disabled: Boolean(regularClose && !amount) || (group && (!confirmed || !packageId || !amount)) }}>
    <Space direction='vertical' size='middle' style={{ width: '100%' }}>
      {!closeId && <Radio.Group value={group} onChange={e => setGroup(e.target.value)}
        options={[{ label: '常规计时', value: false }, { label: '团购倒计时', value: true }]} />}
      {group && <>
        <Select style={{ width: '100%' }} placeholder='选择已独立核销的套餐'
          options={offers.data?.map(p => ({ label: p.name, value: p.id }))}
          onChange={id => { setPackage(id); setAmount(offers.data?.find(p => p.id === id)?.faceAmount ?? '') }} />
        <Checkbox checked={confirmed} onChange={e => setConfirmed(e.target.checked)}>{table.code === MAHJONG_ROOM ? '麻将室团购券已在平台核销' : '团购已在原系统开台'}</Checkbox>
      </>}
      {(group || regularClose) && <Input addonBefore={group ? '表面金额 ¥' : '现场实收 ¥'}
        inputMode='decimal' value={amount} onChange={e => setAmount(e.target.value)} placeholder='请输入金额，免费请填 0' />}
      {closeId && !regularClose && <p>确认结束团购倒计时并释放球台？实收由老板录入。</p>}
    </Space>
  </Modal>
}

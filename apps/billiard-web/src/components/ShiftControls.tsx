import { Button, Checkbox, Modal, Space } from 'antd'
import { useState } from 'react'
import { api } from '../api/client'

export type Run = (operation: () => Promise<unknown>) => Promise<boolean>

export function ShiftControls({ onDuty, run, busy }: { onDuty: boolean; run: Run; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [checks, setChecks] = useState<string[]>([])
  if (!onDuty) return <Button type='primary' loading={busy} onClick={() => run(api.staff.clockIn)}>上班打卡并开班</Button>
  return <>
    <Button onClick={() => { setChecks([]); setOpen(true) }}>结束营业并下班</Button>
    <Modal title='收班确认' open={open} onCancel={() => setOpen(false)} confirmLoading={busy}
      okText='确认下班' okButtonProps={{ disabled: checks.length !== 3 }}
      onOk={async () => {
        if (await run(() => api.staff.clockOut({
          allTablesCleared: checks.includes('clear'), noTablesInUse: checks.includes('free'), lightsOff: checks.includes('lights'),
        }))) setOpen(false)
      }}>
      <Checkbox.Group value={checks} onChange={setChecks}>
        <Space direction='vertical'>
          <Checkbox value='clear'>全场已清台</Checkbox>
          <Checkbox value='free'>无使用中的球台</Checkbox>
          <Checkbox value='lights'>台灯已全部关闭</Checkbox>
        </Space>
      </Checkbox.Group>
    </Modal>
  </>
}

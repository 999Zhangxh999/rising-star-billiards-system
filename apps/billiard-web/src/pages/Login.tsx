import { environmentLabel } from '../environment'
import { App, Button, Form, Input } from 'antd'
import { useState } from 'react'
import { api } from '../api/client'

export function Login() {
  const [busy, setBusy] = useState(false)
  const { message } = App.useApp()
  async function submit(input: { username: string; password: string }) {
    setBusy(true)
    try {
      const session = await api.login(input.username, input.password)
      if (session.user.role !== 'STAFF') message.error('请使用营业员账号')
    } catch (e) { message.error((e as Error).message) }
    finally { setBusy(false) }
  }
  return <main className='login'>
    <section>
      <div className='brand'><span>8</span> 明日之星台球俱乐部</div>
      <h1>吧台工作台</h1>
      <Form layout='vertical' onFinish={submit} initialValues={{ username: 'staff01' }}>
        <Form.Item name='username' label='营业员账号' rules={[{ required: true }]}>
          <Input size='large' autoComplete='username' />
        </Form.Item>
        <Form.Item name='password' label='密码' rules={[{ required: true }]}>
          <Input.Password size='large' autoComplete='current-password' />
        </Form.Item>
        <Button block size='large' type='primary' htmlType='submit' loading={busy}>进入工作台</Button>
      </Form>
      <small>{environmentLabel}</small>
    </section>
  </main>
}

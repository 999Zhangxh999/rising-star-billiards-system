import { useState } from 'react'
import { Button, Input, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { api, report } from '../../services/request'

export default function Login() {
  const [code, setCode] = useState('1234')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  async function enter(admin: boolean) {
    setBusy(true)
    try {
      if (admin) await api.login('admin01', password)
      else await api.mockLogin(code)
      setPassword('')
      await Taro.navigateTo({ url: admin ? '/pkg-admin/pages/home/index' : '/pkg-customer/pages/tables/index' })
    } catch (error) { report(error) }
    finally { setBusy(false) }
  }

  return <View className='screen'>
    <View className='title'>明日之星台球俱乐部</View>
    <View className='alert'>内部联调 · 使用模拟手机号和模拟押金</View>
    <View className='surface'>
      <View>顾客预约</View>
      <Input type='number' maxlength={4} value={code} placeholder='四位模拟账号' onInput={e => setCode(e.detail.value)} />
      <Button disabled={busy || code.length !== 4} onClick={() => enter(false)}>查看球台</Button>
    </View>
    <View className='surface'>
      <View>老板工作台 · admin01</View>
      <Input password value={password} placeholder='请输入开发环境密码' onInput={e => setPassword(e.detail.value)} />
      <Button className='secondary' disabled={busy || !password} onClick={() => enter(true)}>查看经营数据</Button>
    </View>
  </View>
}

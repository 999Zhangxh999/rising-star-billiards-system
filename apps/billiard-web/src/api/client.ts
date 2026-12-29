import axios from 'axios'
import { createApi, type Envelope } from '@star/api'
import { useAuth } from '../stores/auth'

export const api = createApi({
  load: () => useAuth.getState().session,
  save: session => useAuth.setState({ session: session?.user.role === 'STAFF' ? session : null }),
  async send({ path, method, headers, body }) {
    const res = await axios.request<Envelope>({
      url: path, headers, method, data: body, timeout: 10000, validateStatus: () => true,
    })
    if (!res.data?.code) throw new Error('吧台服务暂时无法连接')
    return res.data
  },
})

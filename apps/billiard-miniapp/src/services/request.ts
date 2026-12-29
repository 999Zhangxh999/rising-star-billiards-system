import Taro from '@tarojs/taro'
import { createApi, type Envelope, type Session } from '@star/api'

declare const API_ORIGIN: string
const key = 'star-session'
export const api = createApi({
  load: () => (Taro.getStorageSync(key) || null) as Session | null,
  save: session => session ? Taro.setStorageSync(key, session) : Taro.removeStorageSync(key),
  async send({ path, body, method, headers }) {
    const result = await Taro.request<Envelope>({
      url: API_ORIGIN + path, data: body, header: headers, method, timeout: 10000,
    })
    return result.data
  },
})

export function report(error: unknown) {
  Taro.showToast({ title: error instanceof Error ? error.message : '连接失败，请检查服务', icon: 'none' })
}

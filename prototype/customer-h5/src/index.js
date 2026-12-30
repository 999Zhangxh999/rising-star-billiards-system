import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT ?? 8787)
const host = process.env.HOST ?? '127.0.0.1'
const dbPath = process.env.DB_PATH ?? path.join(here, '..', 'var', 'data.sqlite')

const app = createApp({ dbPath, seed: true })
const info = await app.listen(port, host)

// 与仓库 ExpiryJob 一致：定时扫描过期预约（关键写入前也会先扫描一次）
const timer = setInterval(() => {
  try {
    app.core.expireDue(app.clock.now())
  } catch (err) {
    console.error('[EXPIRY_SWEEP]', err)
  }
}, 2000)
timer.unref?.()

console.log(`明日之星台球俱乐部 · 顾客端后端已启动：${info.url}  （健康检查 ${info.url}/api/v1/health）`)
console.log(`数据库：${dbPath}`)
console.log('演示账号：wx-login code = 1234(小林) / 5678(阿远) / 9012(老陈) / 5566(大刘)')

const shutdown = async () => {
  clearInterval(timer)
  await app.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

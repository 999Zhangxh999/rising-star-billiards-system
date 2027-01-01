import { useEffect, useRef, useState } from 'react'
import { clockLabel } from '../counter'

export type ClockSample = { serverTime: string; receivedAt: number }
export function serverNow(sample: ClockSample | undefined) {
  return sample ? Date.parse(sample.serverTime) + (Date.now() - sample.receivedAt) : NaN
}

export function Timer({ at, mode, sample, expire }: {
  at: string | null; mode: 'elapsed' | 'remaining'; sample?: ClockSample; expire: () => void
}) {
  const [, tick] = useState(0)
  const notified = useRef<string | null>(null)
  useEffect(() => {
    const id = window.setInterval(() => tick(t => t + 1), 1000)
    return () => window.clearInterval(id)
  }, [])
  const delta = at ? (Date.parse(at) - serverNow(sample)) / 1000 : NaN
  const due = mode === 'remaining' && delta <= 0
  useEffect(() => {
    if (at && due && notified.current !== at) {
      notified.current = at
      expire()
    }
  }, [at, due, expire])
  if (!Number.isFinite(delta)) return <span>等待服务端时间</span>
  return <span className='timer'>{due ? '到期 · 核对中' : clockLabel(mode === 'remaining' ? Math.ceil(delta) : -delta)}</span>
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { endOfLocalDay, iso, localDate, hhmm, monthDayLabel, mmdd, parseTime, remainingSeconds, durationLabel, startOfLocalDate } from '../src/time.js'

test('东八区格式化与当地日期', () => {
  const t = parseTime('2026-12-28T23:50:00')
  assert.equal(iso(t), '2026-12-28T23:50:00+08:00')
  assert.equal(localDate(t), '2026-12-28')
  assert.equal(hhmm(t), '23:50')
  assert.equal(monthDayLabel('2026-12-28'), '12月28日')
  assert.equal(mmdd('2026-12-28'), '1228')
  // 带时区的 ISO 等价
  assert.equal(parseTime('2026-12-28T23:50:00+08:00'), t)
  assert.equal(parseTime('2026-12-28T15:50:00Z'), t)
})

test('当日 24:00 边界：23:50 的保留截止被压到次日 00:00', () => {
  const paid = parseTime('2026-12-28T23:50:00')
  const midnight = endOfLocalDay(paid)
  assert.equal(iso(midnight), '2026-12-29T00:00:00+08:00')
  assert.equal(paid + 30 * 60 * 1000 > midnight, true)
  assert.equal(Math.min(paid + 30 * 60 * 1000, midnight), midnight)
  // 23:10 支付则正常 30 分钟
  const early = parseTime('2026-12-28T23:10:00')
  assert.equal(iso(Math.min(early + 30 * 60 * 1000, endOfLocalDay(early))), '2026-12-28T23:40:00+08:00')
  // 当天 00:00 属于当天
  assert.equal(startOfLocalDate('2026-12-28'), parseTime('2026-12-28T00:00:00'))
})

test('倒计时按服务端时间向上取整，不出现负数', () => {
  const now = parseTime('2026-12-28T19:12:00')
  const deadline = parseTime('2026-12-28T19:42:00')
  assert.equal(remainingSeconds(deadline, now), 1800)
  assert.equal(remainingSeconds(deadline, now + 500), 1800) // 29:59.5 → 30:00
  assert.equal(remainingSeconds(deadline, deadline), 0)
  assert.equal(remainingSeconds(deadline, deadline + 60000), 0)
  assert.equal(durationLabel(1476), '24:36')
  assert.equal(durationLabel(0), '00:00')
  assert.equal(durationLabel(3661), '1:01:01')
})

test('非法时间输入被拒绝', () => {
  assert.throws(() => parseTime('not-a-time'))
  assert.throws(() => parseTime(''))
})

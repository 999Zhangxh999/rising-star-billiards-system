/**
 * 时间工具：全部用 epoch 毫秒计算，固定按东八区（+08:00）输出，不依赖宿主机时区。
 * 营业日边界为当地 00:00，即 “当日 24:00” = 次日 00:00(+08:00)。
 */
export const TZ_OFFSET_MS = 8 * 60 * 60 * 1000
export const MINUTE_MS = 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000

const pad = (n, len = 2) => String(n).padStart(len, '0')

function shifted(ms) {
  return new Date(ms + TZ_OFFSET_MS)
}

/** 'YYYY-MM-DD'（东八区当地日期） */
export function localDate(ms) {
  const d = shifted(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

/** 'HH:mm' */
export function hhmm(ms) {
  const d = shifted(ms)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

/** 'HH:mm:ss' */
export function hhmmss(ms) {
  const d = shifted(ms)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/** ISO8601 带东八区偏移，如 2026-12-28T23:50:00+08:00 */
export function iso(ms) {
  const d = shifted(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+08:00`
}

/** '2026-12-28' → '12月28日' */
export function monthDayLabel(dateStr) {
  const [, m, d] = String(dateStr).split('-').map(Number)
  return `${m}月${d}日`
}

/** '2026-12-28' → '1228'（票根编号前缀） */
export function mmdd(dateStr) {
  const [, m, d] = String(dateStr).split('-')
  return `${m}${d}`
}

/** 当地日期 'YYYY-MM-DD' 的 00:00(+08:00) 对应的 epoch 毫秒 */
export function startOfLocalDate(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  return Date.UTC(y, m - 1, d) - TZ_OFFSET_MS
}

/** 某时刻所在营业日的 “当日 24:00”，即次日 00:00(+08:00) */
export function endOfLocalDay(ms) {
  const [y, m, d] = localDate(ms).split('-').map(Number)
  return Date.UTC(y, m - 1, d + 1) - TZ_OFFSET_MS
}

/**
 * 解析时间输入：
 *  - 数字：直接当作 epoch 毫秒
 *  - 'YYYY-MM-DDTHH:mm[:ss]'（不带时区）：按 +08:00 解释
 *  - 带 Z 或 ±hh:mm 的 ISO 字符串：按原时区解析
 */
export function parseTime(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error('时间数值无效')
    return Math.trunc(input)
  }
  if (typeof input !== 'string' || input.trim() === '') throw new Error('时间格式无效')
  const s = input.trim()
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const ms = Date.parse(s)
    if (Number.isNaN(ms)) throw new Error('时间格式无效')
    return ms
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s)
  if (!m) throw new Error('时间格式无效，请使用 2026-12-28T23:50:00 或带时区的 ISO 时间')
  const [, y, mo, d, hh = '00', mi = '00', ss = '00'] = m
  const ms = Date.UTC(+y, +mo - 1, +d, +hh, +mi, +ss) - TZ_OFFSET_MS
  if (Number.isNaN(ms)) throw new Error('时间格式无效')
  return ms
}

/** 剩余秒数（向上取整，最小 0） */
export function remainingSeconds(deadline, now) {
  if (deadline == null) return null
  return Math.max(0, Math.ceil((deadline - now) / 1000))
}

/** 剩余时长的 mm:ss 文本，如 24:36；超过 1 小时按 h:mm:ss */
export function durationLabel(totalSeconds) {
  if (totalSeconds == null) return null
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`
}

import { randomUUID } from 'node:crypto'
import { tx } from './db.js'
import { conflict, invalid, notFound, yuan } from './errors.js'
import { POLICY } from './policy.js'
import { iso, mmdd } from './time.js'
import { appealView, availableAppealReasons } from './views.js'

/**
 * 押金申诉（原型：押金遇到问题？ → 对超时扣款有异议 / 退款未到账 → 申诉已提交）
 *
 * 规则：
 *  - 同一笔预约同一时间只能有一条处理中的申诉（DB 部分唯一索引兜底）
 *  - OVERDUE_DISPUTE：仅 TIMED_OUT 且距超时 ≤ 7 天
 *  - REFUND_NOT_RECEIVED：已有退款单（REFUNDING 或 SUCCESS 但未到账）且距退款 ≤ 7 天
 *  - 门店受理（ACCEPTED）：退款未完成的补退押金并置为 SUCCESS，已扣留的押金收入改为 0
 *  - 驳回（REJECTED）：仅记录结果
 */
export function createAppealService({ db, clock, core }) {
  const now = () => clock.now()
  const rowOf = (id) => db.prepare('SELECT * FROM booking_appeal WHERE id = ?').get(id) ?? null
  const ticketNoOf = (b) => `${mmdd(b.business_date)}-${b.table_code}`

  function create(actor, bookingId, input) {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const b = core.bookingRow(bookingId)
      if (!b || b.customer_id !== actor) notFound('BOOKING_NOT_FOUND', '预约不存在')

      const reason = typeof input?.reason === 'string' ? input.reason.trim() : ''
      if (!POLICY.APPEAL_REASONS[reason]) invalid('APPEAL_REASON_INVALID', '请选择申诉原因')
      if (input?.description != null && typeof input.description !== 'string') invalid('APPEAL_DESCRIPTION_INVALID', '问题描述格式有误')
      let description = input?.description == null ? null : input.description.trim()
      if (description === '') description = null
      if (description && description.length > 200) invalid('APPEAL_DESCRIPTION_TOO_LONG', '问题描述最多 200 字')

      if (db.prepare("SELECT id FROM booking_appeal WHERE booking_id = ? AND status = 'PENDING'").get(b.id)) {
        conflict('APPEAL_EXISTS', '该预约已有处理中的申诉')
      }
      if (!availableAppealReasons(b, t, false).includes(reason)) {
        const windowDays = POLICY.APPEAL_WINDOW_DAYS
        if (reason === 'OVERDUE_DISPUTE') {
          if (b.status !== 'TIMED_OUT') conflict('APPEAL_NOT_ALLOWED', '仅超时扣款的预约可提交该申诉')
          conflict('APPEAL_WINDOW_CLOSED', `已超过 ${windowDays} 天申诉期`)
        }
        if (reason === 'REFUND_NOT_RECEIVED') {
          if (!b.refund_id) conflict('APPEAL_NOT_ALLOWED', '该预约暂无可核对的退款记录')
          conflict('APPEAL_WINDOW_CLOSED', `已超过 ${windowDays} 天申诉期`)
        }
        conflict('APPEAL_NOT_ALLOWED', '该预约当前不支持此申诉原因')
      }

      const id = randomUUID()
      db.prepare("INSERT INTO booking_appeal(id, booking_id, customer_id, reason, description, status, created_at) VALUES (?,?,?,?,?,'PENDING',?)")
        .run(id, b.id, actor, reason, description, t)
      core.audit(actor, 'APPEAL_CREATED', id, null, reason, description)
      return appealView(rowOf(id), ticketNoOf(b))
    })
  }

  function list(actor) {
    const t = now()
    const rows = db.prepare(`SELECT a.*, t.code AS table_code, d.business_date AS business_date
        FROM booking_appeal a JOIN booking b ON b.id = a.booking_id
        JOIN billiard_table t ON t.id = b.table_id JOIN business_day d ON d.id = b.business_day_id
        WHERE a.customer_id = ? ORDER BY a.created_at DESC, a.id DESC`).all(actor)
    return {
      items: rows.map((r) => appealView(r, `${mmdd(r.business_date)}-${r.table_code}`)),
      total: rows.length,
      serverTime: iso(t)
    }
  }

  /** 门店处理申诉（dev 模拟）：ACCEPTED 会推动退款 */
  function resolve(appealId, input, actor = 'staff01') {
    return tx(db, () => {
      const t = now()
      core.expireDue(t)
      const a = rowOf(appealId)
      if (!a) notFound('APPEAL_NOT_FOUND', '申诉不存在')
      if (a.status !== 'PENDING') conflict('APPEAL_ALREADY_RESOLVED', '该申诉已处理')
      const result = String(input?.result ?? '').trim().toUpperCase()
      if (result !== 'ACCEPTED' && result !== 'REJECTED') invalid('APPEAL_RESULT_INVALID', '处理结果只能为 ACCEPTED 或 REJECTED')
      if (input?.note != null && typeof input.note !== 'string') invalid('APPEAL_NOTE_INVALID', '处理备注格式有误')
      let note = input?.note == null ? null : input.note.trim()
      if (note === '') note = null
      if (note && note.length > 200) invalid('APPEAL_NOTE_TOO_LONG', '处理备注最多 200 字')

      if (result === 'ACCEPTED') {
        const b = core.bookingRow(a.booking_id)
        const existing = core.refundOf(b.id)
        if (!existing) {
          // 超时扣留的押金：补一笔全额退款（模拟网关直接成功）
          const pay = db.prepare('SELECT * FROM payment_order WHERE booking_id = ?').get(b.id)
          db.prepare('INSERT INTO refund_order(id, booking_id, payment_no, amount_cents, status, reason, created_at) VALUES (?,?,?,?,?,?,?)')
            .run(randomUUID(), b.id, pay.payment_no, pay.amount_cents, 'SUCCESS', 'APPEAL', t)
          db.prepare('UPDATE booking SET deposit_revenue_cents = 0 WHERE id = ?').run(b.id)
          core.audit(actor, 'REFUND', b.id, null, yuan(pay.amount_cents), 'APPEAL')
        } else if (existing.status === 'REFUNDING') {
          db.prepare("UPDATE refund_order SET status = 'SUCCESS' WHERE booking_id = ? AND status = 'REFUNDING'").run(b.id)
          core.audit(actor, 'REFUND_CONFIRMED', b.id, 'REFUNDING', 'SUCCESS', 'APPEAL')
        }
      }
      const changed = db.prepare('UPDATE booking_appeal SET status = ?, resolved_at = ?, resolved_by = ?, resolution_note = ? WHERE id = ? AND status = ?')
        .run(result, t, actor, note, a.id, 'PENDING').changes
      if (changed !== 1) conflict('APPEAL_ALREADY_RESOLVED', '该申诉已处理')
      core.audit(actor, 'APPEAL_RESOLVED', a.id, 'PENDING', result, note)
      const b = core.bookingRow(a.booking_id)
      return appealView(rowOf(a.id), ticketNoOf(b))
    })
  }

  return { create, list, resolve }
}

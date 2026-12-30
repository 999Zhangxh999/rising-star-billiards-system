import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 表结构说明（SQLite 版；对应的 MySQL/Flyway 迁移见 ../../rising-star-billiards-system/backend/src/main/resources/db/migration/V5__customer_portal.sql）
 *
 * 与团队仓库一致的关键约束：
 *  - 一张球台同一时间只有一笔 ACTIVE 预约、一位顾客同一时间只有一笔 ACTIVE 预约 → 部分唯一索引
 *  - 一张球台同一时间只有一种占用（预约占用 / 常规使用 / 团购使用）→ table_occupancy 主键 table_id
 *  - 一笔预约只有一笔支付、一笔全额退款 → UNIQUE(booking_id)
 *  - 一笔预约同一时间只有一条处理中的押金申诉 → 部分唯一索引
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS store_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  deposit_cents INTEGER NOT NULL CHECK (deposit_cents > 0),
  refund_mode TEXT NOT NULL DEFAULT 'SUCCESS' CHECK (refund_mode IN ('SUCCESS', 'REFUNDING'))
);

CREATE TABLE IF NOT EXISTS customer (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL,
  phone TEXT,
  phone_authorized INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS staff_account (
  username TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('STAFF', 'ADMIN'))
);

CREATE TABLE IF NOT EXISTS business_day (
  id TEXT PRIMARY KEY,
  business_date TEXT NOT NULL,
  opened_by TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_day_open ON business_day((closed_at IS NULL)) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_day_date ON business_day(business_date);

CREATE TABLE IF NOT EXISTS attendance_record (
  business_day_id TEXT NOT NULL REFERENCES business_day(id),
  staff_id TEXT NOT NULL,
  clock_in_at INTEGER NOT NULL,
  clock_out_at INTEGER,
  PRIMARY KEY (business_day_id, staff_id)
);

CREATE TABLE IF NOT EXISTS billiard_table (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type_code TEXT NOT NULL,
  map_x REAL NOT NULL,
  map_y REAL NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  reservation_paused INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS table_occupancy (
  table_id TEXT PRIMARY KEY REFERENCES billiard_table(id),
  kind TEXT NOT NULL CHECK (kind IN ('BOOKING', 'SESSION_REGULAR', 'SESSION_GROUP')),
  ref_id TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS booking (
  id TEXT PRIMARY KEY,
  business_day_id TEXT NOT NULL REFERENCES business_day(id),
  table_id TEXT NOT NULL REFERENCES billiard_table(id),
  customer_id TEXT NOT NULL REFERENCES customer(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('WAIT_PAY','PAY_CLOSED','PAY_CONFLICT','ACTIVE','FULFILLED','FULFILLED_LATE','CANCELLED','TIMED_OUT')),
  created_at INTEGER NOT NULL,
  pay_deadline INTEGER NOT NULL,
  expires_at INTEGER,
  timed_out_at INTEGER,
  cancelled_at INTEGER,
  fulfilled_at INTEGER,
  deposit_cents INTEGER NOT NULL CHECK (deposit_cents > 0),
  deposit_revenue_cents INTEGER,
  conflict_reason TEXT,
  CHECK (status <> 'ACTIVE' OR expires_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_booking_active_table ON booking(table_id) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS ux_booking_active_customer ON booking(customer_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS ix_booking_customer ON booking(customer_id, created_at);
CREATE INDEX IF NOT EXISTS ix_booking_due ON booking(status, expires_at);
CREATE INDEX IF NOT EXISTS ix_booking_pay_due ON booking(status, pay_deadline);

CREATE TABLE IF NOT EXISTS payment_order (
  payment_no TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE REFERENCES booking(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SUCCESS', 'CLOSED')),
  paid_at INTEGER
);

CREATE TABLE IF NOT EXISTS refund_order (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE REFERENCES booking(id),
  payment_no TEXT NOT NULL REFERENCES payment_order(payment_no),
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'REFUNDING')),
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS booking_appeal (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES booking(id),
  customer_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('OVERDUE_DISPUTE', 'REFUND_NOT_RECEIVED')),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT,
  resolution_note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_appeal_open ON booking_appeal(booking_id) WHERE status = 'PENDING';

CREATE TABLE IF NOT EXISTS consumption_order (
  id TEXT PRIMARY KEY,
  business_day_id TEXT NOT NULL REFERENCES business_day(id),
  table_id TEXT NOT NULL REFERENCES billiard_table(id),
  type TEXT NOT NULL CHECK (type IN ('REGULAR', 'GROUP')),
  started_at INTEGER NOT NULL,
  planned_end_at INTEGER,
  ended_at INTEGER,
  opened_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session_token (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('CUSTOMER', 'STAFF', 'ADMIN')),
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS command_receipt (
  actor TEXT NOT NULL,
  request_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  response_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (actor, request_id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  before_value TEXT,
  after_value TEXT,
  reason TEXT,
  at INTEGER NOT NULL
);
`

export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  const db = new DatabaseSync(file)
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec(SCHEMA)
  return db
}

/** 同步事务：node:sqlite 为同步驱动，回调内不能 await */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (err) {
    try { db.exec('ROLLBACK') } catch { /* ignore */ }
    throw err
  }
}

const TABLES_IN_DELETE_ORDER = [
  'audit_log', 'command_receipt', 'session_token', 'consumption_order', 'booking_appeal',
  'refund_order', 'payment_order', 'booking', 'table_occupancy', 'attendance_record',
  'business_day', 'billiard_table', 'staff_account', 'customer', 'store_config', 'meta'
]

export function wipe(db) {
  for (const t of TABLES_IN_DELETE_ORDER) db.exec(`DELETE FROM ${t}`)
}

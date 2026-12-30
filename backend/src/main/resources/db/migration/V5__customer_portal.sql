-- 顾客端（84 屏原型）后端扩展：冲突原因、取消/核销时间、押金申诉、门店退款模式、手机号授权标记。
-- 与 docs/decisions.md 既有约定兼容：只新增列/表，不改变已有约束与既有接口语义。

ALTER TABLE customer ADD COLUMN phone_authorized BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE store_config ADD COLUMN refund_mode VARCHAR(16) NOT NULL DEFAULT 'SUCCESS';
ALTER TABLE store_config ADD CONSTRAINT ck_refund_mode CHECK (refund_mode IN ('SUCCESS','REFUNDING'));

ALTER TABLE booking ADD COLUMN cancelled_at DATETIME(3);
ALTER TABLE booking ADD COLUMN fulfilled_at DATETIME(3);
ALTER TABLE booking ADD COLUMN conflict_reason VARCHAR(32);

CREATE TABLE booking_appeal (
  id VARCHAR(36) PRIMARY KEY,
  booking_id VARCHAR(36) NOT NULL,
  customer_id VARCHAR(64) NOT NULL,
  reason VARCHAR(32) NOT NULL CHECK (reason IN ('OVERDUE_DISPUTE','REFUND_NOT_RECEIVED')),
  description VARCHAR(200),
  status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING','ACCEPTED','REJECTED')),
  created_at DATETIME(3) NOT NULL,
  resolved_at DATETIME(3),
  resolved_by VARCHAR(64),
  resolution_note VARCHAR(200),
  open_booking VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN status = 'PENDING' THEN booking_id END),
  UNIQUE (open_booking),
  FOREIGN KEY (booking_id) REFERENCES booking(id),
  FOREIGN KEY (customer_id) REFERENCES customer(id)
);
CREATE INDEX ix_appeal_customer ON booking_appeal(customer_id, created_at);

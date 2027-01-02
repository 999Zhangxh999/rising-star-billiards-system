ALTER TABLE staff_account ADD COLUMN session_version BIGINT NOT NULL DEFAULT 0;
CREATE INDEX ix_booking_period ON booking(created_at,daily_no);
CREATE TABLE refund_task (
    refund_id VARCHAR(36) PRIMARY KEY,
    attempts INT NOT NULL DEFAULT 0,
    next_at DATETIME(3) NOT NULL,
    last_error VARCHAR(40),
    FOREIGN KEY (refund_id) REFERENCES refund_order(id) ON DELETE CASCADE
);
CREATE INDEX ix_refund_due ON refund_task(next_at);
INSERT INTO refund_task(refund_id,next_at)
SELECT id,created_at FROM refund_order WHERE status='REFUNDING';

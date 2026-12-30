-- Legacy unpaid reservations never held a table. Close them during upgrade.
UPDATE payment_order SET status='CLOSED' WHERE status='PENDING'
    AND booking_id IN (SELECT id FROM booking WHERE status='WAIT_PAY');
UPDATE booking SET status='PAY_CLOSED' WHERE status='WAIT_PAY';
-- Existing active_customer/active_table generated keys protect paid bookings.
-- Use a separate generated key for both pending and active customers.
ALTER TABLE booking ADD COLUMN holding_customer VARCHAR(64)
    GENERATED ALWAYS AS (CASE WHEN status IN ('WAIT_PAY','ACTIVE') THEN customer_id END);
ALTER TABLE booking ADD CONSTRAINT uq_holding_customer UNIQUE (holding_customer);
CREATE INDEX ix_booking_customer_history ON booking(customer_id,created_at,id);

-- Existing V1/V2 installations upgrade in place. Empty production schemas skip demo V2.
ALTER TABLE booking ADD CONSTRAINT ck_booking_deposit CHECK (
    deposit_amount > 0 AND (deposit_revenue IS NULL OR
    (timed_out_at IS NOT NULL AND deposit_revenue BETWEEN 0 AND deposit_amount))
);
ALTER TABLE booking ADD CONSTRAINT ck_booking_state CHECK (
    status IN ('WAIT_PAY','ACTIVE','PAY_CLOSED','PAY_CONFLICT','CANCELLED',
               'TIMED_OUT','FULFILLED','FULFILLED_LATE')
    AND (status <> 'ACTIVE' OR expires_at IS NOT NULL)
    AND (status NOT IN ('TIMED_OUT','FULFILLED_LATE') OR timed_out_at IS NOT NULL)
);
ALTER TABLE consumption_order ADD CONSTRAINT ck_consumption_amounts CHECK (
    (actual_amount IS NULL OR actual_amount >= 0)
    AND (
        (type = 'REGULAR' AND face_amount IS NULL AND planned_end_at IS NULL
            AND (ended_at IS NULL OR actual_amount IS NOT NULL))
        OR (type = 'GROUP' AND package_id IS NOT NULL AND face_amount IS NOT NULL
            AND face_amount >= 0 AND planned_minutes IS NOT NULL AND planned_minutes > 0
            AND planned_end_at IS NOT NULL AND planned_end_at > started_at)
    )
);
ALTER TABLE consumption_order ADD CONSTRAINT ck_session_end CHECK (
    ended_at IS NULL OR ended_at >= started_at
);

-- A full refund must point to the same booking, payment and captured amount.
ALTER TABLE payment_order ADD CONSTRAINT uq_payment_snapshot UNIQUE (booking_id,payment_no,amount);
ALTER TABLE refund_order ADD CONSTRAINT fk_refund_snapshot
    FOREIGN KEY (booking_id,payment_no,amount) REFERENCES payment_order(booking_id,payment_no,amount);

CREATE INDEX ix_booking_pay_deadline ON booking(status,pay_deadline);
CREATE INDEX ix_audit_target ON audit_log(target_id,occurred_at);
CREATE INDEX ix_consumption_day_time ON consumption_order(business_day_id,started_at,id);

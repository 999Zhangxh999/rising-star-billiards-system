ALTER TABLE billiard_table ADD COLUMN maintenance BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE table_type_price (
    table_type VARCHAR(32) PRIMARY KEY,
    hourly_rate DECIMAL(8,2) NOT NULL
);
ALTER TABLE group_package ADD COLUMN applicable_type VARCHAR(32) NULL;
ALTER TABLE consumption_order ADD COLUMN applicable_type VARCHAR(32) NULL;
ALTER TABLE consumption_order ADD COLUMN hourly_rate DECIMAL(8,2) NULL;
ALTER TABLE consumption_order ADD COLUMN void_reason VARCHAR(200) NULL;
ALTER TABLE consumption_order ADD COLUMN void_by VARCHAR(64) NULL;
ALTER TABLE table_transfer ADD COLUMN from_rate DECIMAL(8,2) NULL;
CREATE INDEX ix_booking_created ON booking(created_at, id);

-- An explicitly voided session ends without an actual payment, unlike a paid zero-amount session.
ALTER TABLE consumption_order ADD CONSTRAINT ck_session_void CHECK (
    (void_reason IS NULL AND void_by IS NULL)
    OR (void_reason IS NOT NULL AND LENGTH(TRIM(void_reason)) > 0 AND void_by IS NOT NULL
        AND ended_at IS NOT NULL AND actual_amount IS NULL AND continue_as_regular = FALSE)
);
ALTER TABLE consumption_order ADD CONSTRAINT ck_amounts_v11 CHECK (
    (actual_amount IS NULL OR actual_amount >= 0)
    AND (
        (type = 'REGULAR' AND face_amount IS NULL AND planned_end_at IS NULL
            AND (ended_at IS NULL OR actual_amount IS NOT NULL OR void_reason IS NOT NULL))
        OR (type = 'GROUP' AND package_id IS NOT NULL AND face_amount IS NOT NULL
            AND face_amount >= 0 AND planned_minutes IS NOT NULL AND planned_minutes > 0
            AND planned_end_at IS NOT NULL AND planned_end_at > started_at)
    )
);
ALTER TABLE consumption_order DROP CONSTRAINT ck_consumption_amounts;

ALTER TABLE group_package ADD COLUMN enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE consumption_order ADD COLUMN continue_as_regular BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE consumption_order ADD COLUMN source_group_id VARCHAR(36);
ALTER TABLE consumption_order ADD CONSTRAINT uq_continuation UNIQUE (source_group_id);
ALTER TABLE consumption_order ADD CONSTRAINT fk_continuation FOREIGN KEY (source_group_id)
    REFERENCES consumption_order(id);
ALTER TABLE consumption_order ADD CONSTRAINT ck_continuation CHECK (
    (type='GROUP' AND source_group_id IS NULL) OR
    (type='REGULAR' AND continue_as_regular=FALSE AND (source_group_id IS NULL OR booking_id IS NULL))
);

CREATE TABLE table_transfer (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id VARCHAR(36) NOT NULL,
    from_table_id VARCHAR(36) NOT NULL,
    to_table_id VARCHAR(36) NOT NULL,
    moved_at DATETIME(3) NOT NULL,
    actor VARCHAR(64) NOT NULL,
    FOREIGN KEY (order_id) REFERENCES consumption_order(id),
    FOREIGN KEY (from_table_id) REFERENCES billiard_table(id),
    FOREIGN KEY (to_table_id) REFERENCES billiard_table(id),
    CHECK (from_table_id <> to_table_id)
);
CREATE INDEX ix_transfer_order ON table_transfer(order_id,id);

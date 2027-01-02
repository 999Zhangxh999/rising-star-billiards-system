-- Retain the original package and references for historical orders and audits.
ALTER TABLE group_package ADD COLUMN deleted_at DATETIME(3) NULL;

-- Keep cancelled and voided records in the original sequence. Use the ID to break timestamp ties.

ALTER TABLE booking ADD COLUMN daily_no INT NULL;
CREATE TABLE v12_booking_numbers (id VARCHAR(36) PRIMARY KEY, seq INT NOT NULL);
INSERT INTO v12_booking_numbers(id, seq)
    SELECT id, ROW_NUMBER() OVER (PARTITION BY business_day_id ORDER BY created_at, id) AS seq
    FROM booking;
UPDATE booking
SET daily_no = (SELECT seq FROM v12_booking_numbers n WHERE n.id=booking.id);
ALTER TABLE booking MODIFY COLUMN daily_no INT NOT NULL;
ALTER TABLE booking ADD CONSTRAINT uq_booking_day_no UNIQUE (business_day_id, daily_no);
DROP TABLE v12_booking_numbers;

ALTER TABLE consumption_order ADD COLUMN daily_no INT NULL;
CREATE TABLE v12_consumption_order_numbers (id VARCHAR(36) PRIMARY KEY, seq INT NOT NULL);
INSERT INTO v12_consumption_order_numbers(id, seq)
    SELECT id, ROW_NUMBER() OVER (PARTITION BY business_day_id ORDER BY started_at, id) AS seq
    FROM consumption_order;
UPDATE consumption_order
SET daily_no = (SELECT seq FROM v12_consumption_order_numbers n WHERE n.id=consumption_order.id);
ALTER TABLE consumption_order MODIFY COLUMN daily_no INT NOT NULL;
ALTER TABLE consumption_order ADD CONSTRAINT uq_consumption_order_day_no UNIQUE (business_day_id, daily_no);
DROP TABLE v12_consumption_order_numbers;

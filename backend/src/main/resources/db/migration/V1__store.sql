CREATE TABLE store_config (
  id INT PRIMARY KEY,
  deposit_amount DECIMAL(8,2) NOT NULL CHECK (deposit_amount > 0)
);
INSERT INTO store_config VALUES (1,20.00);

CREATE TABLE customer (
  id VARCHAR(64) PRIMARY KEY,
  phone VARCHAR(16) NOT NULL UNIQUE,
  nickname VARCHAR(64) NOT NULL
);
CREATE TABLE business_day (
  id VARCHAR(36) PRIMARY KEY,
  business_date DATE NOT NULL,
  opened_by VARCHAR(64) NOT NULL,
  opened_at DATETIME(3) NOT NULL,
  closed_at DATETIME(3),
  open_guard INT GENERATED ALWAYS AS (CASE WHEN closed_at IS NULL THEN 1 END),
  UNIQUE (open_guard)
);
CREATE INDEX ix_day_date ON business_day(business_date);
CREATE TABLE attendance_record (
  business_day_id VARCHAR(36) NOT NULL,
  FOREIGN KEY (business_day_id) REFERENCES business_day(id),
  staff_id VARCHAR(64) NOT NULL,
  clock_in_at DATETIME(3) NOT NULL,
  clock_out_at DATETIME(3),
  PRIMARY KEY(business_day_id,staff_id)
);
CREATE TABLE billiard_table (
  id VARCHAR(36) PRIMARY KEY,
  code VARCHAR(16) NOT NULL UNIQUE,
  type VARCHAR(32) NOT NULL,
  map_x DECIMAL(5,2) NOT NULL CHECK (map_x BETWEEN 0 AND 100),
  map_y DECIMAL(5,2) NOT NULL CHECK (map_y BETWEEN 0 AND 100),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reservation_paused BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE table_occupancy (
  table_id VARCHAR(36) PRIMARY KEY,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('BOOKING','SESSION_REGULAR','SESSION_GROUP')),
  ref_id VARCHAR(36) NOT NULL UNIQUE,
  FOREIGN KEY (table_id) REFERENCES billiard_table(id)
);
CREATE TABLE group_package (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  channel VARCHAR(16) NOT NULL,
  minutes INT NOT NULL CHECK (minutes > 0),
  face_amount DECIMAL(8,2) NOT NULL CHECK (face_amount >= 0)
);

CREATE TABLE booking (
  id VARCHAR(36) PRIMARY KEY,
  business_day_id VARCHAR(36) NOT NULL,
  table_id VARCHAR(36) NOT NULL,
  customer_id VARCHAR(64) NOT NULL,
  name VARCHAR(64),
  status VARCHAR(24) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  pay_deadline DATETIME(3) NOT NULL,
  expires_at DATETIME(3),
  timed_out_at DATETIME(3),
  deposit_amount DECIMAL(8,2) NOT NULL,
  deposit_revenue DECIMAL(8,2),
  active_customer VARCHAR(64) GENERATED ALWAYS AS (CASE WHEN status='ACTIVE' THEN customer_id END),
  active_table VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN status='ACTIVE' THEN table_id END),
  UNIQUE (active_customer),
  UNIQUE (active_table),
  FOREIGN KEY (customer_id) REFERENCES customer(id),
  FOREIGN KEY (business_day_id) REFERENCES business_day(id),
  FOREIGN KEY (table_id) REFERENCES billiard_table(id)
);
CREATE INDEX ix_booking_expiry ON booking(status,expires_at);
CREATE INDEX ix_booking_day ON booking(business_day_id,status);
CREATE TABLE payment_order (
  payment_no VARCHAR(36) PRIMARY KEY,
  booking_id VARCHAR(36) NOT NULL UNIQUE,
  amount DECIMAL(8,2) NOT NULL,
  status VARCHAR(16) NOT NULL,
  paid_at DATETIME(3),
  FOREIGN KEY (booking_id) REFERENCES booking(id)
);
CREATE TABLE refund_order (
  id VARCHAR(36) PRIMARY KEY,
  booking_id VARCHAR(36) NOT NULL UNIQUE,
  payment_no VARCHAR(36) NOT NULL UNIQUE,
  amount DECIMAL(8,2) NOT NULL,
  status VARCHAR(16) NOT NULL,
  reason VARCHAR(32) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  FOREIGN KEY (payment_no) REFERENCES payment_order(payment_no),
  FOREIGN KEY (booking_id) REFERENCES booking(id)
);

CREATE TABLE consumption_order (
  id VARCHAR(36) PRIMARY KEY,
  business_day_id VARCHAR(36) NOT NULL,
  table_id VARCHAR(36) NOT NULL,
  booking_id VARCHAR(36) UNIQUE,
  type VARCHAR(12) NOT NULL CHECK (type IN ('REGULAR','GROUP')),
  channel VARCHAR(16) NOT NULL,
  package_id VARCHAR(36),
  package_name VARCHAR(64),
  planned_minutes INT,
  face_amount DECIMAL(8,2),
  actual_amount DECIMAL(8,2),
  started_at DATETIME(3) NOT NULL,
  planned_end_at DATETIME(3),
  ended_at DATETIME(3),
  opened_by VARCHAR(64) NOT NULL,
  live_table VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN ended_at IS NULL THEN table_id END),
  UNIQUE (live_table),
  FOREIGN KEY (business_day_id) REFERENCES business_day(id),
  FOREIGN KEY (table_id) REFERENCES billiard_table(id),
  FOREIGN KEY (booking_id) REFERENCES booking(id)
);
CREATE INDEX ix_order_day ON consumption_order(business_day_id,channel);
CREATE INDEX ix_order_due ON consumption_order(ended_at,planned_end_at);
CREATE TABLE audit_log (
  id VARCHAR(36) PRIMARY KEY,
  actor VARCHAR(64) NOT NULL,
  action_type VARCHAR(48) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  before_value VARCHAR(100),
  after_value VARCHAR(100),
  reason VARCHAR(200),
  occurred_at DATETIME(3) NOT NULL
);
CREATE TABLE command_receipt (
  actor VARCHAR(64) NOT NULL,
  request_id VARCHAR(36) NOT NULL,
  digest VARCHAR(64) NOT NULL,
  response_json TEXT NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  PRIMARY KEY(actor,request_id)
);
CREATE INDEX ix_receipt_expiry ON command_receipt(expires_at);

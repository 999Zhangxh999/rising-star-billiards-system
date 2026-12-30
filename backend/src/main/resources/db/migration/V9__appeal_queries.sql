CREATE INDEX ix_appeal_status_date ON booking_appeal(status, created_at, id);
CREATE INDEX ix_appeal_booking_date ON booking_appeal(booking_id, created_at, id);
CREATE INDEX ix_bookings_day_status ON booking(business_day_id, status, created_at, id);

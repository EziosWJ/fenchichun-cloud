-- +goose Up
ALTER TABLE patrol_record
  ADD COLUMN IF NOT EXISTS location_status VARCHAR(20) NOT NULL DEFAULT 'ok';

UPDATE patrol_record
  SET location_status = 'unavailable'
  WHERE latitude IS NULL OR longitude IS NULL;

ALTER TABLE patrol_record
  DROP CONSTRAINT IF EXISTS ck_patrol_record_location_status;

ALTER TABLE patrol_record
  ADD CONSTRAINT ck_patrol_record_location_status
  CHECK (location_status IN ('ok', 'cached', 'unavailable'));

-- +goose Down
ALTER TABLE patrol_record
  DROP CONSTRAINT IF EXISTS ck_patrol_record_location_status;

ALTER TABLE patrol_record
  DROP COLUMN IF EXISTS location_status;

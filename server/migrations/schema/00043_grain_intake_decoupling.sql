-- +goose Up
-- 1. 流转单支持作废/取消
ALTER TABLE grain_trip
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by BIGINT REFERENCES sys_user(id),
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_grain_trip_cancelled ON grain_trip(cancelled_at) WHERE cancelled_at IS NOT NULL;

-- 2. 出门证支持撤回（revoked），并允许撤回后重新开具
ALTER TABLE grain_exit_permit
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_by BIGINT REFERENCES sys_user(id),
  ADD COLUMN IF NOT EXISTS revoke_reason TEXT NOT NULL DEFAULT '';

ALTER TABLE grain_exit_permit DROP CONSTRAINT IF EXISTS grain_exit_permit_status_check;
ALTER TABLE grain_exit_permit
  ADD CONSTRAINT grain_exit_permit_status_check CHECK (status IN ('pending', 'approved', 'revoked'));

ALTER TABLE grain_exit_permit DROP CONSTRAINT IF EXISTS grain_exit_permit_trip_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS uk_grain_exit_permit_trip_active
  ON grain_exit_permit(trip_id) WHERE status <> 'revoked';

-- +goose Down
DROP INDEX IF EXISTS uk_grain_exit_permit_trip_active;
ALTER TABLE grain_exit_permit DROP CONSTRAINT IF EXISTS grain_exit_permit_status_check;
ALTER TABLE grain_exit_permit
  ADD CONSTRAINT grain_exit_permit_status_check CHECK (status IN ('pending', 'approved'));
ALTER TABLE grain_exit_permit
  DROP COLUMN IF EXISTS revoke_reason,
  DROP COLUMN IF EXISTS revoked_by,
  DROP COLUMN IF EXISTS revoked_at;

DROP INDEX IF EXISTS idx_grain_trip_cancelled;
ALTER TABLE grain_trip
  DROP COLUMN IF EXISTS cancel_reason,
  DROP COLUMN IF EXISTS cancelled_by,
  DROP COLUMN IF EXISTS cancelled_at;

-- +goose Up
ALTER TABLE cs_request
  ADD COLUMN payment_method VARCHAR(50) NOT NULL DEFAULT '';

CREATE INDEX idx_cs_request_party_paid ON cs_request (party_code, direction, paid_at DESC)
  WHERE paid_at IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS idx_cs_request_party_paid;
ALTER TABLE cs_request DROP COLUMN IF EXISTS payment_method;

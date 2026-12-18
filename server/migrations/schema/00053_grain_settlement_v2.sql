-- +goose Up
CREATE TABLE dg_proof (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_id bigint NOT NULL REFERENCES dg_payment(id),
  sort_order int NOT NULL DEFAULT 0,
  proof bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dg_proofs_payment ON dg_proof(payment_id, sort_order, id);

INSERT INTO dg_proof (id, payment_id, sort_order, proof, created_at)
OVERRIDING SYSTEM VALUE
SELECT t.id, t.payment_id, (row_number() OVER (PARTITION BY t.payment_id ORDER BY t.id) - 1)::int, t.proof, p.created_at
FROM dg_transfer t
JOIN dg_payment p ON p.id = t.payment_id;

SELECT setval(
  pg_get_serial_sequence('dg_proof', 'id'),
  COALESCE((SELECT MAX(id) FROM dg_proof), 1),
  (SELECT COUNT(*) > 0 FROM dg_proof)
);

ALTER TABLE dg_payment
  ADD COLUMN remark text NOT NULL DEFAULT '',
  ADD COLUMN confirmed_by bigint REFERENCES sys_user(id),
  ADD COLUMN confirmed_at timestamptz;

UPDATE dg_payment SET state = 'submitted' WHERE state = 'review';

UPDATE dg_payment p
SET confirmed_by = ev.actor,
    confirmed_at = COALESCE(ev.created_at, p.created_at)
FROM (
  SELECT DISTINCT ON ((details->>'paymentId')::bigint)
    (details->>'paymentId')::bigint AS payment_id,
    actor,
    created_at
  FROM dg_event
  WHERE action = 'confirm' AND (details->>'paymentId') ~ '^[0-9]+$'
  ORDER BY (details->>'paymentId')::bigint, created_at DESC
) ev
WHERE p.id = ev.payment_id AND p.state = 'paid';

UPDATE dg_payment
SET confirmed_at = created_at
WHERE state = 'paid' AND confirmed_at IS NULL;

ALTER TABLE dg_payment DROP CONSTRAINT IF EXISTS dg_payment_state_check;
ALTER TABLE dg_payment ADD CONSTRAINT dg_payment_state_check CHECK (state IN ('submitted', 'confirmed', 'returned', 'withdrawn', 'paid'));

ALTER TABLE dg_line
  ADD COLUMN booked boolean NOT NULL DEFAULT false,
  ADD COLUMN booked_by bigint REFERENCES sys_user(id),
  ADD COLUMN booked_at timestamptz;

UPDATE dg_line l
SET booked = true,
    booked_by = p.confirmed_by,
    booked_at = COALESCE(p.confirmed_at, p.created_at)
FROM dg_payment p
WHERE p.id = l.payment_id AND l.active AND p.state = 'paid';

-- +goose Down
ALTER TABLE dg_line
  DROP COLUMN IF EXISTS booked_at,
  DROP COLUMN IF EXISTS booked_by,
  DROP COLUMN IF EXISTS booked;

UPDATE dg_payment SET state = 'submitted' WHERE state = 'confirmed';
ALTER TABLE dg_payment DROP CONSTRAINT IF EXISTS dg_payment_state_check;
ALTER TABLE dg_payment ADD CONSTRAINT dg_payment_state_check CHECK (state IN ('submitted', 'review', 'returned', 'withdrawn', 'paid'));

ALTER TABLE dg_payment
  DROP COLUMN IF EXISTS confirmed_at,
  DROP COLUMN IF EXISTS confirmed_by,
  DROP COLUMN IF EXISTS remark;

DROP TABLE IF EXISTS dg_proof;

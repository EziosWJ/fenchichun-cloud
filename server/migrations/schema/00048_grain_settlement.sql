-- +goose Up
CREATE TABLE dg_customer (
 user_id bigint PRIMARY KEY REFERENCES sys_user(id),
 party varchar(80) UNIQUE NOT NULL REFERENCES wb_cloud_party(code) ON UPDATE CASCADE,
 account varchar(80) NOT NULL CHECK (length(trim(account))>0)
);
CREATE TABLE dg_start (singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), day date NOT NULL);
CREATE TABLE dg_opening(ticket_id bigint PRIMARY KEY REFERENCES wb_cloud_ticket(id));
CREATE TABLE dg_price (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 party varchar(80) NOT NULL, -- empty means unified price
 day date NOT NULL, cents bigint NOT NULL CHECK (cents BETWEEN 1 AND 100000000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dg_price_lookup ON dg_price(party,day DESC,id DESC);
CREATE TABLE dg_payment (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 party varchar(80) NOT NULL, account varchar(80) NOT NULL,
 submitted_by bigint NOT NULL REFERENCES sys_user(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL CHECK(state IN ('submitted','review','returned','withdrawn','paid')),
 reason text NOT NULL DEFAULT ''
);
CREATE INDEX dg_payment_party ON dg_payment(party,id DESC);
CREATE TABLE dg_line (
 payment_id bigint NOT NULL REFERENCES dg_payment(id), ticket_id bigint NOT NULL REFERENCES wb_cloud_ticket(id),
 day date NOT NULL, kg bigint NOT NULL, cents bigint NOT NULL, amount bigint NOT NULL CHECK(amount>0),
 active boolean NOT NULL DEFAULT true, PRIMARY KEY(payment_id,ticket_id)
);
CREATE UNIQUE INDEX dg_once ON dg_line(ticket_id) WHERE active;
CREATE TABLE dg_transfer (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 payment_id bigint NOT NULL REFERENCES dg_payment(id),
 amount bigint NOT NULL CHECK(amount>0), proof bytea NOT NULL,
 serial varchar(160), received date, CHECK((serial IS NULL)=(received IS NULL))
);
CREATE UNIQUE INDEX dg_serial ON dg_transfer(serial) WHERE serial IS NOT NULL;
CREATE INDEX dg_transfers ON dg_transfer(payment_id);
CREATE TABLE dg_event (
 actor bigint NOT NULL REFERENCES sys_user(id), request_id uuid NOT NULL,
 fingerprint bytea NOT NULL, action text NOT NULL, details jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor, request_id)
);
-- +goose Down
DROP TABLE dg_event,dg_transfer,dg_line,dg_payment,dg_price,dg_opening,dg_start,dg_customer;

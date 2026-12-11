-- 002: table escrow. Chips at a table are backed one-for-one by ledger
-- accounts of kind 'table_escrow', one per seat session. A table's escrow is
-- the sum of its seat accounts.

CREATE TABLE table_escrow (
  table_id             uuid        PRIMARY KEY,
  currency             text        NOT NULL CHECK (currency IN ('USD', 'PLAY')),
  last_settled_hand_id uuid,
  last_settled_at      timestamptz,
  hands_settled        bigint      NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL
);

CREATE TABLE seat_escrow (
  seat_session_id  uuid        PRIMARY KEY,
  table_id         uuid        NOT NULL REFERENCES table_escrow (table_id),
  user_id          uuid        NOT NULL,
  account_id       uuid        NOT NULL UNIQUE REFERENCES wallet_account (id),
  status           text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  -- running totals for the session ledger view: buy-in plus top-ups, and the final cash-out
  bought_in_cents  bigint      NOT NULL DEFAULT 0 CHECK (bought_in_cents >= 0),
  cashed_out_cents bigint      CHECK (cashed_out_cents IS NULL OR cashed_out_cents >= 0),
  opened_at        timestamptz NOT NULL,
  closed_at        timestamptz,
  CONSTRAINT seat_escrow_closed_fields CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);

CREATE INDEX seat_escrow_table_idx ON seat_escrow (table_id, status);
CREATE INDEX seat_escrow_user_idx ON seat_escrow (user_id, status);

-- One row per settled hand. The money movement itself is the ledger transfer.
CREATE TABLE hand_settlement (
  hand_id     uuid        PRIMARY KEY,
  table_id    uuid        NOT NULL REFERENCES table_escrow (table_id),
  transfer_id uuid        NOT NULL REFERENCES ledger_transfer (id),
  -- [{ "seatSessionId": "...", "deltaCents": 150 }, ...] exactly as submitted (zero deltas included)
  deltas      jsonb       NOT NULL,
  settled_at  timestamptz NOT NULL
);

CREATE INDEX hand_settlement_table_idx ON hand_settlement (table_id, settled_at);

CREATE TRIGGER hand_settlement_append_only BEFORE UPDATE OR DELETE ON hand_settlement
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

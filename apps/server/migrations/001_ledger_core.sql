-- 001: double-entry ledger core (accounts, transfers, entries) and the audit log.
--
-- Conventions: money is bigint minor units (cents) with a currency of USD or
-- PLAY; timestamps are timestamptz in UTC; enumerations are text + CHECK.
-- Users are referenced by an opaque uuid: there is deliberately no foreign key
-- to a users table here (that table arrives in a later migration).
--
-- Sign convention: every ledger entry carries a signed amount that is ADDED to
-- its account's balance. The entries of one transfer sum to zero, so the sum
-- of all account balances per currency is always zero. Player-facing accounts
-- can never go below zero; system accounts (clearing, faucet, ...) can.

CREATE TABLE wallet_account (
  id             uuid        PRIMARY KEY,
  owner_type     text        NOT NULL CHECK (owner_type IN ('user', 'seat_session', 'processor', 'system')),
  -- user id, seat-session id, processor name, or the literal 'system'
  owner_ref      text        NOT NULL,
  -- the player the money belongs to; set for 'user' and 'seat_session' owners
  user_id        uuid,
  kind           text        NOT NULL CHECK (kind IN (
                   'player_cash',            -- a player's spendable balance (one per user per currency)
                   'player_held',            -- a player's funds under an operator hold
                   'pending_withdrawals',    -- a player's funds reserved for a withdrawal in flight
                   'chargebacks_receivable', -- what is owed back after a chargeback or bank return
                   'table_escrow',           -- chips at a table: one account per seat session
                   'processor_clearing',     -- money in transit with a payment processor
                   'fee_revenue',            -- cashier fee income (never fed from a table)
                   'promo_funding',          -- source of promotional credits
                   'play_money_faucet',      -- source of play-money grants
                   'adjustments',            -- counter-account for approved manual corrections
                   'suspense'                -- unexplained differences awaiting investigation
                 )),
  currency       text        NOT NULL CHECK (currency IN ('USD', 'PLAY')),
  balance_cents  bigint      NOT NULL DEFAULT 0,
  allow_negative boolean     NOT NULL DEFAULT false,
  status         text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'frozen', 'closed')),
  created_at     timestamptz NOT NULL,
  CONSTRAINT wallet_account_owner_kind_currency_key UNIQUE (owner_type, owner_ref, kind, currency),
  CONSTRAINT wallet_account_balance_non_negative CHECK (balance_cents >= 0 OR allow_negative),
  CONSTRAINT wallet_account_player_kinds_never_negative CHECK (
    NOT allow_negative
    OR kind NOT IN ('player_cash', 'player_held', 'pending_withdrawals', 'table_escrow')
  ),
  CONSTRAINT wallet_account_user_id_presence CHECK ((owner_type IN ('user', 'seat_session')) = (user_id IS NOT NULL))
);

CREATE INDEX wallet_account_user_idx ON wallet_account (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE ledger_transfer (
  id              uuid        PRIMARY KEY,
  -- A retry with the same key never posts twice.
  idempotency_key text        NOT NULL,
  kind            text        NOT NULL CHECK (kind IN (
                    'deposit', 'deposit_fee', 'deposit_return', 'refund', 'refund_reversal',
                    'chargeback', 'chargeback_reversal', 'chargeback_loss',
                    'withdrawal_request', 'withdrawal_paid', 'withdrawal_fee', 'withdrawal_return',
                    'buy_in', 'top_up', 'hand_settlement', 'cash_out',
                    'hold', 'hold_release',
                    'adjustment', 'promo_credit', 'play_grant'
                  )),
  currency        text        NOT NULL CHECK (currency IN ('USD', 'PLAY')),
  -- sha256 of kind, currency and the legs: a key reused with different content is refused
  request_hash    text        NOT NULL,
  cause_type      text        NOT NULL,
  cause_id        text        NOT NULL,
  actor_type      text        NOT NULL CHECK (actor_type IN ('admin', 'system', 'user')),
  actor_id        uuid,
  memo            text,
  created_at      timestamptz NOT NULL,
  CONSTRAINT ledger_transfer_idempotency_key_key UNIQUE (idempotency_key)
);

CREATE INDEX ledger_transfer_cause_idx ON ledger_transfer (cause_type, cause_id);

CREATE TABLE ledger_entry (
  id                  bigserial   PRIMARY KEY,
  transfer_id         uuid        NOT NULL REFERENCES ledger_transfer (id),
  account_id          uuid        NOT NULL REFERENCES wallet_account (id),
  -- signed; added to the account balance
  amount_cents        bigint      NOT NULL CHECK (amount_cents <> 0),
  -- the account balance right after this entry; filled in by a trigger
  balance_after_cents bigint      NOT NULL,
  created_at          timestamptz NOT NULL,
  CONSTRAINT ledger_entry_one_leg_per_account UNIQUE (transfer_id, account_id)
);

CREATE INDEX ledger_entry_account_idx ON ledger_entry (account_id, id);

-- ---------------------------------------------------------------------------
-- Balances change only through ledger entries.
-- ---------------------------------------------------------------------------

-- Applying an entry updates its account's balance in the same statement and
-- stamps the resulting balance on the entry. The CHECK on wallet_account is
-- the last line of defence against an overdraft.
CREATE FUNCTION ledger_entry_apply() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  transfer_currency text;
BEGIN
  SELECT currency INTO transfer_currency FROM ledger_transfer WHERE id = NEW.transfer_id;
  IF transfer_currency IS NULL THEN
    RAISE EXCEPTION 'ledger: transfer % does not exist', NEW.transfer_id USING ERRCODE = '23503';
  END IF;

  UPDATE wallet_account
     SET balance_cents = balance_cents + NEW.amount_cents
   WHERE id = NEW.account_id
     AND currency = transfer_currency
     AND status <> 'closed'
  RETURNING balance_cents INTO NEW.balance_after_cents;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ledger: account % is missing, closed, or not in currency %', NEW.account_id, transfer_currency
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ledger_entry_apply BEFORE INSERT ON ledger_entry
  FOR EACH ROW EXECUTE FUNCTION ledger_entry_apply();

-- A direct UPDATE of a balance (not caused by an entry insert) is rejected,
-- as is any change to an account's identity, and any DELETE.
CREATE FUNCTION wallet_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'wallet_account rows are never deleted' USING ERRCODE = '23001';
  END IF;
  IF NEW.balance_cents IS DISTINCT FROM OLD.balance_cents AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'wallet_account.balance_cents changes only through ledger_entry inserts' USING ERRCODE = '23001';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.owner_type IS DISTINCT FROM OLD.owner_type
     OR NEW.owner_ref IS DISTINCT FROM OLD.owner_ref
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.allow_negative IS DISTINCT FROM OLD.allow_negative THEN
    RAISE EXCEPTION 'wallet_account identity columns are immutable' USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER wallet_account_guard BEFORE UPDATE OR DELETE ON wallet_account
  FOR EACH ROW EXECUTE FUNCTION wallet_account_guard();

-- Checked at COMMIT for every transfer that received entries:
--  1. its entries sum to zero;
--  2. zero rake: a transfer that touches table escrow touches nothing but
--     table escrow and player cash, so no table money can reach an operator
--     account by any path.
CREATE FUNCTION ledger_transfer_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  total bigint;
BEGIN
  SELECT COALESCE(SUM(amount_cents), 0) INTO total FROM ledger_entry WHERE transfer_id = NEW.transfer_id;
  IF total <> 0 THEN
    RAISE EXCEPTION 'ledger: transfer % is unbalanced by % cents', NEW.transfer_id, total USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
       SELECT 1 FROM ledger_entry e JOIN wallet_account a ON a.id = e.account_id
        WHERE e.transfer_id = NEW.transfer_id AND a.kind = 'table_escrow')
     AND EXISTS (
       SELECT 1 FROM ledger_entry e JOIN wallet_account a ON a.id = e.account_id
        WHERE e.transfer_id = NEW.transfer_id AND a.kind NOT IN ('table_escrow', 'player_cash')) THEN
    RAISE EXCEPTION 'ledger: transfer % moves table escrow to or from a non-player account', NEW.transfer_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ledger_transfer_check AFTER INSERT ON ledger_entry
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_transfer_check();

-- ---------------------------------------------------------------------------
-- Append-only tables: UPDATE, DELETE and TRUNCATE are rejected.
-- ---------------------------------------------------------------------------

CREATE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'append-only: % on % is not allowed', TG_OP, TG_TABLE_NAME USING ERRCODE = '23001';
END;
$$;

CREATE TRIGGER ledger_entry_append_only BEFORE UPDATE OR DELETE ON ledger_entry
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER ledger_entry_no_truncate BEFORE TRUNCATE ON ledger_entry
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER ledger_transfer_append_only BEFORE UPDATE OR DELETE ON ledger_transfer
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER ledger_transfer_no_truncate BEFORE TRUNCATE ON ledger_transfer
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

CREATE TABLE audit_log (
  id              bigserial   PRIMARY KEY,
  actor_type      text        NOT NULL CHECK (actor_type IN ('admin', 'system', 'user')),
  actor_id        uuid,
  -- for example 'ledger.adjust.approve', 'withdrawal.reject', 'wallet.hold.place'
  action          text        NOT NULL,
  object_type     text        NOT NULL,
  object_id       text        NOT NULL,
  subject_user_id uuid,
  -- never card data, payment tokens or identity documents
  before_state    jsonb,
  after_state     jsonb,
  reason          text,
  created_at      timestamptz NOT NULL,
  CONSTRAINT audit_log_admin_needs_identity_and_reason CHECK (
    actor_type <> 'admin' OR (actor_id IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) > 0)
  )
);

CREATE INDEX audit_log_object_idx ON audit_log (object_type, object_id);
CREATE INDEX audit_log_subject_idx ON audit_log (subject_user_id) WHERE subject_user_id IS NOT NULL;

CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

-- ---------------------------------------------------------------------------
-- System accounts (one per currency). Processor clearing accounts are created
-- on first use, one per processor.
-- ---------------------------------------------------------------------------

INSERT INTO wallet_account (id, owner_type, owner_ref, kind, currency, allow_negative, created_at)
SELECT gen_random_uuid(), 'system', 'system', k.kind, c.currency, true, now()
  FROM (VALUES ('fee_revenue'), ('promo_funding'), ('play_money_faucet'), ('adjustments'), ('suspense')) AS k (kind)
 CROSS JOIN (VALUES ('USD'), ('PLAY')) AS c (currency);

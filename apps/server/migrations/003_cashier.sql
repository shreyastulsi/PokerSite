-- 003: cashier. Per-user wallet state, deposits, withdrawals, processor
-- attempts and events, operator holds, and manual adjustments.

CREATE TABLE wallet_user (
  user_id                    uuid        PRIMARY KEY,
  -- blocks everything except viewing; set by the accounts area through the wallet API
  suspended                  boolean     NOT NULL DEFAULT false,
  suspended_reason           text,
  suspended_at               timestamptz,
  -- integrity flag: the user's next withdrawals go to manual review
  withdrawal_review_required boolean     NOT NULL DEFAULT false,
  created_at                 timestamptz NOT NULL,
  updated_at                 timestamptz NOT NULL
);

CREATE TABLE deposit (
  id                   uuid        PRIMARY KEY,
  user_id              uuid        NOT NULL,
  idempotency_key      text        NOT NULL UNIQUE,
  rail                 text        NOT NULL CHECK (rail IN ('pay_by_bank', 'card', 'apple_pay')),
  -- opaque processor token for the payment method; never a card or account number
  method_ref           text        NOT NULL,
  currency             text        NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  -- credited to the wallet
  amount_cents         bigint      NOT NULL CHECK (amount_cents > 0),
  -- charged on top of amount_cents; posted as its own ledger transfer
  fee_cents            bigint      NOT NULL CHECK (fee_cents >= 0),
  fee_schedule_version integer     NOT NULL,
  status               text        NOT NULL CHECK (status IN (
                         'draft', 'blocked', 'submitted', 'authorized', 'credited', 'credited_held',
                         'failed', 'refunded', 'returned', 'disputed')),
  failure_code         text,
  processor            text,
  processor_ref        text,
  refund_status        text        CHECK (refund_status IN ('pending', 'accepted', 'unknown')),
  chargeback_hold_id   uuid,
  created_at           timestamptz NOT NULL,
  submitted_at         timestamptz,
  authorized_at        timestamptz,
  credited_at          timestamptz,
  cleared_at           timestamptz,
  closed_at            timestamptz,
  updated_at           timestamptz NOT NULL,
  CONSTRAINT deposit_processor_ref_key UNIQUE (processor, processor_ref)
);

CREATE INDEX deposit_user_idx ON deposit (user_id, created_at);
CREATE INDEX deposit_status_idx ON deposit (status);

CREATE TABLE withdrawal (
  id                   uuid        PRIMARY KEY,
  user_id              uuid        NOT NULL,
  idempotency_key      text        NOT NULL UNIQUE,
  speed                text        NOT NULL CHECK (speed IN ('instant', 'standard')),
  -- opaque processor token for the destination; never a card or account number
  method_ref           text        NOT NULL,
  currency             text        NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  -- taken from the wallet
  amount_cents         bigint      NOT NULL CHECK (amount_cents > 0),
  -- deducted from amount_cents; the payout is amount_cents - fee_cents
  fee_cents            bigint      NOT NULL CHECK (fee_cents >= 0),
  fee_schedule_version integer     NOT NULL,
  status               text        NOT NULL CHECK (status IN (
                         'draft', 'blocked', 'requested', 'in_review', 'sent_to_processor', 'paid',
                         'failed_returned', 'cancelled', 'rejected')),
  failure_code         text,
  review_reasons       text[]      NOT NULL DEFAULT '{}',
  review_decision      text        CHECK (review_decision IN ('approved', 'rejected')),
  reviewed_by          uuid,
  reviewed_at          timestamptz,
  review_note          text,
  processor            text,
  processor_ref        text,
  created_at           timestamptz NOT NULL,
  requested_at         timestamptz,
  sent_at              timestamptz,
  confirmed_at         timestamptz,
  failed_at            timestamptz,
  closed_at            timestamptz,
  updated_at           timestamptz NOT NULL,
  CONSTRAINT withdrawal_fee_below_amount CHECK (fee_cents < amount_cents OR status IN ('draft', 'blocked')),
  CONSTRAINT withdrawal_processor_ref_key UNIQUE (processor, processor_ref),
  CONSTRAINT withdrawal_reviewer_is_not_requester CHECK (reviewed_by IS NULL OR reviewed_by <> user_id)
);

CREATE INDEX withdrawal_user_idx ON withdrawal (user_id, created_at);
CREATE INDEX withdrawal_status_idx ON withdrawal (status);

-- One row per call to a payment processor. Written (status 'started') and
-- committed BEFORE the call, so a crash mid-call is visible and resumable:
-- this table is the outbox for processor calls.
CREATE TABLE payment_attempt (
  id            bigserial   PRIMARY KEY,
  object_type   text        NOT NULL CHECK (object_type IN ('deposit', 'withdrawal', 'refund')),
  object_id     uuid        NOT NULL,
  attempt_no    integer     NOT NULL,
  processor     text        NOT NULL,
  status        text        NOT NULL CHECK (status IN (
                  'started', 'authorized', 'accepted', 'paid', 'declined', 'rejected', 'unavailable', 'unknown')),
  processor_ref text,
  result_code   text,
  started_at    timestamptz NOT NULL,
  finished_at   timestamptz,
  CONSTRAINT payment_attempt_object_attempt_key UNIQUE (object_type, object_id, attempt_no)
);

-- Every status change of a deposit or withdrawal, in order. Append-only.
CREATE TABLE payment_status_event (
  id          bigserial   PRIMARY KEY,
  object_type text        NOT NULL CHECK (object_type IN ('deposit', 'withdrawal')),
  object_id   uuid        NOT NULL,
  from_status text,
  to_status   text        NOT NULL,
  reason      text,
  actor_type  text        NOT NULL CHECK (actor_type IN ('admin', 'system', 'user')),
  actor_id    uuid,
  created_at  timestamptz NOT NULL
);

CREATE INDEX payment_status_event_object_idx ON payment_status_event (object_type, object_id, id);

CREATE TRIGGER payment_status_event_append_only BEFORE UPDATE OR DELETE ON payment_status_event
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- Webhook inbox: each processor event is applied at most once.
CREATE TABLE processor_event (
  processor     text        NOT NULL,
  event_id      text        NOT NULL,
  event_type    text        NOT NULL,
  processor_ref text        NOT NULL,
  object_type   text        NOT NULL CHECK (object_type IN ('deposit', 'withdrawal')),
  object_id     uuid        NOT NULL,
  -- 'applied' changed state; 'noop' arrived after the state it reports was already reached
  outcome       text        NOT NULL CHECK (outcome IN ('applied', 'noop')),
  received_at   timestamptz NOT NULL,
  PRIMARY KEY (processor, event_id)
);

CREATE TABLE wallet_hold (
  id                  uuid        PRIMARY KEY,
  idempotency_key     text        NOT NULL UNIQUE,
  user_id             uuid        NOT NULL,
  currency            text        NOT NULL CHECK (currency IN ('USD', 'PLAY')),
  amount_cents        bigint      NOT NULL CHECK (amount_cents > 0),
  reason_code         text        NOT NULL,
  reason              text        NOT NULL CHECK (length(btrim(reason)) > 0),
  -- 'forfeited': applied against a lost chargeback
  status              text        NOT NULL CHECK (status IN ('active', 'released', 'forfeited')),
  deposit_id          uuid        REFERENCES deposit (id),
  placed_by_type      text        NOT NULL CHECK (placed_by_type IN ('admin', 'system')),
  placed_by_id        uuid,
  hold_transfer_id    uuid        NOT NULL REFERENCES ledger_transfer (id),
  closed_by_type      text        CHECK (closed_by_type IN ('admin', 'system')),
  closed_by_id        uuid,
  close_reason        text,
  close_transfer_id   uuid        REFERENCES ledger_transfer (id),
  created_at          timestamptz NOT NULL,
  closed_at           timestamptz,
  CONSTRAINT wallet_hold_closed_fields CHECK ((status = 'active') = (closed_at IS NULL))
);

CREATE INDEX wallet_hold_user_idx ON wallet_hold (user_id, status);

-- Manual adjustments: requested by one admin, approved by a different one,
-- then posted as an ordinary ledger transfer. Never an edit.
CREATE TABLE ledger_adjustment (
  id              uuid        PRIMARY KEY,
  idempotency_key text        NOT NULL UNIQUE,
  user_id         uuid        NOT NULL,
  currency        text        NOT NULL CHECK (currency IN ('USD', 'PLAY')),
  -- signed: positive credits the player's cash account, negative debits it
  amount_cents    bigint      NOT NULL CHECK (amount_cents <> 0),
  counter_account text        NOT NULL CHECK (counter_account IN ('adjustments', 'promo_funding', 'suspense')),
  reason          text        NOT NULL CHECK (length(btrim(reason)) > 0),
  status          text        NOT NULL CHECK (status IN ('pending_approval', 'posted', 'rejected')),
  requested_by    uuid        NOT NULL,
  decided_by      uuid,
  decision_reason text,
  transfer_id     uuid        REFERENCES ledger_transfer (id),
  created_at      timestamptz NOT NULL,
  decided_at      timestamptz,
  CONSTRAINT ledger_adjustment_posted_has_transfer CHECK ((status = 'posted') = (transfer_id IS NOT NULL))
);

CREATE INDEX ledger_adjustment_status_idx ON ledger_adjustment (status);

-- 004: responsible-play controls: deposit limits, self-exclusion, time-outs.

-- The limit in force now, one row per user per window.
CREATE TABLE deposit_limit (
  user_id      uuid        NOT NULL,
  -- rolling windows: daily = 24 hours, weekly = 7 days, monthly = 30 days
  window_kind  text        NOT NULL CHECK (window_kind IN ('daily', 'weekly', 'monthly')),
  amount_cents bigint      NOT NULL CHECK (amount_cents > 0),
  set_at       timestamptz NOT NULL,
  PRIMARY KEY (user_id, window_kind)
);

-- Every requested change, including increases waiting out the cooling period.
CREATE TABLE deposit_limit_change (
  id               uuid        PRIMARY KEY,
  user_id          uuid        NOT NULL,
  window_kind      text        NOT NULL CHECK (window_kind IN ('daily', 'weekly', 'monthly')),
  -- NULL = no limit
  old_amount_cents bigint,
  new_amount_cents bigint      CHECK (new_amount_cents IS NULL OR new_amount_cents > 0),
  -- 'pending': an increase or removal waiting for its delay and the player's confirmation
  status           text        NOT NULL CHECK (status IN ('applied', 'pending', 'cancelled')),
  requested_at     timestamptz NOT NULL,
  -- earliest moment a pending change may be confirmed
  effective_at     timestamptz NOT NULL,
  resolved_at      timestamptz
);

CREATE UNIQUE INDEX deposit_limit_change_one_pending_idx
  ON deposit_limit_change (user_id, window_kind) WHERE status = 'pending';
CREATE INDEX deposit_limit_change_user_idx ON deposit_limit_change (user_id, requested_at);

-- Restrictions on an account. The wallet writes and reads 'self_exclusion' and
-- 'cool_off'; the other types are reserved for the accounts area so that one
-- table can hold every restriction with its type, reason, start and end.
CREATE TABLE account_restriction (
  id              uuid        PRIMARY KEY,
  user_id         uuid        NOT NULL,
  type            text        NOT NULL CHECK (type IN (
                    'suspension', 'review_hold', 'withdrawal_hold', 'chargeback_freeze',
                    'self_exclusion', 'cool_off', 'deposit_limit', 'loss_limit', 'session_limit')),
  origin          text        NOT NULL CHECK (origin IN ('player', 'operator', 'system')),
  reason_code     text        NOT NULL,
  -- the reason the player sees
  reason_shown    text        NOT NULL,
  params          jsonb       NOT NULL DEFAULT '{}',
  starts_at       timestamptz NOT NULL,
  -- NULL = permanent
  ends_at         timestamptz,
  -- self-exclusion only: set when the player signs in after the end and acknowledges
  acknowledged_at timestamptz,
  created_by_type text        NOT NULL CHECK (created_by_type IN ('admin', 'system', 'user')),
  created_by_id   uuid,
  created_at      timestamptz NOT NULL,
  lifted_by       uuid,
  lifted_at       timestamptz,
  CONSTRAINT account_restriction_ends_after_start CHECK (ends_at IS NULL OR ends_at > starts_at)
);

CREATE INDEX account_restriction_user_idx ON account_restriction (user_id, type);

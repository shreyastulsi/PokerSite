-- Application tables: accounts, sessions, checks, groups, tables, hand history, chat, friends.
-- Money lives in the ledger tables (001-004); these tables never hold balances.

CREATE TABLE app_user (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash        text NOT NULL UNIQUE,
  phone_last4       text NOT NULL,
  username          text NOT NULL,
  username_lower    text NOT NULL UNIQUE,
  display_name      text NOT NULL,
  avatar            integer NOT NULL DEFAULT 0,
  date_of_birth     date NOT NULL,
  identity_status   text NOT NULL DEFAULT 'none' CHECK (identity_status IN ('none','pending','verified','failed')),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  suspension_reason text,
  is_admin          boolean NOT NULL DEFAULT false,
  referral_code     text,
  last_state        text,
  last_location_at  timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_challenge (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash  text NOT NULL,
  phone_last4 text NOT NULL,
  code_hash   text NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  consumed    boolean NOT NULL DEFAULT false,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_challenge_phone ON auth_challenge (phone_hash, created_at);

CREATE TABLE auth_session (
  token_hash   text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES app_user(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked      boolean NOT NULL DEFAULT false
);
CREATE INDEX auth_session_user ON auth_session (user_id);

-- Identity checks hold personal data. Keep the minimum and never log it.
CREATE TABLE identity_check (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id),
  status      text NOT NULL CHECK (status IN ('pending','verified','failed')),
  vendor      text NOT NULL,
  vendor_ref  text NOT NULL,
  state       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz
);
CREATE INDEX identity_check_user ON identity_check (user_id, created_at);

CREATE TABLE location_check (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id),
  state       text,
  allowed     boolean NOT NULL,
  reason      text,
  vendor      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX location_check_user ON location_check (user_id, created_at);

CREATE TABLE state_rule (
  code        text PRIMARY KEY,
  name        text NOT NULL,
  enabled     boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text NOT NULL DEFAULT 'system'
);

CREATE TABLE poker_group (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  description  text NOT NULL DEFAULT '',
  rules        text NOT NULL DEFAULT '',
  privacy      text NOT NULL CHECK (privacy IN ('public','private')),
  invite_code  text NOT NULL UNIQUE,
  is_default   boolean NOT NULL DEFAULT false,
  created_by   uuid REFERENCES app_user(id),
  hands_played bigint NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE group_member (
  group_id  uuid NOT NULL REFERENCES poker_group(id),
  user_id   uuid NOT NULL REFERENCES app_user(id),
  role      text NOT NULL CHECK (role IN ('owner','admin','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_member_user ON group_member (user_id);

CREATE TABLE poker_table (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     uuid NOT NULL REFERENCES poker_group(id),
  config       jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by   uuid NOT NULL REFERENCES app_user(id),
  hands_played bigint NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz
);
CREATE INDEX poker_table_group ON poker_table (group_id, status);

CREATE TABLE hand_record (
  id              uuid PRIMARY KEY,
  table_id        uuid NOT NULL REFERENCES poker_table(id),
  hand_number     bigint NOT NULL,
  game            text NOT NULL,
  small_blind     bigint NOT NULL,
  big_blind       bigint NOT NULL,
  button_seat     integer NOT NULL,
  total_pot       bigint NOT NULL,
  boards          jsonb NOT NULL,
  players         jsonb NOT NULL,
  events          jsonb NOT NULL,
  winners         jsonb NOT NULL,
  deck_commitment text NOT NULL,
  deck_reveal     text,
  played_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hand_record_table ON hand_record (table_id, hand_number);

-- A share link shows the hand from the sharer's point of view.
CREATE TABLE hand_share (
  token      text PRIMARY KEY,
  hand_id    uuid NOT NULL REFERENCES hand_record(id),
  shared_by  uuid NOT NULL REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hand_id, shared_by)
);

CREATE TABLE hand_player (
  hand_id   uuid NOT NULL REFERENCES hand_record(id),
  user_id   uuid NOT NULL REFERENCES app_user(id),
  seat      integer NOT NULL,
  net       bigint NOT NULL,
  -- what a typical raked site would have taken from this player's winnings in this hand (an estimate; see config)
  rake_saved bigint NOT NULL DEFAULT 0,
  cards     jsonb NOT NULL,
  played_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hand_id, user_id)
);
CREATE INDEX hand_player_user ON hand_player (user_id, played_at DESC);

CREATE TABLE chat_message (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel   text NOT NULL,
  from_user uuid NOT NULL REFERENCES app_user(id),
  body      text NOT NULL,
  reply_to  uuid,
  sent_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_message_channel ON chat_message (channel, sent_at DESC);

CREATE TABLE friendship (
  user_a       uuid NOT NULL REFERENCES app_user(id),
  user_b       uuid NOT NULL REFERENCES app_user(id),
  requested_by uuid NOT NULL REFERENCES app_user(id),
  status       text NOT NULL CHECK (status IN ('pending','accepted')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
CREATE INDEX friendship_b ON friendship (user_b);

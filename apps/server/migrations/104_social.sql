-- The social layer: posted hands as frozen copies, stories of several kinds, who may see them,
-- views, reactions, poll votes, replies, blocks, reports and read state for conversations.

-- A hand a player chose to show, copied once and already cut down to what may be shown: the
-- poster's own cards and cards shown at the table. Readers are served from this row and never
-- from hand_record, the one row that holds every player's cards.
--   payload        the hand in hundredths of a big blind, with no table name. Anyone who may open the copy can get this.
--   payload_exact  the same hand in cents, kept only when the poster asked for exact amounts.
--   seats          which account sat in which seat. Never sent: names are looked up when the copy is read,
--                  so renames, blocks and closed accounts apply, and outsiders get "Player N".
--   group_id, table_id, played_at  stay on the server: who may see names, and the wait before a link opens to outsiders.
--   standalone     true when the token was handed out by itself (a message or a link). A copy made only
--                  for a story stops opening when that story is gone.
CREATE TABLE hand_snapshot (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token         text NOT NULL UNIQUE,
  hand_id       uuid NOT NULL REFERENCES hand_record(id),
  owner_id      uuid NOT NULL REFERENCES app_user(id),
  group_id      uuid NOT NULL REFERENCES poker_group(id),
  table_id      uuid NOT NULL REFERENCES poker_table(id),
  played_at     timestamptz NOT NULL,
  amounts       text NOT NULL CHECK (amounts IN ('exact','bb')),
  hide_names    boolean NOT NULL DEFAULT false,
  payload       jsonb NOT NULL,
  payload_exact jsonb,
  seats         jsonb NOT NULL,
  version       integer NOT NULL DEFAULT 1,
  standalone    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  CHECK ((amounts = 'exact') = (payload_exact IS NOT NULL)),
  -- Exact amounts are only ever shown beside real names, so hiding names means big blinds.
  CHECK (NOT (hide_names AND amounts = 'exact'))
);
CREATE UNIQUE INDEX hand_snapshot_one ON hand_snapshot (hand_id, owner_id, amounts, hide_names) WHERE revoked_at IS NULL;
CREATE INDEX hand_snapshot_owner ON hand_snapshot (owner_id);

-- Stories of several kinds. Rows from before this file are hands for friends; their copies are
-- made from hand_share when the server next starts (snapshots.backfill).
ALTER TABLE story ALTER COLUMN share_token DROP NOT NULL;
ALTER TABLE story ADD COLUMN kind text NOT NULL DEFAULT 'hand' CHECK (kind IN ('hand','text','poll','recap','invite','live'));
ALTER TABLE story ADD COLUMN audience text NOT NULL DEFAULT 'friends' CHECK (audience IN ('friends','close','group'));
ALTER TABLE story ADD COLUMN audience_group_id uuid REFERENCES poker_group(id);
ALTER TABLE story ADD COLUMN snapshot_id uuid REFERENCES hand_snapshot(id);
ALTER TABLE story ADD COLUMN body jsonb NOT NULL DEFAULT '{}';
-- live: showing. hidden: reported by several people, waiting for review. removed: taken down by an administrator.
-- expired: its day is over (set by the sweep; every read checks expires_at itself).
ALTER TABLE story ADD COLUMN status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','hidden','removed','expired'));
-- Pinned to the poster's profile. A kept story does not expire.
ALTER TABLE story ADD COLUMN kept boolean NOT NULL DEFAULT false;
ALTER TABLE story ADD COLUMN removed_reason text;
ALTER TABLE story ADD CONSTRAINT story_group_audience CHECK ((audience = 'group') = (audience_group_id IS NOT NULL));
CREATE INDEX story_snapshot ON story (snapshot_id) WHERE snapshot_id IS NOT NULL;

CREATE TABLE close_friend (
  owner_id   uuid NOT NULL REFERENCES app_user(id),
  friend_id  uuid NOT NULL REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, friend_id),
  CHECK (owner_id <> friend_id)
);

CREATE TABLE story_view (
  story_id  uuid NOT NULL REFERENCES story(id) ON DELETE CASCADE,
  viewer_id uuid NOT NULL REFERENCES app_user(id),
  viewed_at timestamptz NOT NULL,
  PRIMARY KEY (story_id, viewer_id)
);
CREATE INDEX story_view_viewer ON story_view (viewer_id);

-- One reaction per person per story, from the same list as table reactions. Only the poster is shown them.
CREATE TABLE story_reaction (
  story_id   uuid NOT NULL REFERENCES story(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES app_user(id),
  emote      text NOT NULL,
  reacted_at timestamptz NOT NULL,
  PRIMARY KEY (story_id, user_id)
);

-- One vote per person per poll. The two options are in story.body.
CREATE TABLE poll_vote (
  story_id uuid NOT NULL REFERENCES story(id) ON DELETE CASCADE,
  voter_id uuid NOT NULL REFERENCES app_user(id),
  option   smallint NOT NULL CHECK (option IN (0, 1)),
  voted_at timestamptz NOT NULL,
  PRIMARY KEY (story_id, voter_id)
);

-- A reply to a story is an ordinary direct message that remembers which story it answers.
-- No foreign key: the message outlives the story and then reads "story ended".
ALTER TABLE chat_message ADD COLUMN story_id uuid;

-- Blocking hides two people from each other. Looked up from both sides.
CREATE TABLE user_block (
  blocker_id uuid NOT NULL REFERENCES app_user(id),
  blocked_id uuid NOT NULL REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX user_block_blocked ON user_block (blocked_id);

-- A report of a story, a message or a person. `content` is what the reporter saw, copied at the
-- time, so a decision can still be made after the thing itself is gone. Never holds cards.
CREATE TABLE report (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id     uuid NOT NULL REFERENCES app_user(id),
  target_kind     text NOT NULL CHECK (target_kind IN ('story','message','user')),
  target_id       uuid NOT NULL,
  subject_user_id uuid REFERENCES app_user(id),
  reason          text NOT NULL,
  note            text NOT NULL DEFAULT '',
  content         text NOT NULL DEFAULT '',
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','actioned')),
  action          text,
  decided_by      text,
  decided_at      timestamptz,
  created_at      timestamptz NOT NULL,
  UNIQUE (reporter_id, target_kind, target_id)
);
CREATE INDEX report_open ON report (target_kind, target_id) WHERE status = 'open';

-- When each person last read each conversation, for unread counts.
CREATE TABLE chat_read (
  user_id uuid NOT NULL REFERENCES app_user(id),
  channel text NOT NULL,
  read_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, channel)
);

-- Posting rights are separate from the account status that governs play and money:
-- muting someone from posting never touches their wallet.
ALTER TABLE app_user ADD COLUMN social_status text NOT NULL DEFAULT 'ok' CHECK (social_status IN ('ok','muted'));
-- When the player accepted the community rules. Null until they do.
ALTER TABLE app_user ADD COLUMN social_rules_at timestamptz;

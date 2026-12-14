-- A story: a hand a player chose to show their friends for a day. It points at
-- the player's share of that hand (hand_share), so a story shows exactly what a
-- shared hand shows and nothing more: the sharer's own cards and any cards shown
-- at the table.
CREATE TABLE story (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id),
  share_token text NOT NULL REFERENCES hand_share(token),
  caption     text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL,
  UNIQUE (user_id, share_token)
);
CREATE INDEX story_expires ON story (expires_at);
CREATE INDEX story_user ON story (user_id, expires_at);

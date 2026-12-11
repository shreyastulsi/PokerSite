-- An administrator can close a group. A closed group is hidden, cannot be joined
-- and cannot host tables. Members and history are kept so it can be reopened.
ALTER TABLE poker_group ADD COLUMN closed_at timestamptz;
ALTER TABLE poker_group ADD COLUMN closed_reason text;

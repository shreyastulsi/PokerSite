-- The avatar a player builds of themselves, as the short code the client draws
-- (one character per choice). Empty until they build one. The server keeps the
-- code as it is and only checks its shape.
ALTER TABLE app_user ADD COLUMN look text NOT NULL DEFAULT '';

-- Ghosts (Tools/leaderboard/ghost-store.js), for a database made before them.
-- Run once, before deploying the Worker that reads them:
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/ghosts.sql
-- Additive. A database made from the current schema.sql already has all of
-- this; there the ALTER (last) fails with "duplicate column" and changes nothing.
CREATE TABLE IF NOT EXISTS ghosts(
  id TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  course TEXT NOT NULL DEFAULT '',
  verdict TEXT NOT NULL,
  reasons TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL,
  bytes BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS ghosts_expires ON ghosts(expires);
CREATE TABLE IF NOT EXISTS ghost_limits(
  client TEXT NOT NULL, day TEXT NOT NULL,
  minute INTEGER NOT NULL, minute_count INTEGER NOT NULL, day_count INTEGER NOT NULL,
  PRIMARY KEY(client, day)
);
CREATE TABLE IF NOT EXISTS ghost_budget(day TEXT PRIMARY KEY, writes INTEGER NOT NULL);
ALTER TABLE scores ADD COLUMN ghost TEXT;

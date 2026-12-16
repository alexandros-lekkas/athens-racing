-- Ghosts (Tools/leaderboard/ghost-store.js), for a database made before them.
-- Before deploying the Worker that reads them (it falls back to the old board
-- without them, but shows no ghosts until both files have run):
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/ghosts.sql
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/ghosts-column.sql
-- This file only creates what is missing, so it is safe to run again.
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

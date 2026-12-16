-- Feel lane: the `assists` tag on scores (racing line, steering help, manual gearbox).
-- For databases created before the column existed; schema.sql already has it, so
-- do not run this against a fresh database made from schema.sql.
-- SQLite has no ADD COLUMN IF NOT EXISTS: a second run stops with "duplicate column
-- name: assists" and changes nothing, so it is safe to repeat. Until it runs, the
-- Worker serves the board without tags (worker.js probe).
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/assists.sql
ALTER TABLE scores ADD COLUMN assists TEXT NOT NULL DEFAULT '';

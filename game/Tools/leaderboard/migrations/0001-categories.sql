-- Leaderboard categories: boards for stages, the reverse course, the daily
-- challenge and drift points (Tools/leaderboard/worker.js, Categories).
-- Additive and idempotent: creates the `board` table and its indexes if they
-- are missing and changes nothing else (`scores` and every other table stay as
-- they are). The same statements close Tools/leaderboard/schema.sql, so a
-- fresh local database (`npm run serve`) has them already.
-- Apply to production once, before or after deploying the Worker (without the
-- table, category requests answer busy and the full-course board is unaffected),
-- from game/:
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/migrations/0001-categories.sql

-- One row per category, name and device class: that name's best on it.
CREATE TABLE IF NOT EXISTS board(
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL,        -- Tools/modes.js boardRules: stage-<id> | reverse | daily-YYYY-MM-DD | drift-<id>
  name TEXT NOT NULL,            -- as typed, trimmed (2 to 16 characters)
  name_key TEXT NOT NULL,        -- lower case, for one row per name
  device TEXT NOT NULL,          -- keyboard | pad | touch
  value INTEGER NOT NULL,        -- kind time: ms, lower is better; kind points: points, higher is better
  detail TEXT,                   -- optional JSON: [splits in ms] for time, {name: count} for points
  build TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL       -- unix ms
);
CREATE UNIQUE INDEX IF NOT EXISTS board_name_device ON board(category, name_key, device);
CREATE INDEX IF NOT EXISTS board_value ON board(category, value);

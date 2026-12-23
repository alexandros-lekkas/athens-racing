-- Leaderboard and anonymous performance telemetry for athensracing.com/play
-- (Cloudflare D1, Workers Free plan).
-- Apply: npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/schema.sql
-- The leaderboard stores the chosen name and the run only. No IP address is stored: `limits`
-- keys on a hash of the address with a salt that changes every UTC day and is
-- deleted the day after.
-- Existing databases (made before ghosts) need Tools/leaderboard/ghosts.sql
-- (safe to re-run) and ghosts-column.sql (once):
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/ghosts.sql
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/ghosts-column.sql
-- and (made before assist tags) Tools/leaderboard/assists.sql (once; in either order with
-- the ghost files). The Worker serves the board without whichever is missing.
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/assists.sql

-- One row per name and device class: that name's best time on it.
CREATE TABLE IF NOT EXISTS scores(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,            -- as typed, trimmed (2 to 16 characters)
  name_key TEXT NOT NULL,        -- lower case, for one row per name
  device TEXT NOT NULL,          -- keyboard | pad | touch
  ms INTEGER NOT NULL,           -- total time with penalties, milliseconds
  sectors TEXT NOT NULL,         -- JSON [s1, s2, s3] in ms, summing to ms
  build TEXT NOT NULL DEFAULT '',
  assists TEXT NOT NULL DEFAULT '', -- feel lane: comma list of line|steer|manual, '' unassisted (assists.sql migrates)
  created INTEGER NOT NULL,      -- unix ms
  ghost TEXT                     -- the run's ghost id (ghosts.id), if it sent one
);
CREATE UNIQUE INDEX IF NOT EXISTS scores_name_device ON scores(name_key, device);
CREATE INDEX IF NOT EXISTS scores_ms ON scores(ms);

-- Posts per client per UTC day, and in the current minute.
CREATE TABLE IF NOT EXISTS limits(
  client TEXT NOT NULL,          -- sha-256(daily salt + address), truncated
  day TEXT NOT NULL,             -- YYYY-MM-DD (UTC)
  minute INTEGER NOT NULL,       -- unix minute of the last post
  minute_count INTEGER NOT NULL,
  day_count INTEGER NOT NULL,
  PRIMARY KEY(client, day)
);

-- The salt for each day's client hashes; yesterday's is deleted.
CREATE TABLE IF NOT EXISTS salts(day TEXT PRIMARY KEY, salt TEXT NOT NULL);

-- Estimated D1 rows written by accepted posts per UTC day.
CREATE TABLE IF NOT EXISTS budget(day TEXT PRIMARY KEY, writes INTEGER NOT NULL);

-- ---- Anonymous performance telemetry (Tools/leaderboard/perf.js) ----
-- Additive: none of the tables above change. No user-agent string and no
-- address (not even hashed) is stored in these tables; rows go after 30 days.

-- One row per page load, upserted by at most 40 posts.
CREATE TABLE IF NOT EXISTS perf_sessions(
  id TEXT PRIMARY KEY,           -- random per page load; on the device only until the page is left, or the next visit if it was killed
  day TEXT NOT NULL,             -- YYYY-MM-DD (UTC) of the first post
  created INTEGER NOT NULL,      -- unix ms, first post
  updated INTEGER NOT NULL,      -- unix ms, last post
  receipt TEXT, timing TEXT,
  posts INTEGER NOT NULL,        -- 1 to 40
  build TEXT NOT NULL,           -- the page's build id
  route TEXT NOT NULL,           -- /play | /play/embed | other
  country TEXT NOT NULL,         -- Cloudflare's two-letter country, or ''
  device TEXT NOT NULL,          -- phone | tablet | desktop
  os TEXT NOT NULL,              -- windows | macos | ios | android | linux | chromeos | other
  browser TEXT NOT NULL,         -- chrome | edge | firefox | safari | samsung | opera | other
  browser_major INTEGER NOT NULL,
  gpu TEXT NOT NULL,             -- coarse graphics family
  cores INTEGER NOT NULL,
  memory REAL,                   -- navigator.deviceMemory bucket (GB), or null
  viewport_w INTEGER NOT NULL, viewport_h INTEGER NOT NULL,
  dpr REAL,
  tier TEXT NOT NULL,            -- quality tier at the last post
  tier_auto INTEGER,             -- 1 automatic, 0 chosen in Settings
  resolution TEXT NOT NULL,      -- the Resolution setting (auto, 720 ... native)
  render_w INTEGER NOT NULL, render_h INTEGER NOT NULL,   -- render buffer while driving
  input TEXT NOT NULL,           -- keyboard | gamepad | touch | ''
  title_ms INTEGER,              -- page start to the title (or countdown) shown
  first_frame_ms INTEGER,        -- page start to the first animation frame
  long_task_ms INTEGER,          -- long tasks before the title (Chrome only), or null
  fps_median REAL, fps_p5 REAL,  -- while driving; p5 is the 95th-percentile frame time as fps
  worst_ms INTEGER NOT NULL,     -- the longest frame while driving
  over_50ms INTEGER NOT NULL, over_250ms INTEGER NOT NULL, frames INTEGER NOT NULL,
  driven_s REAL NOT NULL,        -- seconds running and visible
  distance_m INTEGER NOT NULL,   -- furthest point reached along the course
  finished INTEGER NOT NULL,     -- 1 once a run reached the finish
  res_changes INTEGER NOT NULL,  -- dynamic-resolution steps
  tier_changes INTEGER NOT NULL,
  context_lost INTEGER NOT NULL, -- WebGL context losses
  errors INTEGER NOT NULL        -- page errors, rejections and console errors
);
CREATE INDEX IF NOT EXISTS perf_sessions_created ON perf_sessions(created);

-- Distinct errors: one row per category, numeric location, build and device class.
CREATE TABLE IF NOT EXISTS perf_errors(
  id INTEGER PRIMARY KEY,
  message TEXT NOT NULL,         -- allowlisted category
  at TEXT NOT NULL,              -- line and column only
  build TEXT NOT NULL,
  device TEXT NOT NULL,
  count INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS perf_errors_key ON perf_errors(message, at, build, device);

-- The number of rows in perf_errors (capped at 2,000), kept so no post counts them.
CREATE TABLE IF NOT EXISTS perf_meta(id INTEGER PRIMARY KEY CHECK(id=1), errors INTEGER NOT NULL);
INSERT OR IGNORE INTO perf_meta(id, errors) VALUES(1, 0);

-- Perf posts per client per UTC day (different daily-salted hash as `limits`).
CREATE TABLE IF NOT EXISTS perf_limits(
  client TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL,
  PRIMARY KEY(client, day)
);

-- Estimated D1 rows written by accepted perf posts per UTC day.
CREATE TABLE IF NOT EXISTS perf_budget(day TEXT PRIMARY KEY, writes INTEGER NOT NULL);

-- ---- Ghosts (Tools/leaderboard/ghost-store.js) ----
-- Run tapes for "race this ghost" links and the leaderboard. No address, user
-- agent or name is stored with a ghost; rows go after 30 days unless the top
-- list is showing them.
CREATE TABLE IF NOT EXISTS ghosts(
  id TEXT PRIMARY KEY,           -- 22-character random base64url id, made on the device
  created INTEGER NOT NULL,      -- unix ms
  expires INTEGER NOT NULL,      -- unix ms, created + 30 days
  ms INTEGER NOT NULL,           -- the run's official time (tape meta.ms)
  course TEXT NOT NULL DEFAULT '',
  verdict TEXT NOT NULL,         -- ok | suspect (ghost-store.js plausible)
  reasons TEXT NOT NULL DEFAULT '', -- comma-separated codes, e.g. speed,teleport
  size INTEGER NOT NULL,         -- bytes
  bytes BLOB NOT NULL            -- the tape (Tools/replay-tape.js)
);
CREATE INDEX IF NOT EXISTS ghosts_expires ON ghosts(expires);

-- Ghost uploads per client per UTC day and minute (its own daily-salted hash).
CREATE TABLE IF NOT EXISTS ghost_limits(
  client TEXT NOT NULL, day TEXT NOT NULL,
  minute INTEGER NOT NULL, minute_count INTEGER NOT NULL, day_count INTEGER NOT NULL,
  PRIMARY KEY(client, day)
);

-- Estimated D1 rows written by accepted ghost uploads per UTC day.
CREATE TABLE IF NOT EXISTS ghost_budget(day TEXT PRIMARY KEY, writes INTEGER NOT NULL);

-- ---- Leaderboard categories (Tools/leaderboard/worker.js, Categories) ----
-- Additive: none of the tables above change. Production gets these from
-- migrations/0001-categories.sql; keep the two in step.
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

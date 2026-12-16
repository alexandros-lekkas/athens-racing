-- The score's ghost id (Tools/leaderboard/ghost-store.js). Nullable, so
-- existing rows read NULL. SQLite has no ADD COLUMN IF NOT EXISTS: run this
-- once on a database made before it; a second run (or a database made from
-- the current schema.sql) only reports "duplicate column name: ghost".
ALTER TABLE scores ADD COLUMN ghost TEXT;

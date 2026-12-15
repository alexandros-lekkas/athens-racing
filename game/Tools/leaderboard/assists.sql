-- Feel lane: tag runs driven with an assist that may still post (racing line,
-- keyboard steering help, manual gearbox). Automatic braking never posts.
-- For installations created before the column existed (schema.sql has it):
--   npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/assists.sql
ALTER TABLE scores ADD COLUMN assists TEXT NOT NULL DEFAULT '';

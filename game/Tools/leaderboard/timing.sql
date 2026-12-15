-- For installations of the original perf_sessions schema only.
ALTER TABLE perf_sessions ADD COLUMN receipt TEXT;
ALTER TABLE perf_sessions ADD COLUMN timing TEXT;

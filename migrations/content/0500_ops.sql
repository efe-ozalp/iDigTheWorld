-- How the server is doing. No personal data, and safe to empty at any time. Written by server/ops.ts.

CREATE TABLE job_runs (
  name TEXT PRIMARY KEY,
  ran_at INTEGER NOT NULL,        -- the latest run
  ok INTEGER NOT NULL,
  ms INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE error_counts (
  day TEXT NOT NULL,
  route TEXT NOT NULL,            -- the pattern, for example /api/digs/:digId/surface
  code TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (day, route, code)
) WITHOUT ROWID;

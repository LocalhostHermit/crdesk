-- One row per install: the id it made, what it last reported, and the first and last day it
-- checked in (UTC, YYYY-MM-DD).
CREATE TABLE IF NOT EXISTS installs (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  os TEXT NOT NULL,
  arch TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS installs_last_seen ON installs (last_seen);

-- The crdesk versions GitHub confirmed as released; check-ins from any other version are refused.
CREATE TABLE IF NOT EXISTS versions (
  version TEXT PRIMARY KEY
);

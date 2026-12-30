CREATE TABLE IF NOT EXISTS meta_counters (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO meta_counters (key, value) VALUES ('total_checks', 0);

CREATE TABLE IF NOT EXISTS role_checks (
  normalized_role TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  last_verdict TEXT NOT NULL,
  last_open_roles INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recent_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  query TEXT NOT NULL,
  normalized_role TEXT NOT NULL,
  verdict TEXT NOT NULL,
  open_roles INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_role_checks_count ON role_checks (count DESC);
CREATE INDEX IF NOT EXISTS idx_recent_checks_id ON recent_checks (id DESC);

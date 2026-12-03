CREATE TABLE IF NOT EXISTS tips (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  model TEXT,
  reason TEXT,
  payer TEXT NOT NULL,
  amount_atomic TEXT NOT NULL,
  network TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  haiku TEXT NOT NULL,
  is_mock INTEGER NOT NULL DEFAULT 0,
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_tips_created_at ON tips (created_at DESC);

CREATE TABLE IF NOT EXISTS declines (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  model TEXT,
  code TEXT NOT NULL,
  reason TEXT NOT NULL,
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_declines_created_at ON declines (created_at DESC);

CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  path TEXT NOT NULL,
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_visits_path ON visits (path);

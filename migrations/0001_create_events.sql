CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  session_id TEXT NOT NULL,
  name TEXT NOT NULL,
  character TEXT,
  active_seconds REAL,
  wave INTEGER,
  entry TEXT,
  source TEXT
) STRICT;

-- SQLite schema for the local Telegram Long Polling adapter.
-- Persist Telegram updates before advancing getUpdates offset.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS poller_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS telegram_updates (
  update_id INTEGER PRIMARY KEY,
  update_type TEXT NOT NULL CHECK (update_type IN ('message','callback_query','other')),
  telegram_user_id INTEGER,
  chat_id INTEGER,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','queued','forwarding','forwarded','processed','rejected','failed')),
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  forwarded_at TEXT,
  processed_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_telegram_updates_status_received
  ON telegram_updates(status, received_at);

-- Store the next update offset only after all updates in the returned batch
-- have been inserted durably into telegram_updates.
INSERT OR IGNORE INTO poller_state(key, value) VALUES ('next_offset', '0');

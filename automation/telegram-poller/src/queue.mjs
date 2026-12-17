import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const INIT_SQL = `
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

INSERT OR IGNORE INTO poller_state(key, value) VALUES ('next_offset', '0');
`;

export function extractUpdateMeta(update) {
  if (update.message) {
    return {
      updateType: 'message',
      telegramUserId: update.message.from?.id ?? null,
      chatId: update.message.chat?.id ?? null
    };
  }
  if (update.callback_query) {
    return {
      updateType: 'callback_query',
      telegramUserId: update.callback_query.from?.id ?? null,
      chatId: update.callback_query.message?.chat?.id ?? null
    };
  }
  return { updateType: 'other', telegramUserId: null, chatId: null };
}

/**
 * Durable SQLite queue backing the Telegram Long Polling adapter.
 * Persists all updates before advancing next_offset.
 */
export class PollerQueue {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(INIT_SQL);

    this.stmtGetOffset = this.db.prepare("SELECT value FROM poller_state WHERE key = 'next_offset'");
    this.stmtSetOffset = this.db.prepare(
      "INSERT INTO poller_state(key, value, updated_at) VALUES ('next_offset', ?, CURRENT_TIMESTAMP) " +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP'
    );
    this.stmtInsertUpdate = this.db.prepare(
      'INSERT OR IGNORE INTO telegram_updates(update_id, update_type, telegram_user_id, chat_id, payload_json, status) ' +
      'VALUES (?, ?, ?, ?, ?, ?)'
    );
    this.stmtPendingForward = this.db.prepare(
      "SELECT update_id, update_type, telegram_user_id, chat_id, payload_json, attempt_count " +
      "FROM telegram_updates WHERE status IN ('queued', 'failed') ORDER BY update_id ASC LIMIT ?"
    );
    this.stmtMarkForwarded = this.db.prepare(
      "UPDATE telegram_updates SET status = 'forwarded', forwarded_at = CURRENT_TIMESTAMP, last_error = NULL WHERE update_id = ?"
    );
    this.stmtMarkFailed = this.db.prepare(
      "UPDATE telegram_updates SET status = 'failed', attempt_count = attempt_count + 1, last_error = ? WHERE update_id = ?"
    );
  }

  getNextOffset() {
    const row = this.stmtGetOffset.get();
    return row ? Number(row.value) : 0;
  }

  /**
   * Atomically persists a batch of Telegram updates and advances next_offset.
   */
  persistBatch(updates, allowedUserIds) {
    if (!Array.isArray(updates) || updates.length === 0) {
      return { inserted: 0, rejected: 0, nextOffset: this.getNextOffset() };
    }

    const allowSet = new Set(allowedUserIds.map((id) => Number(id)));
    let maxUpdateId = this.getNextOffset() - 1;
    let inserted = 0;
    let rejected = 0;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const update of updates) {
        if (typeof update?.update_id !== 'number') continue;
        if (update.update_id > maxUpdateId) {
          maxUpdateId = update.update_id;
        }
        const meta = extractUpdateMeta(update);
        const isAllowed = meta.telegramUserId !== null && allowSet.has(Number(meta.telegramUserId));
        const status = isAllowed ? 'queued' : 'rejected';

        const info = this.stmtInsertUpdate.run(
          update.update_id,
          meta.updateType,
          meta.telegramUserId,
          meta.chatId,
          JSON.stringify(update),
          status
        );
        if (info.changes > 0) {
          inserted += 1;
          if (!isAllowed) rejected += 1;
        }
      }

      const nextOffset = maxUpdateId + 1;
      this.stmtSetOffset.run(String(nextOffset));
      this.db.exec('COMMIT');
      return { inserted, rejected, nextOffset };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  getPendingForForward(limit = 20) {
    return this.stmtPendingForward.all(limit);
  }

  markForwarded(updateId) {
    this.stmtMarkForwarded.run(updateId);
  }

  markFailed(updateId, errorMessage) {
    this.stmtMarkFailed.run(String(errorMessage).slice(0, 500), updateId);
  }

  close() {
    this.db.close();
  }
}

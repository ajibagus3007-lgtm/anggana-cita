import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SQLITE_MEMORY_SCHEMA = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS structured_memories (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  category TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sensitivity TEXT NOT NULL,
  ai_eligible INTEGER NOT NULL,
  status TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sm_owner_status ON structured_memories(owner_id, status);

CREATE TABLE IF NOT EXISTS memory_audit_logs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  action_type TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  outcome TEXT NOT NULL,
  details_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

/**
 * Local persistent SQLite adapter for Structured Memory (survives backend restarts)
 * before Supabase Postgres migration is approved.
 */
export class SqliteMemoryAdapter {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SQLITE_MEMORY_SCHEMA);

    this.stmtUpsert = this.db.prepare(`
      INSERT INTO structured_memories (id, owner_id, category, key, value, source, created_at, updated_at, sensitivity, ai_eligible, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        category = excluded.category,
        key = excluded.key,
        value = excluded.value,
        updated_at = excluded.updated_at,
        sensitivity = excluded.sensitivity,
        ai_eligible = excluded.ai_eligible,
        status = excluded.status
    `);
    this.stmtGet = this.db.prepare('SELECT * FROM structured_memories WHERE id = ?');
    this.stmtListByOwner = this.db.prepare('SELECT * FROM structured_memories WHERE owner_id = ? ORDER BY updated_at DESC');
    this.stmtInsertAudit = this.db.prepare(`
      INSERT INTO memory_audit_logs (id, owner_id, actor_type, action_type, entity_type, entity_id, outcome, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  }

  _hydrate(row) {
    if (!row) return null;
    return {
      ...row,
      ai_eligible: Boolean(row.ai_eligible)
    };
  }

  saveStructuredMemory(record) {
    this.stmtUpsert.run(
      record.id,
      record.owner_id,
      record.category,
      record.key,
      record.value,
      record.source,
      record.created_at,
      record.updated_at,
      record.sensitivity,
      record.ai_eligible ? 1 : 0,
      record.status
    );
  }

  getStructuredMemory(id) {
    return this._hydrate(this.stmtGet.get(id));
  }

  listStructuredMemories(ownerId) {
    return this.stmtListByOwner.all(ownerId).map((r) => this._hydrate(r));
  }

  recordAudit({ ownerId, actorType, actionType, entityType = null, entityId = null, outcome, details = {} }) {
    this.stmtInsertAudit.run(
      crypto.randomUUID(),
      ownerId,
      actorType,
      actionType,
      entityType,
      entityId,
      outcome,
      JSON.stringify(details),
      new Date().toISOString()
    );
  }

  listAuditLogs(ownerId, limit = 30) {
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    return this.db
      .prepare('SELECT * FROM memory_audit_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(ownerId, safeLimit)
      .map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        actorType: r.actor_type,
        actionType: r.action_type,
        entityType: r.entity_type,
        entityId: r.entity_id,
        outcome: r.outcome,
        details: JSON.parse(r.details_json || '{}'),
        createdAt: r.created_at
      }));
  }

  close() {
    this.db.close();
  }
}

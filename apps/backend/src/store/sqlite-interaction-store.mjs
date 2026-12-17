import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { computePayloadHash } from '../security/crypto.mjs';
import { evaluateApprovalDecision } from '../security/approval-engine.mjs';

const SQLITE_INTERACTION_SCHEMA = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  agent_key TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conv_owner_chat ON conversations(owner_id, chat_id);
CREATE INDEX IF NOT EXISTS idx_conv_owner_updated ON conversations(owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  agent_key TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_msg_conv_created ON conversation_messages(conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS inbox_items (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  source TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  linked_task_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inbox_owner_status ON inbox_items(owner_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  risk_level TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  expires_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_approval_owner_status ON approval_requests(owner_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS approval_idempotency (
  idem_key TEXT PRIMARY KEY,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interaction_audit_logs (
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

CREATE INDEX IF NOT EXISTS idx_iaudit_owner_entity ON interaction_audit_logs(owner_id, entity_type, entity_id, created_at DESC);
`;

export const INBOX_STATUSES = ['new', 'ready', 'needs_fix', 'converted', 'archived'];
export const INBOX_CATEGORIES = ['task', 'idea', 'note', 'approval', 'general'];
export const INBOX_SOURCES = ['telegram', 'web', 'assistant', 'automation', 'manual'];
export const APPROVAL_RISK_LEVELS = ['low', 'medium', 'high', 'critical'];

export class InteractionValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 422;
  }
}

/**
 * Persistent SQLite store for Conversations, Messages, Universal Inbox,
 * Approval Requests, and Interaction Audit Logs on data/anggana-local.sqlite.
 */
export class SqliteInteractionStore {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SQLITE_INTERACTION_SCHEMA);
  }

  close() {
    this.db.close();
  }

  recordAudit({ ownerId, actorType = 'user', actionType, entityType = null, entityId = null, outcome = 'ok', details = {} }) {
    this.db.prepare(`
      INSERT INTO interaction_audit_logs (id, owner_id, actor_type, action_type, entity_type, entity_id, outcome, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      ownerId,
      actorType,
      actionType,
      entityType,
      entityId,
      outcome,
      JSON.stringify(details || {}),
      new Date().toISOString()
    );
  }

  listAuditLogs(ownerId, { entityType = null, entityId = null, limit = 30 } = {}) {
    let sql = 'SELECT * FROM interaction_audit_logs WHERE owner_id = ?';
    const params = [ownerId];
    if (entityType) {
      sql += ' AND entity_type = ?';
      params.push(entityType);
    }
    if (entityId) {
      sql += ' AND entity_id = ?';
      params.push(entityId);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(Math.min(Math.max(Number(limit) || 30, 1), 100));
    return this.db.prepare(sql).all(...params).map((r) => ({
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

  // ==================== CONVERSATIONS & MESSAGES ====================

  _hydrateConversation(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      chatId: row.chat_id,
      agentKey: row.agent_key,
      title: row.title,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  _hydrateMessage(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      conversationId: row.conversation_id,
      role: row.role,
      content: row.content,
      agentKey: row.agent_key,
      metadata: JSON.parse(row.metadata_json || '{}'),
      createdAt: row.created_at
    };
  }

  getOrCreateConversation({ ownerId, chatId, agentKey = 'anggana', title = null }) {
    const chatKey = String(chatId);
    const existing = this.db
      .prepare('SELECT * FROM conversations WHERE owner_id = ? AND chat_id = ? AND status = ? ORDER BY updated_at DESC LIMIT 1')
      .get(ownerId, chatKey, 'active');
    if (existing) return this._hydrateConversation(existing);

    const now = new Date().toISOString();
    const conv = {
      id: randomUUID(),
      owner_id: ownerId,
      chat_id: chatKey,
      agent_key: agentKey,
      title: title || (chatKey === 'web-home' ? 'Quick Chat Home' : `Percakapan ${chatKey}`),
      status: 'active',
      created_at: now,
      updated_at: now
    };
    this.db.prepare(`
      INSERT INTO conversations (id, owner_id, chat_id, agent_key, title, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(conv.id, conv.owner_id, conv.chat_id, conv.agent_key, conv.title, conv.status, conv.created_at, conv.updated_at);
    return this._hydrateConversation(conv);
  }

  createConversation({ ownerId, title = 'Percakapan Baru', agentKey = 'anggana' }) {
    const cleanTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : 'Percakapan Baru';
    const now = new Date().toISOString();
    const id = randomUUID();
    const chatId = `web:${id}`;
    this.db.prepare(`
      INSERT INTO conversations (id, owner_id, chat_id, agent_key, title, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(id, ownerId, chatId, agentKey, cleanTitle, now, now);
    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'conversation.create',
      entityType: 'conversation',
      entityId: id,
      outcome: 'ok',
      details: { title: cleanTitle }
    });
    return this.getConversation(ownerId, id);
  }

  getConversation(ownerId, conversationId) {
    const row = this.db
      .prepare('SELECT * FROM conversations WHERE id = ? AND owner_id = ?')
      .get(conversationId, ownerId);
    return this._hydrateConversation(row);
  }

  listConversations(ownerId, { limit = 30 } = {}) {
    const rows = this.db
      .prepare('SELECT * FROM conversations WHERE owner_id = ? ORDER BY updated_at DESC LIMIT ?')
      .all(ownerId, Math.min(Math.max(Number(limit) || 30, 1), 100));
    return rows.map((r) => {
      const countRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM conversation_messages WHERE conversation_id = ?')
        .get(r.id);
      return {
        ...this._hydrateConversation(r),
        messageCount: Number(countRow?.cnt ?? 0)
      };
    });
  }

  appendMessage({ ownerId, conversationId, role, content, agentKey = 'anggana', metadata = {} }) {
    const now = new Date().toISOString();
    const msg = {
      id: randomUUID(),
      owner_id: ownerId,
      conversation_id: conversationId,
      role,
      content,
      agent_key: agentKey,
      metadata_json: JSON.stringify(metadata || {}),
      created_at: now
    };
    this.db.prepare(`
      INSERT INTO conversation_messages (id, owner_id, conversation_id, role, content, agent_key, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(msg.id, msg.owner_id, msg.conversation_id, msg.role, msg.content, msg.agent_key, msg.metadata_json, msg.created_at);

    this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND owner_id = ?')
      .run(now, conversationId, ownerId);

    return this._hydrateMessage(msg);
  }

  listMessages(conversationId, limit = 50, ownerId = null) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const rows = ownerId
      ? this.db
          .prepare('SELECT * FROM (SELECT * FROM conversation_messages WHERE conversation_id = ? AND owner_id = ? ORDER BY created_at DESC LIMIT ?) ORDER BY created_at ASC')
          .all(conversationId, ownerId, safeLimit)
      : this.db
          .prepare('SELECT * FROM (SELECT * FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?) ORDER BY created_at ASC')
          .all(conversationId, safeLimit);
    return rows.map((r) => this._hydrateMessage(r));
  }

  // ==================== UNIVERSAL INBOX ====================

  _hydrateInbox(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      title: row.title,
      body: row.body,
      source: row.source,
      category: row.category,
      status: row.status,
      linkedTaskId: row.linked_task_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  listInboxItems(ownerId, { status, category, q, limit = 30, offset = 0 } = {}) {
    let where = 'WHERE owner_id = ?';
    const params = [ownerId];
    if (status) {
      where += ' AND status = ?';
      params.push(status);
    }
    if (category) {
      where += ' AND category = ?';
      params.push(category);
    }
    if (q && String(q).trim()) {
      const needle = `%${String(q).trim().toLowerCase()}%`;
      where += " AND (LOWER(title) LIKE ? OR LOWER(COALESCE(body, '')) LIKE ?)";
      params.push(needle, needle);
    }
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const safeOffset = Math.max(Number(offset) || 0, 0);
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS cnt FROM inbox_items ${where}`).get(...params)?.cnt ?? 0);
    const rows = this.db
      .prepare(`SELECT * FROM inbox_items ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
      .all(...params, safeLimit, safeOffset);
    return {
      data: rows.map((r) => this._hydrateInbox(r)),
      meta: { total, limit: safeLimit, offset: safeOffset }
    };
  }

  getInboxItem(ownerId, itemId) {
    const row = this.db
      .prepare('SELECT * FROM inbox_items WHERE id = ? AND owner_id = ?')
      .get(itemId, ownerId);
    return this._hydrateInbox(row);
  }

  createInboxItem(ownerId, input, { actorType = 'user' } = {}) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) throw new InteractionValidationError('Inbox item title is required.');
    const source = input.source || 'web';
    const category = input.category || 'general';
    const status = input.status || 'new';
    if (!INBOX_SOURCES.includes(source)) throw new InteractionValidationError(`Invalid source '${source}'.`);
    if (!INBOX_CATEGORIES.includes(category)) throw new InteractionValidationError(`Invalid category '${category}'.`);
    if (!['new', 'ready', 'needs_fix'].includes(status)) {
      throw new InteractionValidationError(`Initial inbox status must be new, ready, or needs_fix.`);
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO inbox_items (id, owner_id, title, body, source, category, status, linked_task_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(id, ownerId, title, input.body ? String(input.body).trim() : null, source, category, status, now, now);

    this.recordAudit({
      ownerId,
      actorType,
      actionType: 'inbox.create',
      entityType: 'inbox_item',
      entityId: id,
      outcome: 'ok',
      details: { source, category, status }
    });
    return this.getInboxItem(ownerId, id);
  }

  patchInboxItem(ownerId, itemId, patch) {
    const existing = this.getInboxItem(ownerId, itemId);
    if (!existing) return null;

    const title = patch.title !== undefined ? String(patch.title).trim() : existing.title;
    if (!title) throw new InteractionValidationError('Inbox item title cannot be empty.');
    const body = patch.body !== undefined ? (patch.body ? String(patch.body).trim() : null) : existing.body;
    const category = patch.category ?? existing.category;
    const status = patch.status ?? existing.status;

    if (!INBOX_CATEGORIES.includes(category)) throw new InteractionValidationError(`Invalid category '${category}'.`);
    if (!INBOX_STATUSES.includes(status)) throw new InteractionValidationError(`Invalid status '${status}'.`);

    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE inbox_items
      SET title = ?, body = ?, category = ?, status = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(title, body, category, status, now, itemId, ownerId);

    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'inbox.update',
      entityType: 'inbox_item',
      entityId: itemId,
      outcome: 'ok',
      details: { prevStatus: existing.status, nextStatus: status, category }
    });
    return this.getInboxItem(ownerId, itemId);
  }

  markInboxConverted(ownerId, itemId, taskId) {
    const existing = this.getInboxItem(ownerId, itemId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE inbox_items
      SET status = 'converted', linked_task_id = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(taskId, now, itemId, ownerId);

    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'inbox.convert_to_task',
      entityType: 'inbox_item',
      entityId: itemId,
      outcome: 'ok',
      details: { taskId }
    });
    return this.getInboxItem(ownerId, itemId);
  }

  // ==================== APPROVAL ENGINE (SQLITE) ====================

  _hydrateApproval(row) {
    if (!row) return null;
    const payload = JSON.parse(row.payload_json || '{}');
    const hashValid = computePayloadHash(payload) === row.payload_hash;
    const isExpired = Boolean(row.expires_at && new Date(row.expires_at).getTime() <= Date.now());
    return {
      id: row.id,
      ownerId: row.owner_id,
      actionType: row.action_type,
      riskLevel: row.risk_level,
      status: row.status,
      payload,
      payloadHash: row.payload_hash,
      hashValid,
      isExpired,
      expiresAt: row.expires_at,
      decidedBy: row.decided_by,
      decidedAt: row.decided_at,
      rejectionReason: row.rejection_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  seedApproval({ id = randomUUID(), ownerId, actionType, riskLevel = 'high', payload = {}, expiresAt = null }) {
    if (!ownerId) throw new InteractionValidationError('ownerId is required.');
    if (!actionType || typeof actionType !== 'string') {
      throw new InteractionValidationError('actionType is required.');
    }
    if (!APPROVAL_RISK_LEVELS.includes(riskLevel)) {
      throw new InteractionValidationError(`Invalid riskLevel '${riskLevel}'.`);
    }
    const now = new Date().toISOString();
    const safePayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const payloadHash = computePayloadHash(safePayload);

    this.db.prepare(`
      INSERT INTO approval_requests (
        id, owner_id, action_type, risk_level, status, payload_json, payload_hash,
        expires_at, decided_by, decided_at, rejection_reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, NULL, NULL, NULL, ?, ?)
    `).run(id, ownerId, actionType.trim(), riskLevel, JSON.stringify(safePayload), payloadHash, expiresAt, now, now);

    this.recordAudit({
      ownerId,
      actorType: 'system',
      actionType: 'approval.create',
      entityType: 'approval_request',
      entityId: id,
      outcome: 'pending',
      details: { actionType, riskLevel, payloadHash }
    });
    return this.getApproval(ownerId, id);
  }

  listApprovals(ownerId, status = undefined) {
    const rows = status
      ? this.db.prepare('SELECT * FROM approval_requests WHERE owner_id = ? AND status = ? ORDER BY created_at DESC').all(ownerId, status)
      : this.db.prepare('SELECT * FROM approval_requests WHERE owner_id = ? ORDER BY created_at DESC').all(ownerId);
    return rows.map((r) => this._hydrateApproval(r));
  }

  getApproval(ownerId, approvalId) {
    const row = this.db
      .prepare('SELECT * FROM approval_requests WHERE id = ? AND owner_id = ?')
      .get(approvalId, ownerId);
    return this._hydrateApproval(row);
  }

  decideApproval({ ownerId, approvalId, decision, reason = null, idempotencyKey, actorType = 'user' }) {
    const idemKey = `approval:${ownerId}:${approvalId}:${idempotencyKey}`;
    const cached = this.db.prepare('SELECT result_json FROM approval_idempotency WHERE idem_key = ?').get(idemKey);
    if (cached) {
      return { replay: true, result: JSON.parse(cached.result_json) };
    }

    const row = this.db.prepare('SELECT * FROM approval_requests WHERE id = ?').get(approvalId);
    const approval = row ? this._hydrateApproval(row) : null;

    const { updatedApproval, result } = evaluateApprovalDecision({
      approval,
      actorId: ownerId,
      decision,
      reason
    });

    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE approval_requests
      SET status = ?, decided_by = ?, decided_at = ?, rejection_reason = ?, updated_at = ?
      WHERE id = ? AND owner_id = ? AND status = 'pending'
    `).run(
      updatedApproval.status,
      updatedApproval.decidedBy,
      updatedApproval.decidedAt,
      updatedApproval.rejectionReason,
      now,
      approvalId,
      ownerId
    );

    this.db.prepare(`
      INSERT OR REPLACE INTO approval_idempotency (idem_key, result_json, created_at)
      VALUES (?, ?, ?)
    `).run(idemKey, JSON.stringify(result), now);

    this.recordAudit({
      ownerId,
      actorType,
      actionType: `approval.${decision}`,
      entityType: 'approval_request',
      entityId: approvalId,
      outcome: result.status,
      details: { reason: reason ?? null, payloadHash: updatedApproval.payloadHash }
    });

    return { replay: false, result };
  }
}

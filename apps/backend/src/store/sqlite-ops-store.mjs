import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { computePayloadHash } from '../security/crypto.mjs';

const SQLITE_OPS_SCHEMA = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  all_day INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'local',
  external_event_id TEXT,
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cal_owner_start ON calendar_events(owner_id, start_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cal_owner_idem ON calendar_events(owner_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  title TEXT NOT NULL,
  message TEXT,
  remind_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  recurrence TEXT NOT NULL DEFAULT 'none',
  status TEXT NOT NULL DEFAULT 'scheduled',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_attempt_at TEXT,
  delivered_at TEXT,
  snoozed_until TEXT,
  dedup_key TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rem_owner_status ON reminders(owner_id, status, remind_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rem_dedup ON reminders(owner_id, dedup_key);

CREATE TABLE IF NOT EXISTS automation_workflows (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  workflow_key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  risk_level TEXT NOT NULL DEFAULT 'low',
  enabled INTEGER NOT NULL DEFAULT 0,
  n8n_workflow_id TEXT,
  source TEXT NOT NULL DEFAULT 'n8n_local',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wf_owner_key ON automation_workflows(owner_id, workflow_key);

CREATE TABLE IF NOT EXISTS automation_executions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  workflow_id TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  status TEXT NOT NULL,
  approval_request_id TEXT,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  max_retries INTEGER NOT NULL DEFAULT 2,
  parent_execution_id TEXT,
  input_json TEXT NOT NULL DEFAULT '{}',
  output_json TEXT,
  error_message TEXT,
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_exec_owner_wf ON automation_executions(owner_id, workflow_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ops_audit_logs (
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

CREATE INDEX IF NOT EXISTS idx_ops_audit_owner ON ops_audit_logs(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS system_records (
  record_key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_error_logs (
  id TEXT PRIMARY KEY,
  component TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  job_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  claimed_by TEXT,
  lease_expires_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  idempotency_key TEXT,
  result_json TEXT,
  error_message TEXT,
  notified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ajob_status ON automation_jobs(status, created_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ajob_owner_idem ON automation_jobs(owner_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_attempt_at TEXT NOT NULL,
  claimed_by TEXT,
  lease_expires_at TEXT,
  delivered_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idem ON notification_outbox(owner_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_outbox_ready ON notification_outbox(status, next_attempt_at ASC);

CREATE TABLE IF NOT EXISTS automation_job_callbacks (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_fingerprint TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_job_cb_idem ON automation_job_callbacks(job_id, idempotency_key);
`;

export class OpsValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 422;
  }
}

export class SqliteOpsStore {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SQLITE_OPS_SCHEMA);
    // Safe additive column check for existing automation_jobs tables
    const cols = this.db.prepare('PRAGMA table_info(automation_jobs)').all().map((c) => c.name);
    if (!cols.includes('notified_at')) {
      this.db.exec('ALTER TABLE automation_jobs ADD COLUMN notified_at TEXT');
    }
  }

  close() {
    this.db.close();
  }

  recordAudit({ ownerId, actorType = 'user', actionType, entityType = null, entityId = null, outcome = 'ok', details = {} }) {
    this.db.prepare(`
      INSERT INTO ops_audit_logs (id, owner_id, actor_type, action_type, entity_type, entity_id, outcome, details_json, created_at)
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
    let sql = 'SELECT * FROM ops_audit_logs WHERE owner_id = ?';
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

  // ==================== CALENDAR EVENTS ====================

  _hydrateEvent(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      title: row.title,
      description: row.description,
      startAt: row.start_at,
      endAt: row.end_at,
      timezone: row.timezone,
      allDay: Boolean(row.all_day),
      source: row.source,
      externalEventId: row.external_event_id,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  listCalendarEvents(ownerId, { from = null, to = null } = {}) {
    let sql = "SELECT * FROM calendar_events WHERE owner_id = ? AND status != 'cancelled'";
    const params = [ownerId];
    if (from) {
      sql += ' AND end_at >= ?';
      params.push(from);
    }
    if (to) {
      sql += ' AND start_at <= ?';
      params.push(to);
    }
    sql += ' ORDER BY start_at ASC';
    return this.db.prepare(sql).all(...params).map((r) => this._hydrateEvent(r));
  }

  getCalendarEvent(ownerId, eventId) {
    return this._hydrateEvent(
      this.db.prepare('SELECT * FROM calendar_events WHERE id = ? AND owner_id = ?').get(eventId, ownerId)
    );
  }

  createCalendarEvent(ownerId, input, { idempotencyKey = null } = {}) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) throw new OpsValidationError('Event title is required.');
    const startAt = input.startAt ? new Date(input.startAt) : null;
    const endAt = input.endAt ? new Date(input.endAt) : null;
    if (!startAt || Number.isNaN(startAt.getTime())) throw new OpsValidationError('Valid startAt ISO date is required.');
    if (!endAt || Number.isNaN(endAt.getTime())) throw new OpsValidationError('Valid endAt ISO date is required.');
    if (endAt.getTime() < startAt.getTime()) throw new OpsValidationError('endAt must be >= startAt.');

    if (idempotencyKey) {
      const existing = this.db
        .prepare('SELECT * FROM calendar_events WHERE owner_id = ? AND idempotency_key = ?')
        .get(ownerId, idempotencyKey);
      if (existing) return { duplicate: true, event: this._hydrateEvent(existing) };
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO calendar_events (
        id, owner_id, title, description, start_at, end_at, timezone, all_day,
        source, external_event_id, idempotency_key, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)
    `).run(
      id,
      ownerId,
      title,
      input.description ? String(input.description).trim() : null,
      startAt.toISOString(),
      endAt.toISOString(),
      input.timezone || 'Asia/Jakarta',
      input.allDay ? 1 : 0,
      input.source || 'local',
      input.externalEventId || null,
      idempotencyKey || null,
      now,
      now
    );

    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'calendar.create',
      entityType: 'calendar_event',
      entityId: id,
      outcome: 'ok',
      details: { title, startAt: startAt.toISOString() }
    });
    return { duplicate: false, event: this.getCalendarEvent(ownerId, id) };
  }

  patchCalendarEvent(ownerId, eventId, patch) {
    const existing = this.getCalendarEvent(ownerId, eventId);
    if (!existing) return null;
    const title = patch.title !== undefined ? String(patch.title).trim() : existing.title;
    if (!title) throw new OpsValidationError('Event title cannot be empty.');
    const startAt = patch.startAt ? new Date(patch.startAt) : new Date(existing.startAt);
    const endAt = patch.endAt ? new Date(patch.endAt) : new Date(existing.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt < startAt) {
      throw new OpsValidationError('Invalid event date range.');
    }
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE calendar_events
      SET title = ?, description = ?, start_at = ?, end_at = ?, all_day = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      title,
      patch.description !== undefined ? (patch.description ? String(patch.description).trim() : null) : existing.description,
      startAt.toISOString(),
      endAt.toISOString(),
      patch.allDay !== undefined ? (patch.allDay ? 1 : 0) : (existing.allDay ? 1 : 0),
      now,
      eventId,
      ownerId
    );
    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'calendar.update',
      entityType: 'calendar_event',
      entityId: eventId,
      outcome: 'ok'
    });
    return this.getCalendarEvent(ownerId, eventId);
  }

  deleteCalendarEvent(ownerId, eventId) {
    const existing = this.getCalendarEvent(ownerId, eventId);
    if (!existing) return false;
    this.db.prepare('DELETE FROM calendar_events WHERE id = ? AND owner_id = ?').run(eventId, ownerId);
    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'calendar.delete',
      entityType: 'calendar_event',
      entityId: eventId,
      outcome: 'ok',
      details: { title: existing.title }
    });
    return true;
  }

  // ==================== REMINDERS ====================

  _hydrateReminder(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      targetType: row.target_type,
      targetId: row.target_id,
      title: row.title,
      message: row.message,
      remindAt: row.remind_at,
      timezone: row.timezone,
      recurrence: row.recurrence,
      status: row.status,
      attemptCount: row.attempt_count,
      maxAttempts: row.max_attempts,
      lastAttemptAt: row.last_attempt_at,
      deliveredAt: row.delivered_at,
      snoozedUntil: row.snoozed_until,
      dedupKey: row.dedup_key,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  listReminders(ownerId, { status = null } = {}) {
    const rows = status
      ? this.db.prepare('SELECT * FROM reminders WHERE owner_id = ? AND status = ? ORDER BY remind_at ASC').all(ownerId, status)
      : this.db.prepare('SELECT * FROM reminders WHERE owner_id = ? ORDER BY remind_at ASC').all(ownerId);
    return rows.map((r) => this._hydrateReminder(r));
  }

  getReminder(ownerId, reminderId) {
    return this._hydrateReminder(
      this.db.prepare('SELECT * FROM reminders WHERE id = ? AND owner_id = ?').get(reminderId, ownerId)
    );
  }

  createReminder(ownerId, input) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) throw new OpsValidationError('Reminder title is required.');
    const remindDate = input.remindAt ? new Date(input.remindAt) : null;
    if (!remindDate || Number.isNaN(remindDate.getTime())) {
      throw new OpsValidationError('Valid remindAt ISO timestamp is required.');
    }
    const targetType = ['task', 'event', 'custom'].includes(input.targetType) ? input.targetType : 'custom';
    const recurrence = ['none', 'daily', 'weekly'].includes(input.recurrence) ? input.recurrence : 'none';
    const dedupKey = input.dedupKey || `${targetType}:${input.targetId || title.toLowerCase()}:${remindDate.toISOString()}`;

    const existing = this.db.prepare('SELECT * FROM reminders WHERE owner_id = ? AND dedup_key = ?').get(ownerId, dedupKey);
    if (existing) {
      return { duplicate: true, reminder: this._hydrateReminder(existing) };
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO reminders (
        id, owner_id, target_type, target_id, title, message, remind_at, timezone,
        recurrence, status, attempt_count, max_attempts, dedup_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Asia/Jakarta', ?, 'scheduled', 0, 3, ?, ?, ?)
    `).run(
      id,
      ownerId,
      targetType,
      input.targetId || null,
      title,
      input.message ? String(input.message).trim() : null,
      remindDate.toISOString(),
      recurrence,
      dedupKey,
      now,
      now
    );

    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'reminder.create',
      entityType: 'reminder',
      entityId: id,
      outcome: 'ok',
      details: { remindAt: remindDate.toISOString(), recurrence }
    });
    return { duplicate: false, reminder: this.getReminder(ownerId, id) };
  }

  listDueReminders(nowIso = new Date().toISOString()) {
    const rows = this.db.prepare(`
      SELECT * FROM reminders
      WHERE (status = 'scheduled' AND remind_at <= ?)
         OR (status = 'snoozed' AND snoozed_until IS NOT NULL AND snoozed_until <= ?)
      ORDER BY remind_at ASC
    `).all(nowIso, nowIso);
    return rows.map((r) => this._hydrateReminder(r));
  }

  markReminderSent(ownerId, reminderId, deliveredAt = new Date().toISOString()) {
    this.db.prepare(`
      UPDATE reminders
      SET status = 'sent', delivered_at = ?, last_attempt_at = ?, attempt_count = attempt_count + 1, last_error = NULL, updated_at = ?
      WHERE id = ? AND owner_id = ? AND status != 'sent'
    `).run(deliveredAt, deliveredAt, deliveredAt, reminderId, ownerId);
    this.recordAudit({
      ownerId,
      actorType: 'system',
      actionType: 'reminder.deliver',
      entityType: 'reminder',
      entityId: reminderId,
      outcome: 'sent'
    });
    return this.getReminder(ownerId, reminderId);
  }

  markReminderAttemptFailed(ownerId, reminderId, errorMsg) {
    const rem = this.getReminder(ownerId, reminderId);
    if (!rem) return null;
    const nextAttempts = rem.attemptCount + 1;
    const nextStatus = nextAttempts >= rem.maxAttempts ? 'failed' : rem.status;
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE reminders
      SET attempt_count = ?, last_attempt_at = ?, status = ?, last_error = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(nextAttempts, now, nextStatus, String(errorMsg || 'Delivery failed').slice(0, 300), now, reminderId, ownerId);
    return this.getReminder(ownerId, reminderId);
  }

  snoozeReminder(ownerId, reminderId, minutes = 15) {
    const rem = this.getReminder(ownerId, reminderId);
    if (!rem) return null;
    const mins = Math.min(Math.max(Number(minutes) || 15, 1), 1440);
    const until = new Date(Date.now() + mins * 60_000).toISOString();
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE reminders SET status = 'snoozed', snoozed_until = ?, updated_at = ? WHERE id = ? AND owner_id = ?
    `).run(until, now, reminderId, ownerId);
    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'reminder.snooze',
      entityType: 'reminder',
      entityId: reminderId,
      outcome: 'ok',
      details: { minutes: mins, snoozedUntil: until }
    });
    return this.getReminder(ownerId, reminderId);
  }

  dismissReminder(ownerId, reminderId) {
    const rem = this.getReminder(ownerId, reminderId);
    if (!rem) return null;
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE reminders SET status = 'dismissed', updated_at = ? WHERE id = ? AND owner_id = ?
    `).run(now, reminderId, ownerId);
    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'reminder.dismiss',
      entityType: 'reminder',
      entityId: reminderId,
      outcome: 'ok'
    });
    return this.getReminder(ownerId, reminderId);
  }

  // ==================== AUTOMATION WORKFLOWS & EXECUTIONS ====================

  _hydrateWorkflow(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      workflowKey: row.workflow_key,
      name: row.name,
      description: row.description,
      riskLevel: row.risk_level,
      enabled: Boolean(row.enabled),
      n8nWorkflowId: row.n8n_workflow_id,
      source: row.source,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  _hydrateExecution(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      workflowId: row.workflow_id,
      triggerType: row.trigger_type,
      status: row.status,
      approvalRequestId: row.approval_request_id,
      attemptNumber: row.attempt_number,
      maxRetries: row.max_retries,
      parentExecutionId: row.parent_execution_id,
      input: JSON.parse(row.input_json || '{}'),
      output: row.output_json ? JSON.parse(row.output_json) : null,
      errorMessage: row.error_message,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      createdAt: row.created_at
    };
  }

  ensureWorkflowRegistered(ownerId, wf) {
    const existing = this.db
      .prepare('SELECT * FROM automation_workflows WHERE owner_id = ? AND workflow_key = ?')
      .get(ownerId, wf.workflowKey);
    if (existing) return this._hydrateWorkflow(existing);
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO automation_workflows (id, owner_id, workflow_key, name, description, risk_level, enabled, n8n_workflow_id, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      ownerId,
      wf.workflowKey,
      wf.name,
      wf.description || null,
      wf.riskLevel || 'low',
      wf.enabled ? 1 : 0,
      wf.n8nWorkflowId || null,
      wf.source || 'n8n_local',
      now,
      now
    );
    return this._hydrateWorkflow(this.db.prepare('SELECT * FROM automation_workflows WHERE id = ?').get(id));
  }

  listWorkflows(ownerId) {
    return this.db
      .prepare('SELECT * FROM automation_workflows WHERE owner_id = ? ORDER BY name ASC')
      .all(ownerId)
      .map((r) => {
        const wf = this._hydrateWorkflow(r);
        const lastExec = this.db
          .prepare('SELECT * FROM automation_executions WHERE workflow_id = ? AND owner_id = ? ORDER BY created_at DESC LIMIT 1')
          .get(wf.id, ownerId);
        return { ...wf, lastExecution: this._hydrateExecution(lastExec) };
      });
  }

  getWorkflow(ownerId, workflowId) {
    return this._hydrateWorkflow(
      this.db.prepare('SELECT * FROM automation_workflows WHERE id = ? AND owner_id = ?').get(workflowId, ownerId)
    );
  }

  setWorkflowEnabled(ownerId, workflowId, enabled) {
    const existing = this.getWorkflow(ownerId, workflowId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.prepare('UPDATE automation_workflows SET enabled = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
      .run(enabled ? 1 : 0, now, workflowId, ownerId);
    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: enabled ? 'automation.enable' : 'automation.disable',
      entityType: 'automation_workflow',
      entityId: workflowId,
      outcome: 'ok',
      details: { workflowKey: existing.workflowKey }
    });
    return this.getWorkflow(ownerId, workflowId);
  }

  createExecution(ownerId, { workflowId, triggerType = 'manual', status = 'succeeded', approvalRequestId = null, attemptNumber = 1, maxRetries = 2, parentExecutionId = null, input = {}, output = null, errorMessage = null }) {
    const now = new Date().toISOString();
    const id = randomUUID();
    const finished = ['succeeded', 'failed'].includes(status) ? now : null;
    this.db.prepare(`
      INSERT INTO automation_executions (
        id, owner_id, workflow_id, trigger_type, status, approval_request_id,
        attempt_number, max_retries, parent_execution_id, input_json, output_json,
        error_message, started_at, finished_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      ownerId,
      workflowId,
      triggerType,
      status,
      approvalRequestId,
      attemptNumber,
      maxRetries,
      parentExecutionId,
      JSON.stringify(input || {}),
      output ? JSON.stringify(output) : null,
      errorMessage,
      now,
      finished,
      now
    );
    this.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: `automation.${triggerType}`,
      entityType: 'automation_execution',
      entityId: id,
      outcome: status,
      details: { workflowId, attemptNumber, approvalRequestId }
    });
    return this.getExecution(ownerId, id);
  }

  getExecution(ownerId, executionId) {
    return this._hydrateExecution(
      this.db.prepare('SELECT * FROM automation_executions WHERE id = ? AND owner_id = ?').get(executionId, ownerId)
    );
  }

  listExecutions(ownerId, { workflowId = null, status = null, limit = 30 } = {}) {
    let sql = 'SELECT * FROM automation_executions WHERE owner_id = ?';
    const params = [ownerId];
    if (workflowId) {
      sql += ' AND workflow_id = ?';
      params.push(workflowId);
    }
    if (status) {
      sql += ' AND status = ?';
      params.push(status);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(Math.min(Math.max(Number(limit) || 30, 1), 100));
    return this.db.prepare(sql).all(...params).map((r) => this._hydrateExecution(r));
  }

  // ==================== SYSTEM RECORDS & ERROR HISTORY ====================

  setSystemRecord(key, value) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO system_records (record_key, value_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(record_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(key, JSON.stringify(value), now);
  }

  getSystemRecord(key) {
    const row = this.db.prepare('SELECT * FROM system_records WHERE record_key = ?').get(key);
    if (!row) return null;
    return { ...JSON.parse(row.value_json), updatedAt: row.updated_at };
  }

  recordSystemError(component, severity, message) {
    this.db.prepare(`
      INSERT INTO system_error_logs (id, component, severity, message, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(randomUUID(), component, severity, String(message || '').slice(0, 400), new Date().toISOString());
  }

  listSystemErrors(limit = 20) {
    return this.db
      .prepare('SELECT * FROM system_error_logs ORDER BY created_at DESC LIMIT ?')
      .all(Math.min(Math.max(Number(limit) || 20, 1), 50));
  }

  // ==================== DURABLE AUTOMATION JOBS (LEASE, RETRY, RECONCILE) ====================

  _hydrateJob(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      jobType: row.job_type,
      payload: JSON.parse(row.payload_json || '{}'),
      status: row.status,
      claimedBy: row.claimed_by,
      leaseExpiresAt: row.lease_expires_at,
      attemptCount: row.attempt_count,
      maxAttempts: row.max_attempts,
      idempotencyKey: row.idempotency_key,
      result: row.result_json ? JSON.parse(row.result_json) : null,
      errorMessage: row.error_message,
      notifiedAt: row.notified_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  markJobNotified(jobId, notifiedAt = new Date().toISOString()) {
    const res = this.db
      .prepare('UPDATE automation_jobs SET notified_at = ?, updated_at = ? WHERE id = ? AND notified_at IS NULL')
      .run(notifiedAt, notifiedAt, jobId);
    return res.changes === 1;
  }

  enqueueAutomationJob({ ownerId, jobType, payload = {}, maxAttempts = 3, idempotencyKey = null }) {
    if (!ownerId || !jobType) throw new OpsValidationError('ownerId and jobType are required.');
    if (idempotencyKey) {
      const existing = this.db
        .prepare('SELECT * FROM automation_jobs WHERE owner_id = ? AND idempotency_key = ?')
        .get(ownerId, idempotencyKey);
      if (existing) return { duplicate: true, job: this._hydrateJob(existing) };
    }
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO automation_jobs (
        id, owner_id, job_type, payload_json, status, claimed_by, lease_expires_at,
        attempt_count, max_attempts, idempotency_key, result_json, error_message, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'pending', NULL, NULL, 0, ?, ?, NULL, NULL, ?, ?)
    `).run(id, ownerId, String(jobType).trim(), JSON.stringify(payload || {}), Math.max(1, Number(maxAttempts) || 3), idempotencyKey, now, now);

    this.recordAudit({
      ownerId,
      actorType: 'system',
      actionType: 'job.enqueue',
      entityType: 'automation_job',
      entityId: id,
      outcome: 'pending',
      details: { jobType, idempotencyKey }
    });
    return { duplicate: false, job: this.getAutomationJob(id) };
  }

  getAutomationJob(jobId) {
    return this._hydrateJob(this.db.prepare('SELECT * FROM automation_jobs WHERE id = ?').get(jobId));
  }

  listAutomationJobs(ownerId, { status = null, limit = 30 } = {}) {
    let sql = 'SELECT * FROM automation_jobs WHERE owner_id = ?';
    const params = [ownerId];
    if (status) {
      sql += ' AND status = ?';
      params.push(status);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(Math.min(Math.max(Number(limit) || 30, 1), 100));
    return this.db.prepare(sql).all(...params).map((r) => this._hydrateJob(r));
  }

  reconcileExpiredLeases(now = new Date()) {
    const nowIso = now.toISOString();
    const expired = this.db
      .prepare("SELECT * FROM automation_jobs WHERE status = 'claimed' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?")
      .all(nowIso);

    let requeued = 0;
    let failed = 0;
    for (const row of expired) {
      if (row.attempt_count < row.max_attempts) {
        this.db.prepare(`
          UPDATE automation_jobs
          SET status = 'pending', claimed_by = NULL, lease_expires_at = NULL,
              error_message = 'Lease expired; requeued by reconciliation', updated_at = ?
          WHERE id = ? AND status = 'claimed'
        `).run(nowIso, row.id);
        requeued += 1;
      } else {
        this.db.prepare(`
          UPDATE automation_jobs
          SET status = 'failed', claimed_by = NULL, lease_expires_at = NULL,
              error_message = 'Lease expired; max attempts exhausted', updated_at = ?
          WHERE id = ? AND status = 'claimed'
        `).run(nowIso, row.id);
        failed += 1;
      }
    }
    return { checked: expired.length, requeued, failed };
  }

  claimAutomationJobs({ workerId, limit = 1, jobTypes = null, leaseSeconds = 120, now = new Date() }) {
    const safeLimit = Math.min(Math.max(Number(limit) || 1, 1), 10);
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + Math.max(10, Number(leaseSeconds) || 120) * 1000).toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.reconcileExpiredLeases(now);

      let sql = "SELECT * FROM automation_jobs WHERE status = 'pending'";
      const params = [];
      if (Array.isArray(jobTypes) && jobTypes.length > 0) {
        sql += ` AND job_type IN (${jobTypes.map(() => '?').join(', ')})`;
        params.push(...jobTypes);
      }
      sql += ' ORDER BY created_at ASC LIMIT ?';
      params.push(safeLimit);

      const candidates = this.db.prepare(sql).all(...params);
      const claimed = [];

      for (const row of candidates) {
        const res = this.db.prepare(`
          UPDATE automation_jobs
          SET status = 'claimed', claimed_by = ?, lease_expires_at = ?, attempt_count = attempt_count + 1, updated_at = ?
          WHERE id = ? AND status = 'pending'
        `).run(workerId, leaseExpiresAt, nowIso, row.id);

        if (res.changes === 1) {
          claimed.push(this.getAutomationJob(row.id));
        }
      }
      this.db.exec('COMMIT');
      return claimed;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  completeAutomationJob(jobId, { workerId = null, status, result = null, errorMessage = null, retryable = true, idempotencyKey = null, outboxEvent = null }) {
    const existing = this.getAutomationJob(jobId);
    if (!existing) return null;

    const fingerprint = computePayloadHash({
      workerId: workerId || null,
      status,
      result: result ?? null,
      errorMessage: errorMessage ?? null,
      retryable: Boolean(retryable)
    });

    if (idempotencyKey) {
      const cb = this.db
        .prepare('SELECT * FROM automation_job_callbacks WHERE job_id = ? AND idempotency_key = ?')
        .get(jobId, idempotencyKey);
      if (cb) {
        if (cb.payload_fingerprint !== fingerprint) {
          return { conflict: true, code: 'CALLBACK_PAYLOAD_MISMATCH', statusCode: 409, job: existing };
        }
        return { conflict: false, duplicate: true, statusCode: cb.response_status, job: JSON.parse(cb.response_json) };
      }
    }

    if (workerId && existing.claimedBy && existing.claimedBy !== workerId) {
      return { conflict: true, code: 'LEASE_OWNERSHIP_MISMATCH', statusCode: 409, job: existing };
    }
    if (existing.status === 'succeeded' && !idempotencyKey) {
      return { conflict: false, duplicate: true, statusCode: 200, job: existing };
    }
    if (existing.status !== 'claimed') {
      return { conflict: true, code: 'JOB_NOT_CLAIMED', statusCode: 409, job: existing };
    }

    const now = new Date().toISOString();
    let finalStatus = status;
    let nextClaimedBy = existing.claimedBy;
    let nextLease = existing.leaseExpiresAt;

    if (status === 'failed' && retryable && existing.attemptCount < existing.maxAttempts) {
      finalStatus = 'pending';
      nextClaimedBy = null;
      nextLease = null;
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`
        UPDATE automation_jobs
        SET status = ?, claimed_by = ?, lease_expires_at = ?, result_json = ?, error_message = ?, updated_at = ?
        WHERE id = ?
      `).run(
        finalStatus,
        nextClaimedBy,
        nextLease,
        result ? JSON.stringify(result) : null,
        errorMessage ? String(errorMessage).slice(0, 400) : null,
        now,
        jobId
      );

      let outboxRecord = null;
      if (finalStatus === 'succeeded' && outboxEvent && outboxEvent.idempotencyKey) {
        const outboxId = randomUUID();
        const ins = this.db.prepare(`
          INSERT OR IGNORE INTO notification_outbox (
            id, owner_id, event_type, idempotency_key, payload_json, status,
            attempt_count, max_attempts, next_attempt_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)
        `).run(
          outboxId,
          existing.ownerId,
          outboxEvent.eventType || 'telegram_notification',
          outboxEvent.idempotencyKey,
          JSON.stringify(outboxEvent.payload || {}),
          Math.max(1, Number(outboxEvent.maxAttempts) || 5),
          now,
          now,
          now
        );
        if (ins.changes === 1) {
          outboxRecord = this.getOutboxNotification(outboxId);
        } else {
          outboxRecord = this._hydrateOutbox(
            this.db.prepare('SELECT * FROM notification_outbox WHERE owner_id = ? AND idempotency_key = ?')
              .get(existing.ownerId, outboxEvent.idempotencyKey)
          );
        }
      }

      const updatedJob = this.getAutomationJob(jobId);
      const responsePayload = outboxRecord ? { ...updatedJob, outbox: outboxRecord } : updatedJob;

      if (idempotencyKey) {
        this.db.prepare(`
          INSERT INTO automation_job_callbacks (id, job_id, idempotency_key, payload_fingerprint, response_status, response_json, created_at)
          VALUES (?, ?, ?, ?, 200, ?, ?)
        `).run(randomUUID(), jobId, idempotencyKey, fingerprint, JSON.stringify(responsePayload), now);
      }

      this.recordAudit({
        ownerId: existing.ownerId,
        actorType: 'service',
        actionType: `job.${finalStatus}`,
        entityType: 'automation_job',
        entityId: jobId,
        outcome: finalStatus,
        details: { workerId, attemptCount: existing.attemptCount, outboxId: outboxRecord?.id || null }
      });

      this.db.exec('COMMIT');
      return { conflict: false, duplicate: false, statusCode: 200, job: responsePayload };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ==================== TRANSACTIONAL NOTIFICATION OUTBOX ====================

  _hydrateOutbox(row) {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      eventType: row.event_type,
      idempotencyKey: row.idempotency_key,
      payload: JSON.parse(row.payload_json || '{}'),
      status: row.status,
      attemptCount: row.attempt_count,
      maxAttempts: row.max_attempts,
      nextAttemptAt: row.next_attempt_at,
      claimedBy: row.claimed_by,
      leaseExpiresAt: row.lease_expires_at,
      deliveredAt: row.delivered_at,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  getOutboxNotification(outboxId) {
    return this._hydrateOutbox(
      this.db.prepare('SELECT * FROM notification_outbox WHERE id = ?').get(outboxId)
    );
  }

  enqueueOutboxNotification({ ownerId, eventType = 'telegram_notification', idempotencyKey, payload = {}, maxAttempts = 5 }) {
    if (!ownerId || !idempotencyKey) throw new OpsValidationError('ownerId and idempotencyKey are required.');
    const existing = this.db
      .prepare('SELECT * FROM notification_outbox WHERE owner_id = ? AND idempotency_key = ?')
      .get(ownerId, idempotencyKey);
    if (existing) return { duplicate: true, outbox: this._hydrateOutbox(existing) };

    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO notification_outbox (
        id, owner_id, event_type, idempotency_key, payload_json, status,
        attempt_count, max_attempts, next_attempt_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)
    `).run(id, ownerId, eventType, idempotencyKey, JSON.stringify(payload || {}), Math.max(1, Number(maxAttempts) || 5), now, now, now);

    this.recordAudit({
      ownerId,
      actorType: 'system',
      actionType: 'outbox.enqueue',
      entityType: 'notification_outbox',
      entityId: id,
      outcome: 'pending',
      details: { eventType, idempotencyKey }
    });
    return { duplicate: false, outbox: this.getOutboxNotification(id) };
  }

  reconcileOutboxLeases(now = new Date()) {
    const nowIso = now.toISOString();
    const expired = this.db
      .prepare("SELECT * FROM notification_outbox WHERE status = 'claimed' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?")
      .all(nowIso);

    let requeued = 0;
    let failed = 0;
    for (const row of expired) {
      if (row.attempt_count < row.max_attempts) {
        this.db.prepare(`
          UPDATE notification_outbox
          SET status = 'pending', claimed_by = NULL, lease_expires_at = NULL, next_attempt_at = ?,
              last_error = 'Lease expired; requeued by reconciliation', updated_at = ?
          WHERE id = ? AND status = 'claimed'
        `).run(nowIso, nowIso, row.id);
        requeued += 1;
      } else {
        this.db.prepare(`
          UPDATE notification_outbox
          SET status = 'failed', claimed_by = NULL, lease_expires_at = NULL,
              last_error = 'Lease expired; max attempts exhausted', updated_at = ?
          WHERE id = ? AND status = 'claimed'
        `).run(nowIso, row.id);
        failed += 1;
      }
    }
    return { checked: expired.length, requeued, failed };
  }

  claimOutboxNotifications({ workerId, limit = 1, leaseSeconds = 60, now = new Date() }) {
    const safeLimit = Math.min(Math.max(Number(limit) || 1, 1), 10);
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + Math.max(10, Number(leaseSeconds) || 60) * 1000).toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.reconcileOutboxLeases(now);
      const candidates = this.db
        .prepare("SELECT * FROM notification_outbox WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY created_at ASC LIMIT ?")
        .all(nowIso, safeLimit);

      const claimed = [];
      for (const row of candidates) {
        const res = this.db.prepare(`
          UPDATE notification_outbox
          SET status = 'claimed', claimed_by = ?, lease_expires_at = ?, attempt_count = attempt_count + 1, updated_at = ?
          WHERE id = ? AND status = 'pending'
        `).run(workerId, leaseExpiresAt, nowIso, row.id);
        if (res.changes === 1) claimed.push(this.getOutboxNotification(row.id));
      }
      this.db.exec('COMMIT');
      return claimed;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  completeOutboxNotification(outboxId, { workerId, now = new Date() }) {
    const existing = this.getOutboxNotification(outboxId);
    if (!existing) return null;
    if (existing.status === 'delivered') return { conflict: false, duplicate: true, outbox: existing };
    if (existing.claimedBy !== workerId) return { conflict: true, code: 'LEASE_OWNERSHIP_MISMATCH', outbox: existing };
    if (existing.status !== 'claimed') return { conflict: true, code: 'OUTBOX_NOT_CLAIMED', outbox: existing };

    const nowIso = now.toISOString();
    this.db.prepare(`
      UPDATE notification_outbox
      SET status = 'delivered', delivered_at = ?, claimed_by = NULL, lease_expires_at = NULL, last_error = NULL, updated_at = ?
      WHERE id = ? AND status = 'claimed'
    `).run(nowIso, nowIso, outboxId);

    this.recordAudit({
      ownerId: existing.ownerId,
      actorType: 'service',
      actionType: 'outbox.delivered',
      entityType: 'notification_outbox',
      entityId: outboxId,
      outcome: 'delivered',
      details: { workerId, attemptCount: existing.attemptCount }
    });
    return { conflict: false, duplicate: false, outbox: this.getOutboxNotification(outboxId) };
  }

  failOutboxNotification(outboxId, { workerId, errorMessage = 'Delivery failed', retryable = true, now = new Date() }) {
    const existing = this.getOutboxNotification(outboxId);
    if (!existing) return null;
    if (existing.status === 'delivered') return { conflict: true, code: 'ALREADY_DELIVERED', outbox: existing };
    if (existing.claimedBy !== workerId) return { conflict: true, code: 'LEASE_OWNERSHIP_MISMATCH', outbox: existing };
    if (existing.status !== 'claimed') return { conflict: true, code: 'OUTBOX_NOT_CLAIMED', outbox: existing };

    const nowIso = now.toISOString();
    const canRetry = Boolean(retryable && existing.attemptCount < existing.maxAttempts);
    const backoffSec = Math.min(30 * (2 ** Math.max(0, existing.attemptCount - 1)), 900);
    const nextAttemptAt = canRetry ? new Date(now.getTime() + backoffSec * 1000).toISOString() : existing.nextAttemptAt;
    const nextStatus = canRetry ? 'pending' : 'failed';

    this.db.prepare(`
      UPDATE notification_outbox
      SET status = ?, claimed_by = NULL, lease_expires_at = NULL, next_attempt_at = ?, last_error = ?, updated_at = ?
      WHERE id = ? AND status = 'claimed'
    `).run(nextStatus, nextAttemptAt, String(errorMessage).slice(0, 400), nowIso, outboxId);

    this.recordAudit({
      ownerId: existing.ownerId,
      actorType: 'service',
      actionType: `outbox.${nextStatus}`,
      entityType: 'notification_outbox',
      entityId: outboxId,
      outcome: nextStatus,
      details: { workerId, attemptCount: existing.attemptCount, canRetry }
    });
    return { conflict: false, outbox: this.getOutboxNotification(outboxId) };
  }
}

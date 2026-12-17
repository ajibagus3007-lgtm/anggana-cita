import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const TASK_SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed','archived')),
  target_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_owner_status ON projects(owner_id, status);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','blocked','done','cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  due_at TEXT,
  completed_at TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  idempotency_key TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_owner_status_due ON tasks(owner_id, status, due_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_owner_idem ON tasks(owner_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS task_audit_logs (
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

CREATE TABLE IF NOT EXISTS project_milestones (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  due_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_milestones_project ON project_milestones(owner_id, project_id);
`;

export const VALID_TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'];
export const VALID_TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const VALID_PROJECT_STATUSES = ['active', 'paused', 'completed', 'archived'];
export const VALID_MILESTONE_STATUSES = ['pending', 'in_progress', 'completed'];

export class TaskValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 422;
  }
}

function hydrateProject(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    description: row.description ?? null,
    status: row.status,
    targetDate: row.target_date ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function hydrateMilestone(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    title: row.title,
    description: row.description ?? null,
    dueAt: row.due_at ?? null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function hydrateTask(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id ?? null,
    title: row.title,
    description: row.description ?? null,
    status: row.status,
    priority: row.priority,
    dueAt: row.due_at ?? null,
    completedAt: row.completed_at ?? null,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * Persistent SQLite store for Projects and Tasks inside existing data/anggana-local.sqlite.
 * Non-destructive: uses CREATE TABLE IF NOT EXISTS alongside structured_memories.
 */
export class SqliteTaskProjectStore {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(TASK_SCHEMA_SQL);
  }

  recordAudit({ ownerId, actorType = 'user', actionType, entityType, entityId = null, outcome = 'ok', details = {} }) {
    this.db.prepare(
      'INSERT INTO task_audit_logs (id, owner_id, actor_type, action_type, entity_type, entity_id, outcome, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(randomUUID(), ownerId, actorType, actionType, entityType, entityId, outcome, JSON.stringify(details), new Date().toISOString());
  }

  listAuditLogs(ownerId) {
    return this.db.prepare('SELECT * FROM task_audit_logs WHERE owner_id = ? ORDER BY created_at DESC').all(ownerId);
  }

  computeProjectProgress(ownerId, projectId) {
    const row = this.db.prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done_count
       FROM tasks
       WHERE owner_id = ? AND project_id = ? AND deleted_at IS NULL AND status != 'cancelled'`
    ).get(ownerId, projectId);
    const totalTasks = Number(row?.total ?? 0);
    const doneTasks = Number(row?.done_count ?? 0);
    if (totalTasks === 0) {
      return { totalTasks: 0, doneTasks: 0, percentage: null, hasTasks: false };
    }
    return {
      totalTasks,
      doneTasks,
      percentage: Math.round((doneTasks / totalTasks) * 100),
      hasTasks: true
    };
  }

  listProjects(ownerId, status, { q = '', limit = 50, offset = 0 } = {}) {
    const clauses = ['owner_id = ?'];
    const params = [ownerId];
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    if (q && String(q).trim()) {
      const pattern = `%${String(q).trim().toLowerCase()}%`;
      clauses.push("(LOWER(name) LIKE ? OR LOWER(COALESCE(description, '')) LIKE ?)");
      params.push(pattern, pattern);
    }
    const where = clauses.join(' AND ');
    const countRow = this.db.prepare(`SELECT count(*) AS total FROM projects WHERE ${where}`).get(...params);
    const total = Number(countRow?.total ?? 0);
    const safeLimit = Math.min(Math.max(1, Number(limit || 50)), 100);
    const safeOffset = Math.max(0, Number(offset || 0));

    const rows = this.db.prepare(
      `SELECT * FROM projects WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).all(...params, safeLimit, safeOffset);

    const data = rows.map((r) => {
      const p = hydrateProject(r);
      const mCount = this.db.prepare('SELECT count(*) AS cnt FROM project_milestones WHERE owner_id = ? AND project_id = ?').get(ownerId, p.id);
      return {
        ...p,
        progress: this.computeProjectProgress(ownerId, p.id),
        milestoneCount: Number(mCount?.cnt ?? 0)
      };
    });
    return { data, meta: { total, limit: safeLimit, offset: safeOffset } };
  }

  getProject(ownerId, projectId) {
    const p = hydrateProject(this.db.prepare('SELECT * FROM projects WHERE id = ? AND owner_id = ?').get(projectId, ownerId));
    if (!p) return null;
    return {
      ...p,
      progress: this.computeProjectProgress(ownerId, p.id)
    };
  }

  getProjectDetail(ownerId, projectId) {
    const project = this.getProject(ownerId, projectId);
    if (!project) return null;
    const milestones = this.listMilestones(ownerId, projectId);
    const linkedTasks = this.listTasks(ownerId, { projectId, limit: 100, offset: 0 }).data;
    return {
      ...project,
      milestones,
      linkedTasks
    };
  }

  archiveProject(ownerId, projectId) {
    const existing = this.getProject(ownerId, projectId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run('archived', now, projectId, ownerId);
    this.recordAudit({ ownerId, actionType: 'project.archive', entityType: 'project', entityId: projectId, details: { name: existing.name } });
    return this.getProject(ownerId, projectId);
  }

  listMilestones(ownerId, projectId) {
    return this.db.prepare(
      'SELECT * FROM project_milestones WHERE owner_id = ? AND project_id = ? ORDER BY COALESCE(due_at, \'9999-12-31\') ASC, created_at ASC'
    ).all(ownerId, projectId).map(hydrateMilestone);
  }

  createMilestone(ownerId, projectId, input) {
    const project = this.getProject(ownerId, projectId);
    if (!project) return null;
    const title = typeof input?.title === 'string' ? input.title.trim() : '';
    if (!title || title.length > 160) {
      throw new TaskValidationError('Milestone title must be 1-160 characters.');
    }
    const status = input.status || 'pending';
    if (!VALID_MILESTONE_STATUSES.includes(status)) {
      throw new TaskValidationError('Invalid milestone status.');
    }
    if (input.dueAt !== undefined && input.dueAt !== null && Number.isNaN(Date.parse(input.dueAt))) {
      throw new TaskValidationError('Invalid milestone dueAt date.');
    }
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(
      'INSERT INTO project_milestones (id, owner_id, project_id, title, description, due_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, ownerId, projectId, title, input.description ?? null, input.dueAt ?? null, status, now, now);
    this.recordAudit({ ownerId, actionType: 'milestone.create', entityType: 'milestone', entityId: id, details: { projectId, title } });
    return hydrateMilestone(this.db.prepare('SELECT * FROM project_milestones WHERE id = ? AND owner_id = ?').get(id, ownerId));
  }

  patchMilestone(ownerId, milestoneId, patch) {
    const existing = hydrateMilestone(this.db.prepare('SELECT * FROM project_milestones WHERE id = ? AND owner_id = ?').get(milestoneId, ownerId));
    if (!existing) return null;
    const nextTitle = patch.title !== undefined ? String(patch.title).trim() : existing.title;
    if (!nextTitle || nextTitle.length > 160) {
      throw new TaskValidationError('Milestone title must be 1-160 characters.');
    }
    const nextStatus = patch.status ?? existing.status;
    if (!VALID_MILESTONE_STATUSES.includes(nextStatus)) {
      throw new TaskValidationError('Invalid milestone status.');
    }
    if (patch.dueAt !== undefined && patch.dueAt !== null && Number.isNaN(Date.parse(patch.dueAt))) {
      throw new TaskValidationError('Invalid milestone dueAt date.');
    }
    const now = new Date().toISOString();
    this.db.prepare(
      'UPDATE project_milestones SET title = ?, description = ?, due_at = ?, status = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(
      nextTitle,
      patch.description !== undefined ? patch.description : existing.description,
      patch.dueAt !== undefined ? patch.dueAt : existing.dueAt,
      nextStatus,
      now,
      milestoneId,
      ownerId
    );
    this.recordAudit({ ownerId, actionType: 'milestone.update', entityType: 'milestone', entityId: milestoneId, details: { status: nextStatus } });
    return hydrateMilestone(this.db.prepare('SELECT * FROM project_milestones WHERE id = ? AND owner_id = ?').get(milestoneId, ownerId));
  }

  deleteMilestone(ownerId, milestoneId) {
    const existing = hydrateMilestone(this.db.prepare('SELECT * FROM project_milestones WHERE id = ? AND owner_id = ?').get(milestoneId, ownerId));
    if (!existing) return false;
    this.db.prepare('DELETE FROM project_milestones WHERE id = ? AND owner_id = ?').run(milestoneId, ownerId);
    this.recordAudit({ ownerId, actionType: 'milestone.delete', entityType: 'milestone', entityId: milestoneId, details: { title: existing.title } });
    return true;
  }

  createProject(ownerId, input) {
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 120) {
      throw new TaskValidationError('Project name must be 1-120 characters.');
    }
    const status = input.status || 'active';
    if (!VALID_PROJECT_STATUSES.includes(status)) {
      throw new TaskValidationError('Invalid project status.');
    }
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(
      'INSERT INTO projects (id, owner_id, name, description, status, target_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, ownerId, name, input.description ?? null, status, input.targetDate ?? null, now, now);

    this.recordAudit({ ownerId, actionType: 'project.create', entityType: 'project', entityId: id, details: { name } });
    return this.getProject(ownerId, id);
  }

  patchProject(ownerId, projectId, patch) {
    const existing = this.getProject(ownerId, projectId);
    if (!existing) return null;
    const nextName = patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (!nextName || nextName.length > 120) {
      throw new TaskValidationError('Project name must be 1-120 characters.');
    }
    const nextStatus = patch.status ?? existing.status;
    if (!VALID_PROJECT_STATUSES.includes(nextStatus)) {
      throw new TaskValidationError('Invalid project status.');
    }
    const now = new Date().toISOString();
    this.db.prepare(
      'UPDATE projects SET name = ?, description = ?, status = ?, target_date = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(
      nextName,
      patch.description !== undefined ? patch.description : existing.description,
      nextStatus,
      patch.targetDate !== undefined ? patch.targetDate : existing.targetDate,
      now,
      projectId,
      ownerId
    );
    this.recordAudit({ ownerId, actionType: 'project.update', entityType: 'project', entityId: projectId, details: { status: nextStatus } });
    return this.getProject(ownerId, projectId);
  }

  listTasks(ownerId, { status, priority, projectId, dueBefore, q, overdue, limit = 50, offset = 0 } = {}) {
    const clauses = ['owner_id = ?', 'deleted_at IS NULL'];
    const params = [ownerId];

    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    if (priority) {
      clauses.push('priority = ?');
      params.push(priority);
    }
    if (projectId) {
      clauses.push('project_id = ?');
      params.push(projectId);
    }
    if (dueBefore) {
      clauses.push('due_at IS NOT NULL AND due_at <= ?');
      params.push(dueBefore);
    }
    if (overdue === true || overdue === 'true') {
      clauses.push("due_at IS NOT NULL AND due_at < ? AND status NOT IN ('done','cancelled')");
      params.push(new Date().toISOString());
    }
    if (q && String(q).trim()) {
      const pattern = `%${String(q).trim().toLowerCase()}%`;
      clauses.push('(LOWER(title) LIKE ? OR LOWER(COALESCE(description, \'\')) LIKE ?)');
      params.push(pattern, pattern);
    }

    const where = clauses.join(' AND ');
    const countRow = this.db.prepare(`SELECT count(*) AS total FROM tasks WHERE ${where}`).get(...params);
    const total = Number(countRow?.total ?? 0);

    const safeLimit = Math.min(Math.max(1, Number(limit || 50)), 100);
    const safeOffset = Math.max(0, Number(offset || 0));

    const rows = this.db.prepare(
      `SELECT * FROM tasks WHERE ${where}
       ORDER BY
         CASE status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 WHEN 'blocked' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
         CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
         COALESCE(due_at, '9999-12-31') ASC,
         created_at DESC
       LIMIT ? OFFSET ?`
    ).all(...params, safeLimit, safeOffset);

    return {
      data: rows.map(hydrateTask),
      meta: { total, limit: safeLimit, offset: safeOffset }
    };
  }

  getTask(ownerId, taskId) {
    return hydrateTask(
      this.db.prepare('SELECT * FROM tasks WHERE id = ? AND owner_id = ? AND deleted_at IS NULL').get(taskId, ownerId)
    );
  }

  createTask(ownerId, input, { idempotencyKey = null, actorType = 'user' } = {}) {
    const title = typeof input?.title === 'string' ? input.title.trim() : '';
    if (!title || title.length > 180) {
      throw new TaskValidationError('Task title must be 1-180 characters.');
    }
    const priority = input.priority || 'medium';
    if (!VALID_TASK_PRIORITIES.includes(priority)) {
      throw new TaskValidationError('Invalid task priority.');
    }
    const status = input.status || 'todo';
    if (!VALID_TASK_STATUSES.includes(status)) {
      throw new TaskValidationError('Invalid task status.');
    }
    if (input.dueAt !== undefined && input.dueAt !== null && Number.isNaN(Date.parse(input.dueAt))) {
      throw new TaskValidationError('Invalid dueAt ISO date.');
    }
    if (input.projectId) {
      const proj = this.getProject(ownerId, input.projectId);
      if (!proj) throw new TaskValidationError('Referenced projectId not found for this owner.');
    }

    if (idempotencyKey) {
      const existing = this.db.prepare(
        'SELECT * FROM tasks WHERE owner_id = ? AND idempotency_key = ? AND deleted_at IS NULL'
      ).get(ownerId, idempotencyKey);
      if (existing) {
        return { duplicate: true, task: hydrateTask(existing) };
      }
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    const completedAt = status === 'done' ? now : null;
    this.db.prepare(
      `INSERT INTO tasks (id, owner_id, project_id, title, description, status, priority, due_at, completed_at, source, idempotency_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ownerId,
      input.projectId ?? null,
      title,
      input.description ?? null,
      status,
      priority,
      input.dueAt ?? null,
      completedAt,
      input.source || 'manual',
      idempotencyKey,
      now,
      now
    );

    this.recordAudit({ ownerId, actorType, actionType: 'task.create', entityType: 'task', entityId: id, details: { title, priority } });
    return { duplicate: false, task: this.getTask(ownerId, id) };
  }

  patchTask(ownerId, taskId, patch) {
    const existing = this.getTask(ownerId, taskId);
    if (!existing) return null;

    const nextTitle = patch.title !== undefined ? String(patch.title).trim() : existing.title;
    if (!nextTitle || nextTitle.length > 180) {
      throw new TaskValidationError('Task title must be 1-180 characters.');
    }
    const nextStatus = patch.status ?? existing.status;
    if (!VALID_TASK_STATUSES.includes(nextStatus)) {
      throw new TaskValidationError('Invalid task status.');
    }
    const nextPriority = patch.priority ?? existing.priority;
    if (!VALID_TASK_PRIORITIES.includes(nextPriority)) {
      throw new TaskValidationError('Invalid task priority.');
    }
    if (patch.dueAt !== undefined && patch.dueAt !== null && Number.isNaN(Date.parse(patch.dueAt))) {
      throw new TaskValidationError('Invalid dueAt ISO date.');
    }
    const nextProjectId = patch.projectId !== undefined ? patch.projectId : existing.projectId;
    if (nextProjectId) {
      const proj = this.getProject(ownerId, nextProjectId);
      if (!proj) throw new TaskValidationError('Referenced projectId not found for this owner.');
    }

    const now = new Date().toISOString();
    let completedAt = existing.completedAt;
    let actionType = 'task.update';
    if (nextStatus === 'done' && existing.status !== 'done') {
      completedAt = now;
      actionType = 'task.complete';
    } else if (nextStatus !== 'done' && existing.status === 'done') {
      completedAt = null;
      actionType = 'task.reopen';
    }

    this.db.prepare(
      `UPDATE tasks
       SET title = ?, description = ?, project_id = ?, status = ?, priority = ?, due_at = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`
    ).run(
      nextTitle,
      patch.description !== undefined ? patch.description : existing.description,
      nextProjectId ?? null,
      nextStatus,
      nextPriority,
      patch.dueAt !== undefined ? patch.dueAt : existing.dueAt,
      completedAt,
      now,
      taskId,
      ownerId
    );

    this.recordAudit({ ownerId, actionType, entityType: 'task', entityId: taskId, details: { status: nextStatus, priority: nextPriority } });
    return this.getTask(ownerId, taskId);
  }

  deleteTask(ownerId, taskId) {
    const existing = this.getTask(ownerId, taskId);
    if (!existing) return false;
    const now = new Date().toISOString();
    this.db.prepare('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(now, now, taskId, ownerId);
    this.recordAudit({ ownerId, actionType: 'task.delete', entityType: 'task', entityId: taskId, details: { title: existing.title } });
    return true;
  }

  getTopTasksSummary(ownerId) {
    const active = this.listTasks(ownerId, { limit: 100, offset: 0 }).data.filter(
      (t) => t.status !== 'done' && t.status !== 'cancelled'
    );
    const nextWithDue = active.find((t) => t.dueAt);
    return {
      topTasks: active.slice(0, 3),
      nextDeadline: nextWithDue ? nextWithDue.dueAt : null
    };
  }

  close() {
    this.db.close();
  }
}

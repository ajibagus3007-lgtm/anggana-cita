import { randomUUID } from 'node:crypto';
import { computePayloadHash } from '../security/crypto.mjs';
import { evaluateApprovalDecision } from '../security/approval-engine.mjs';

/**
 * In-memory store matching the Stage 1 OpenAPI 3.1 contract for local
 * verification and automated tests before live Supabase wiring.
 */
export function createMemoryStore() {
  const projects = [];
  const tasks = [];
  const approvals = [];
  const contentItems = [];
  const publishingJobs = [];
  const automationJobs = [];
  const telegramUpdates = new Map();
  const conversations = new Map();
  const messages = [];
  const memories = [];
  const structuredMemories = new Map();
  const aiUsageLogs = [];
  const auditLogs = [];
  const idempotencyKeys = new Map();

  function recordAudit({ ownerId, actorType, actionType, entityType = null, entityId = null, outcome, details = {} }) {
    auditLogs.push({
      id: randomUUID(),
      ownerId,
      actorType,
      actionType,
      entityType,
      entityId,
      outcome,
      details,
      createdAt: new Date().toISOString()
    });
  }

  return {
    recordAudit,
    listAuditLogs(ownerId) {
      return auditLogs.filter((l) => l.ownerId === ownerId);
    },
    getDashboardSummary(ownerId, timezone = 'Asia/Jakarta') {
      const activeTasks = tasks
        .filter((t) => t.ownerId === ownerId && t.status !== 'done' && t.status !== 'cancelled')
        .sort((a, b) => {
          const rank = { urgent: 0, high: 1, medium: 2, low: 3 };
          return (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9);
        });
      const pendingApprovals = approvals.filter((a) => a.ownerId === ownerId && a.status === 'pending').length;
      const nextWithDue = activeTasks.find((t) => t.dueAt);
      return {
        date: new Date().toISOString().slice(0, 10),
        timezone,
        topTasks: activeTasks.slice(0, 3),
        pendingApprovals,
        systemStatus: 'healthy',
        nextDeadline: nextWithDue ? nextWithDue.dueAt : null
      };
    },
    listProjects(ownerId, status) {
      return projects.filter((p) => p.ownerId === ownerId && (!status || p.status === status));
    },
    createProject(ownerId, input) {
      const project = {
        id: randomUUID(),
        ownerId,
        name: input.name,
        description: input.description ?? null,
        targetDate: input.targetDate ?? null,
        status: 'active',
        createdAt: new Date().toISOString()
      };
      projects.push(project);
      recordAudit({ ownerId, actorType: 'user', actionType: 'project.create', entityType: 'project', entityId: project.id, outcome: 'ok' });
      return project;
    },
    listTasks(ownerId, { status, projectId, dueBefore } = {}) {
      return tasks.filter((t) => {
        if (t.ownerId !== ownerId) return false;
        if (status && t.status !== status) return false;
        if (projectId && t.projectId !== projectId) return false;
        if (dueBefore && (!t.dueAt || new Date(t.dueAt) > new Date(dueBefore))) return false;
        return true;
      });
    },
    createTask(ownerId, input) {
      const task = {
        id: randomUUID(),
        ownerId,
        title: input.title,
        description: input.description ?? null,
        projectId: input.projectId ?? null,
        priority: input.priority ?? 'medium',
        dueAt: input.dueAt ?? null,
        status: 'todo',
        createdAt: new Date().toISOString()
      };
      tasks.push(task);
      recordAudit({ ownerId, actorType: 'user', actionType: 'task.create', entityType: 'task', entityId: task.id, outcome: 'ok' });
      return task;
    },
    patchTask(ownerId, taskId, patch) {
      const idx = tasks.findIndex((t) => t.id === taskId && t.ownerId === ownerId);
      if (idx === -1) return null;
      const updated = { ...tasks[idx], ...patch };
      tasks[idx] = updated;
      recordAudit({ ownerId, actorType: 'user', actionType: 'task.update', entityType: 'task', entityId: taskId, outcome: 'ok' });
      return updated;
    },
    seedApproval({ id = randomUUID(), ownerId, actionType, riskLevel = 'high', payload = {}, expiresAt = null }) {
      const approval = {
        id,
        ownerId,
        actionType,
        riskLevel,
        status: 'pending',
        payload,
        payloadHash: computePayloadHash(payload),
        expiresAt
      };
      approvals.push(approval);
      return approval;
    },
    listApprovals(ownerId, status) {
      return approvals.filter((a) => a.ownerId === ownerId && (!status || a.status === status));
    },
    getApproval(ownerId, approvalId) {
      return approvals.find((a) => a.id === approvalId && a.ownerId === ownerId) ?? null;
    },
    decideApproval({ ownerId, approvalId, decision, reason, idempotencyKey }) {
      const idemKey = `approval:${ownerId}:${approvalId}:${idempotencyKey}`;
      if (idempotencyKeys.has(idemKey)) {
        return { replay: true, result: idempotencyKeys.get(idemKey) };
      }
      const idx = approvals.findIndex((a) => a.id === approvalId);
      const approval = idx >= 0 ? approvals[idx] : null;
      const { updatedApproval, result } = evaluateApprovalDecision({
        approval,
        actorId: ownerId,
        decision,
        reason
      });
      approvals[idx] = updatedApproval;
      idempotencyKeys.set(idemKey, result);
      recordAudit({
        ownerId,
        actorType: 'user',
        actionType: `approval.${decision}`,
        entityType: 'approval_request',
        entityId: approvalId,
        outcome: result.status
      });
      return { replay: false, result };
    },
    listContentItems(ownerId) {
      return contentItems.filter((c) => c.ownerId === ownerId);
    },
    createContentItem(ownerId, input) {
      const item = {
        id: randomUUID(),
        ownerId,
        title: input.title,
        description: input.description ?? null,
        caption: input.caption ?? null,
        contentFormat: input.contentFormat,
        sourceAssetId: input.sourceAssetId ?? null,
        aiGenerated: Boolean(input.aiGenerated),
        validationStatus: 'pending',
        createdAt: new Date().toISOString()
      };
      contentItems.push(item);
      return item;
    },
    listPublishingJobs(ownerId) {
      return publishingJobs.filter((j) => j.ownerId === ownerId);
    },
    createPublishingJob(ownerId, input, idempotencyKey) {
      const idemKey = `pub:${ownerId}:${idempotencyKey}`;
      if (idempotencyKeys.has(idemKey)) {
        return { conflict: true, existing: idempotencyKeys.get(idemKey) };
      }
      const job = {
        id: randomUUID(),
        ownerId,
        contentItemId: input.contentItemId,
        platformAccountId: input.platformAccountId,
        scheduledAt: input.scheduledAt ?? null,
        approvalRequestId: input.approvalRequestId ?? null,
        status: input.approvalRequestId ? 'awaiting_approval' : 'draft',
        externalPostId: null,
        createdAt: new Date().toISOString()
      };
      publishingJobs.push(job);
      idempotencyKeys.set(idemKey, job);
      return { conflict: false, job };
    },
    seedAutomationJob({ ownerId, jobType, payload = {} }) {
      const job = {
        id: randomUUID(),
        ownerId,
        jobType,
        payload,
        status: 'pending',
        attemptCount: 0
      };
      automationJobs.push(job);
      return job;
    },
    claimAutomationJobs({ workerId, limit = 1, jobTypes = null }) {
      const claimed = [];
      for (const job of automationJobs) {
        if (claimed.length >= limit) break;
        if (job.status !== 'pending') continue;
        if (Array.isArray(jobTypes) && jobTypes.length > 0 && !jobTypes.includes(job.jobType)) continue;
        job.status = 'claimed';
        job.claimedBy = workerId;
        job.attemptCount += 1;
        claimed.push({
          id: job.id,
          jobType: job.jobType,
          payload: job.payload,
          status: job.status,
          attemptCount: job.attemptCount
        });
      }
      return claimed;
    },
    completeAutomationJob(jobId, { status, result = null, errorMessage = null }) {
      const job = automationJobs.find((j) => j.id === jobId);
      if (!job) return null;
      job.status = status;
      job.result = result;
      job.errorMessage = errorMessage;
      return job;
    },
    persistTelegramUpdate(update) {
      const existing = telegramUpdates.get(update.updateId);
      if (existing) {
        return { duplicate: true, record: existing };
      }
      const record = {
        ...update,
        status: 'received',
        replyStatus: 'none',
        replyError: null,
        receivedAt: new Date().toISOString()
      };
      telegramUpdates.set(update.updateId, record);
      return { duplicate: false, record };
    },
    updateTelegramReplyStatus(updateId, replyStatus, replyError = null) {
      const existing = telegramUpdates.get(updateId);
      if (!existing) return null;
      existing.replyStatus = replyStatus;
      existing.replyError = replyError;
      existing.status = replyStatus === 'sent' ? 'processed' : existing.status;
      return existing;
    },
    getTelegramUpdate(updateId) {
      return telegramUpdates.get(updateId) ?? null;
    },
    getOrCreateConversation({ ownerId, chatId, agentKey = 'anggana' }) {
      const key = `${ownerId}:${chatId}`;
      if (conversations.has(key)) return conversations.get(key);
      const conv = {
        id: randomUUID(),
        ownerId,
        chatId,
        agentKey,
        status: 'active',
        createdAt: new Date().toISOString()
      };
      conversations.set(key, conv);
      return conv;
    },
    appendMessage({ ownerId, conversationId, role, content, agentKey = 'anggana', metadata = {} }) {
      const msg = {
        id: randomUUID(),
        ownerId,
        conversationId,
        role,
        content,
        agentKey,
        metadata,
        createdAt: new Date().toISOString()
      };
      messages.push(msg);
      return msg;
    },
    listMessages(conversationId, limit = 24) {
      const filtered = messages.filter((m) => m.conversationId === conversationId);
      return filtered.slice(-limit);
    },
    seedMemory({ ownerId, category = 'general', title, content, sensitivity = 'normal', aiEligible = true }) {
      const mem = { id: randomUUID(), ownerId, category, title, content, sensitivity, aiEligible };
      memories.push(mem);
      return mem;
    },
    listAiEligibleMemories(ownerId, limit = 5) {
      return memories
        .filter((m) => m.ownerId === ownerId && m.aiEligible === true && m.sensitivity !== 'restricted')
        .slice(-limit);
    },
    saveStructuredMemory(record) {
      structuredMemories.set(record.id, record);
      return record;
    },
    getStructuredMemory(id) {
      return structuredMemories.get(id) ?? null;
    },
    listStructuredMemories(ownerId) {
      const out = [];
      for (const rec of structuredMemories.values()) {
        if (rec.owner_id === ownerId) out.push(rec);
      }
      return out;
    },
    recordAiUsage(entry) {
      aiUsageLogs.push({ id: randomUUID(), ...entry, createdAt: new Date().toISOString() });
    },
    listAiUsageLogs(ownerId) {
      return aiUsageLogs.filter((l) => l.ownerId === ownerId);
    }
  };
}

import http from 'node:http';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { DatabaseSync } from 'node:sqlite';
import { createMemoryStore } from './store/memory-store.mjs';
import { timingSafeTokenEqual, encryptFamilyRecord, decryptFamilyRecord } from './security/crypto.mjs';
import { ApprovalError } from './security/approval-engine.mjs';
import { SqliteAuthStore, SlidingRateLimiter } from './security/auth-service.mjs';
import { sendTelegramMessage, sanitizeTelegramError } from './telegram/sender.mjs';
import { ContextManager } from './ai/context-manager.mjs';
import { createHybridRouterFromEnv } from './ai/hybrid-router.mjs';
import { processInboundMessage } from './ai/conversation-handler.mjs';
import { StructuredMemoryService, MemoryValidationError } from './memory/memory-service.mjs';
import { SqliteMemoryAdapter } from './memory/sqlite-memory-adapter.mjs';
import { SqliteTaskProjectStore, TaskValidationError } from './store/sqlite-task-store.mjs';
import { SqliteInteractionStore, InteractionValidationError } from './store/sqlite-interaction-store.mjs';
import { SqliteOpsStore, OpsValidationError } from './store/sqlite-ops-store.mjs';
import { buildDailyBriefing, formatBriefingTelegramHtml } from './ops/briefing-service.mjs';
import { processDueReminders } from './ops/reminder-engine.mjs';
import { collectSystemMonitorStatus } from './ops/system-monitor.mjs';

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1024 * 1024) {
      throw Object.assign(new Error('Request body too large'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 });
  }
  if (!isPlainObject(parsed)) {
    throw Object.assign(new Error('JSON body must be an object'), { statusCode: 422 });
  }
  return parsed;
}

/**
 * Extracts Bearer token from Authorization header.
 */
function extractBearer(req) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}

/**
 * Creates the Anggana Cita v1.2b API server.
 * Default user JWT resolver can be overridden when wiring Supabase Auth JWT verification.
 */
export function createApiServer({
  store = createMemoryStore(),
  serviceToken = process.env.N8N_SERVICE_TOKEN || '',
  telegramBotToken = process.env.TELEGRAM_BOT_TOKEN || '',
  allowedTelegramUserIds = (process.env.TELEGRAM_ALLOWED_USER_IDS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0),
  sendTelegramReply = sendTelegramMessage,
  aiProvider = createHybridRouterFromEnv(process.env),
  memoryDbPath = null,
  memoryStore = memoryDbPath ? new SqliteMemoryAdapter(memoryDbPath) : store,
  taskStore = null,
  interactionStore = memoryDbPath ? new SqliteInteractionStore(memoryDbPath) : null,
  opsStore = memoryDbPath ? new SqliteOpsStore(memoryDbPath) : null,
  authStore = memoryDbPath ? new SqliteAuthStore(memoryDbPath) : null,
  loginLimiter = new SlidingRateLimiter({ maxAttempts: 10, windowMs: 5 * 60_000 }),
  memoryService = new StructuredMemoryService({ store: memoryStore }),
  contextManager = new ContextManager({ store: interactionStore || store, memoryService }),
  pollerQueueDbPath = process.env.TELEGRAM_QUEUE_DB_PATH || resolve(process.cwd(), 'data', 'telegram-poller.sqlite'),
  n8nHealthUrl = (process.env.N8N_BASE_URL || 'http://127.0.0.1:5678') + '/healthz',
  resolveUser = async (token) => {
    if (!token || token === serviceToken) return null;
    if (authStore) {
      const rawSess = token.startsWith('sess:') ? token.slice(5) : token;
      const sessUser = authStore.verifySession(rawSess);
      if (sessUser) return sessUser;
    }
    // Local/test compatibility token when APP_ENV !== 'production'
    if (process.env.APP_ENV !== 'production' && token.startsWith('dev-user:')) {
      return { id: token.slice('dev-user:'.length) };
    }
    return null;
  }
} = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;
    const method = req.method || 'GET';

    try {
      // Public health endpoint
      if (method === 'GET' && path === '/api/v1/healthz') {
        return sendJson(res, 200, { status: 'ok', timestamp: new Date().toISOString() });
      }

      // Public Auth endpoints (rate-limited, scrypt + HttpOnly session)
      if (method === 'GET' && path === '/api/v1/auth/status') {
        return sendJson(res, 200, { initialized: authStore ? authStore.hasOwnerAccount() : false });
      }

      if (method === 'POST' && path === '/api/v1/auth/setup' && authStore) {
        const rate = loginLimiter.check(req.socket?.remoteAddress || 'local');
        if (!rate.allowed) {
          return sendJson(res, 429, { code: 'RATE_LIMITED', message: `Terlalu banyak percobaan. Coba lagi dalam ${rate.retryAfterSec} detik.` });
        }
        const body = await readJsonBody(req);
        const ownerId = process.env.DEFAULT_OWNER_ID || 'tg:1325000916';
        authStore.setupInitialOwner({ username: body.username || 'owner', password: body.password, ownerId });
        const session = authStore.authenticate({ username: body.username || 'owner', password: body.password });
        return sendJson(res, 201, session);
      }

      if (method === 'POST' && path === '/api/v1/auth/login' && authStore) {
        const rate = loginLimiter.check(req.socket?.remoteAddress || 'local');
        if (!rate.allowed) {
          return sendJson(res, 429, { code: 'RATE_LIMITED', message: `Terlalu banyak percobaan login. Coba lagi dalam ${rate.retryAfterSec} detik.` });
        }
        const body = await readJsonBody(req);
        const session = authStore.authenticate({ username: body.username || 'owner', password: body.password });
        if (!session) {
          return sendJson(res, 401, { code: 'INVALID_CREDENTIALS', message: 'Username atau password salah.' });
        }
        return sendJson(res, 200, session);
      }

      if (method === 'POST' && path === '/api/v1/auth/logout' && authStore) {
        const bearer = extractBearer(req);
        if (bearer) {
          const rawSess = bearer.startsWith('sess:') ? bearer.slice(5) : bearer;
          authStore.revokeSession(rawSess);
        }
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && path === '/api/v1/auth/request-pin-reset' && authStore) {
        const rate = loginLimiter.check(req.socket?.remoteAddress || 'local');
        if (!rate.allowed) {
          return sendJson(res, 429, { code: 'RATE_LIMITED', message: `Terlalu banyak percobaan. Coba lagi dalam ${rate.retryAfterSec} detik.` });
        }
        const body = await readJsonBody(req);
        const reset = authStore.createPinResetCode({ username: body.username || 'owner' });
        if (!reset) {
          return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Akun owner belum terdaftar.' });
        }
        const chatMatch = String(reset.ownerId).match(/^tg:(\d+)$/);
        if (!chatMatch) {
          return sendJson(res, 422, { code: 'TELEGRAM_NOT_CONFIGURED', message: 'Chat ID Telegram owner belum terkonfigurasi.' });
        }
        const sendRes = await sendTelegramReply({
          botToken: telegramBotToken,
          chatId: Number(chatMatch[1]),
          text: `Kode Reset PIN Anggana Cita: ${reset.code}\nBerlaku 10 menit. Jangan bagikan kode ini.`
        });
        if (!sendRes.ok) {
          return sendJson(res, 502, { code: 'TELEGRAM_DELIVERY_FAILED', message: 'Gagal mengirim kode reset ke Telegram.' });
        }
        return sendJson(res, 200, { ok: true, expiresAt: reset.expiresAt });
      }

      if (method === 'POST' && path === '/api/v1/auth/reset-pin' && authStore) {
        const rate = loginLimiter.check(req.socket?.remoteAddress || 'local');
        if (!rate.allowed) {
          return sendJson(res, 429, { code: 'RATE_LIMITED', message: `Terlalu banyak percobaan. Coba lagi dalam ${rate.retryAfterSec} detik.` });
        }
        const body = await readJsonBody(req);
        const session = authStore.resetPinWithCode({
          username: body.username || 'owner',
          code: body.code,
          newPin: body.newPin
        });
        return sendJson(res, 200, session);
      }

      // Internal worker routes (ServiceBearer ONLY)
      if (path.startsWith('/api/v1/internal/')) {
        const bearer = extractBearer(req);
        if (!serviceToken || !timingSafeTokenEqual(bearer || '', serviceToken)) {
          return sendJson(res, 401, { code: 'UNAUTHORIZED', message: 'Valid ServiceBearer token required.' });
        }

        if (method === 'POST' && path === '/api/v1/internal/telegram-updates') {
          const body = await readJsonBody(req);
          const validUpdateId = Number.isInteger(body.updateId) && body.updateId >= 0;
          const validType = ['message', 'callback_query'].includes(body.updateType);
          const validPayload = isPlainObject(body.payload);
          const validUserId = body.telegramUserId === undefined || body.telegramUserId === null || Number.isInteger(body.telegramUserId);
          const validChatId = body.chatId === undefined || body.chatId === null || Number.isInteger(body.chatId);

          if (!validUpdateId || !validType || !validPayload || !validUserId || !validChatId) {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Invalid telegram update payload.' });
          }
          const resPersist = store.persistTelegramUpdate(body);
          if (resPersist.duplicate || resPersist.record.replyStatus === 'sent') {
            return sendJson(res, 202, {
              accepted: true,
              duplicate: resPersist.duplicate,
              updateId: body.updateId,
              commandResult: { handled: false, command: null, replyStatus: 'skipped_duplicate' }
            });
          }

          // Defense-in-depth whitelist verification
          const senderId = body.payload?.message?.from?.id ?? body.payload?.callback_query?.from?.id ?? body.telegramUserId;
          if (allowedTelegramUserIds.length > 0 && (!Number.isInteger(senderId) || !allowedTelegramUserIds.includes(senderId))) {
            store.updateTelegramReplyStatus(body.updateId, 'rejected');
            return sendJson(res, 202, {
              accepted: true,
              duplicate: false,
              updateId: body.updateId,
              commandResult: { handled: false, command: null, replyStatus: 'rejected_not_whitelisted' }
            });
          }

          const activeInteractionStore = interactionStore || store;
          const tgOwnerId = `tg:${senderId ?? 'local'}`;

          // Callback query approval routing (shares approval-engine & SQLite store with Dashboard)
          if (body.updateType === 'callback_query') {
            const cbData = String(body.payload?.callback_query?.data || '').trim();
            const verifiedChatId = body.payload?.callback_query?.message?.chat?.id ?? body.chatId;
            const cbMatch = cbData.match(/^approval:(approve|reject):([A-Za-z0-9-]+)$/);
            if (!cbMatch) {
              store.updateTelegramReplyStatus(body.updateId, 'ignored');
              return sendJson(res, 202, {
                accepted: true,
                duplicate: false,
                updateId: body.updateId,
                commandResult: { handled: false, command: 'callback_query', replyStatus: 'ignored' }
              });
            }
            let replyText;
            try {
              const { result } = activeInteractionStore.decideApproval({
                ownerId: tgOwnerId,
                approvalId: cbMatch[2],
                decision: cbMatch[1],
                idempotencyKey: `tg-cb-${body.updateId}`,
                actorType: 'telegram'
              });
              replyText = `Approval [${cbMatch[2].slice(0, 8)}] -> ${result.status}.`;
            } catch (err) {
              replyText = `Approval gagal: ${err.message}`;
            }
            if (!Number.isInteger(verifiedChatId)) {
              store.updateTelegramReplyStatus(body.updateId, 'failed', 'Missing verified chat_id');
              return sendJson(res, 202, {
                accepted: true,
                duplicate: false,
                updateId: body.updateId,
                commandResult: { handled: true, command: 'callback_approval', replyStatus: 'failed' }
              });
            }
            store.updateTelegramReplyStatus(body.updateId, 'processing');
            const sendRes = await sendTelegramReply({ botToken: telegramBotToken, chatId: verifiedChatId, text: replyText });
            store.updateTelegramReplyStatus(body.updateId, sendRes.ok ? 'sent' : 'failed', sendRes.ok ? null : sanitizeTelegramError(sendRes.error));
            return sendJson(res, 202, {
              accepted: true,
              duplicate: false,
              updateId: body.updateId,
              commandResult: { handled: true, mode: 'approval_callback', command: 'callback_approval', replyStatus: sendRes.ok ? 'sent' : 'failed' }
            });
          }

          // Route deterministic @aji commands or free-form AI conversation
          const rawText = body.updateType === 'message' ? body.payload?.message?.text : null;
          const verifiedChatId = body.payload?.message?.chat?.id ?? body.chatId;
          const convResult = await processInboundMessage({
            text: rawText,
            ownerId: tgOwnerId,
            chatId: verifiedChatId,
            store,
            interactionStore,
            taskStore,
            opsStore,
            contextManager,
            aiProvider
          });

          if (!convResult.handled || !convResult.replyText) {
            store.updateTelegramReplyStatus(body.updateId, 'ignored');
            return sendJson(res, 202, {
              accepted: true,
              duplicate: false,
              updateId: body.updateId,
              commandResult: { handled: false, command: null, replyStatus: 'ignored' }
            });
          }

          if (!Number.isInteger(verifiedChatId)) {
            store.updateTelegramReplyStatus(body.updateId, 'failed', 'Missing verified chat_id');
            return sendJson(res, 202, {
              accepted: true,
              duplicate: false,
              updateId: body.updateId,
              commandResult: { handled: true, command: convResult.command, replyStatus: 'failed' }
            });
          }

          store.updateTelegramReplyStatus(body.updateId, 'processing');
          const sendRes = await sendTelegramReply({
            botToken: telegramBotToken,
            chatId: verifiedChatId,
            text: convResult.replyText
          });

          if (sendRes.ok) {
            store.updateTelegramReplyStatus(body.updateId, 'sent');
          } else {
            store.updateTelegramReplyStatus(body.updateId, 'failed', sanitizeTelegramError(sendRes.error));
          }

          return sendJson(res, 202, {
            accepted: true,
            duplicate: false,
            updateId: body.updateId,
            commandResult: {
              handled: true,
              mode: convResult.mode,
              command: convResult.command,
              replyStatus: sendRes.ok ? 'sent' : 'failed'
            }
          });
        }

        if (method === 'POST' && path === '/api/v1/internal/automation-jobs/claim') {
          const body = await readJsonBody(req);
          if (!body.workerId || typeof body.workerId !== 'string') {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'workerId is required.' });
          }
          const jobBackend = opsStore || store;
          const data = jobBackend.claimAutomationJobs({
            workerId: body.workerId,
            limit: Math.min(Number(body.limit || 1), 10),
            jobTypes: body.jobTypes,
            leaseSeconds: body.leaseSeconds || 120
          });
          return sendJson(res, 200, { data });
        }

        if (method === 'POST' && path === '/api/v1/internal/automation-jobs/reconcile' && opsStore) {
          return sendJson(res, 200, opsStore.reconcileExpiredLeases());
        }

        const evaluateMatch = path.match(/^\/api\/v1\/internal\/automation-jobs\/([^/]+)\/evaluate-task-project$/);
        if (method === 'POST' && evaluateMatch && opsStore) {
          const body = await readJsonBody(req);
          const job = opsStore.getAutomationJob(evaluateMatch[1]);
          if (!job) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Automation job not found.' });
          if (job.status !== 'claimed') {
            return sendJson(res, 409, { code: 'JOB_NOT_CLAIMED', message: `Job status is '${job.status}', expected 'claimed'.` });
          }
          if (!body.workerId || job.claimedBy !== body.workerId) {
            return sendJson(res, 409, { code: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active lease.' });
          }
          if (job.leaseExpiresAt && new Date(job.leaseExpiresAt).getTime() <= Date.now()) {
            return sendJson(res, 409, { code: 'LEASE_EXPIRED', message: 'Job lease has expired.' });
          }

          const now = new Date();
          let evaluation = null;
          let shouldNotify = false;
          let notifyMessage = null;

          if (job.jobType === 'task_deadline_check') {
            const taskId = job.payload?.taskId;
            const task = taskStore && taskId ? taskStore.getTask(job.ownerId, taskId) : null;
            if (!task) {
              opsStore.recordAudit({
                ownerId: job.ownerId,
                actorType: 'service',
                actionType: 'job.evaluate_failed',
                entityType: 'automation_job',
                entityId: job.id,
                outcome: 'task_not_found',
                details: { taskId: taskId || null }
              });
              return sendJson(res, 404, { ok: false, code: 'TASK_NOT_FOUND', retryable: false, message: 'Target task not found.' });
            }
            const isDone = ['done', 'cancelled'].includes(task.status);
            const dueMs = task.dueAt ? new Date(task.dueAt).getTime() : null;
            const isOverdue = Boolean(!isDone && dueMs !== null && dueMs < now.getTime());
            const isDueSoon = Boolean(!isDone && dueMs !== null && dueMs >= now.getTime() && dueMs <= now.getTime() + 24 * 3600_000);
            shouldNotify = Boolean(!isDone && !job.notifiedAt && (isOverdue || isDueSoon || task.priority === 'urgent' || job.payload?.notifyTelegram));
            evaluation = {
              evaluatedAt: now.toISOString(),
              taskId: task.id,
              title: task.title,
              status: task.status,
              priority: task.priority,
              dueAt: task.dueAt,
              isOverdue,
              isDueSoon,
              isDone
            };
            if (shouldNotify) {
              const tag = isOverdue ? 'OVERDUE' : isDueSoon ? 'DEADLINE <24H' : task.priority.toUpperCase();
              notifyMessage = `[WF-01 ${tag}] Task "${task.title}" (status: ${task.status}, priority: ${task.priority}).`;
            }
          } else if (job.jobType === 'project_stale_check') {
            const projectId = job.payload?.projectId;
            const detail = taskStore && projectId ? taskStore.getProjectDetail(job.ownerId, projectId) : null;
            if (!detail) {
              return sendJson(res, 404, { ok: false, code: 'PROJECT_NOT_FOUND', retryable: false, message: 'Target project not found.' });
            }
            const daysSinceUpdate = Math.floor((now.getTime() - new Date(detail.updatedAt).getTime()) / 86_400_000);
            const isStale = detail.status === 'active' && daysSinceUpdate >= 7;
            shouldNotify = Boolean(isStale && !job.notifiedAt);
            evaluation = {
              evaluatedAt: now.toISOString(),
              projectId: detail.id,
              name: detail.name,
              status: detail.status,
              daysSinceUpdate,
              isStale,
              progress: detail.progress
            };
            if (shouldNotify) {
              notifyMessage = `[WF-01 STALE PROJECT] Proyek "${detail.name}" belum diperbarui selama ${daysSinceUpdate} hari.`;
            }
          } else {
            return sendJson(res, 422, { ok: false, code: 'UNSUPPORTED_JOB_TYPE', retryable: false, message: `Unsupported jobType '${job.jobType}'.` });
          }

          opsStore.recordAudit({
            ownerId: job.ownerId,
            actorType: 'service',
            actionType: 'job.evaluate',
            entityType: 'automation_job',
            entityId: job.id,
            outcome: 'ok',
            details: { jobType: job.jobType, shouldNotify, evaluation }
          });

          return sendJson(res, 200, {
            ok: true,
            jobId: job.id,
            ownerId: job.ownerId,
            jobType: job.jobType,
            evaluation,
            shouldNotify,
            notifyMessage
          });
        }

        const completeMatch = path.match(/^\/api\/v1\/internal\/automation-jobs\/([^/]+)\/complete$/);
        if (method === 'POST' && completeMatch) {
          const body = await readJsonBody(req);
          if (!['succeeded', 'failed'].includes(body.status)) {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'status must be succeeded or failed.' });
          }
          const idempotencyKey = typeof req.headers['idempotency-key'] === 'string'
            ? req.headers['idempotency-key'].trim()
            : (typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : null);
          const jobBackend = opsStore || store;
          const resComplete = jobBackend.completeAutomationJob(completeMatch[1], {
            workerId: body.workerId || null,
            status: body.status,
            result: body.result ?? null,
            errorMessage: body.errorMessage ?? null,
            retryable: body.retryable !== false,
            idempotencyKey,
            outboxEvent: body.outboxEvent || null
          });
          if (!resComplete) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Automation job not found.' });
          if (opsStore) {
            if (resComplete.conflict) {
              return sendJson(res, 409, { code: resComplete.code, message: 'Job callback conflict.' });
            }
            return sendJson(res, resComplete.statusCode || 200, { ...resComplete.job, duplicate: resComplete.duplicate });
          }
          return sendJson(res, 200, resComplete);
        }

        // Transactional Notification Outbox endpoints (ServiceBearer ONLY)
        if (method === 'POST' && path === '/api/v1/internal/notification-outbox/claim' && opsStore) {
          const body = await readJsonBody(req);
          if (!body.workerId || typeof body.workerId !== 'string') {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'workerId is required.' });
          }
          const data = opsStore.claimOutboxNotifications({
            workerId: body.workerId,
            limit: Math.min(Number(body.limit || 1), 10),
            leaseSeconds: body.leaseSeconds || 60
          });
          return sendJson(res, 200, { data });
        }

        if (method === 'POST' && path === '/api/v1/internal/notification-outbox/reconcile' && opsStore) {
          return sendJson(res, 200, opsStore.reconcileOutboxLeases());
        }

        const outboxCompleteMatch = path.match(/^\/api\/v1\/internal\/notification-outbox\/([^/]+)\/complete$/);
        if (method === 'POST' && outboxCompleteMatch && opsStore) {
          const body = await readJsonBody(req);
          if (!body.workerId || typeof body.workerId !== 'string') {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'workerId is required.' });
          }
          const resOut = opsStore.completeOutboxNotification(outboxCompleteMatch[1], { workerId: body.workerId });
          if (!resOut) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Outbox event not found.' });
          if (resOut.conflict) return sendJson(res, 409, { code: resOut.code, message: 'Outbox completion conflict.' });
          return sendJson(res, 200, { ...resOut.outbox, duplicate: resOut.duplicate });
        }

        const outboxFailMatch = path.match(/^\/api\/v1\/internal\/notification-outbox\/([^/]+)\/fail$/);
        if (method === 'POST' && outboxFailMatch && opsStore) {
          const body = await readJsonBody(req);
          if (!body.workerId || typeof body.workerId !== 'string') {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'workerId is required.' });
          }
          const resFail = opsStore.failOutboxNotification(outboxFailMatch[1], {
            workerId: body.workerId,
            errorMessage: body.errorMessage || 'Delivery failed',
            retryable: body.retryable !== false
          });
          if (!resFail) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Outbox event not found.' });
          if (resFail.conflict) return sendJson(res, 409, { code: resFail.code, message: 'Outbox fail conflict.' });
          return sendJson(res, 200, resFail.outbox);
        }

        // Scoped ServiceBearer internal operational endpoints (n8n only, never Family Compass)
        if (method === 'GET' && path === '/api/v1/internal/system/status') {
          const ownerId = url.searchParams.get('ownerId') || process.env.DEFAULT_OWNER_ID || 'tg:1325000916';
          const monitor = await collectSystemMonitorStatus({
            n8nHealthUrl,
            pollerQueueDbPath,
            memoryDbPath,
            aiProvider,
            opsStore,
            ownerId
          });
          return sendJson(res, 200, monitor);
        }

        if (method === 'POST' && path === '/api/v1/internal/system/heartbeat' && opsStore) {
          const ts = new Date().toISOString();
          opsStore.setSystemRecord('last_heartbeat', { timestamp: ts, source: 'n8n_service' });
          return sendJson(res, 200, { ok: true, timestamp: ts });
        }

        if (method === 'POST' && path === '/api/v1/internal/briefing/telegram') {
          const body = await readJsonBody(req);
          const ownerId = typeof body.ownerId === 'string' && body.ownerId.trim()
            ? body.ownerId.trim()
            : (process.env.DEFAULT_OWNER_ID || 'tg:1325000916');
          const chatMatch = ownerId.match(/^tg:(\d+)$/);
          if (!chatMatch) {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Valid tg:<id> ownerId required.' });
          }
          const sys = await collectSystemMonitorStatus({ n8nHealthUrl, pollerQueueDbPath, memoryDbPath, aiProvider, opsStore, ownerId });
          const briefing = buildDailyBriefing({ ownerId, taskStore, opsStore, interactionStore, store, systemStatus: sys });
          const html = formatBriefingTelegramHtml(briefing);
          const sendRes = await sendTelegramReply({ botToken: telegramBotToken, chatId: Number(chatMatch[1]), text: html, parseMode: 'HTML' });
          return sendJson(res, sendRes.ok ? 200 : 502, {
            delivered: sendRes.ok,
            date: briefing.date,
            error: sendRes.ok ? null : sanitizeTelegramError(sendRes.error)
          });
        }

        if (method === 'POST' && path === '/api/v1/internal/reminders/process-due' && opsStore) {
          const summary = await processDueReminders({ opsStore, sendTelegramReply, telegramBotToken });
          return sendJson(res, 200, summary);
        }

        if (method === 'POST' && path === '/api/v1/internal/telegram/notify') {
          const body = await readJsonBody(req);
          const ownerId = typeof body.ownerId === 'string' && body.ownerId.trim()
            ? body.ownerId.trim()
            : (process.env.DEFAULT_OWNER_ID || 'tg:1325000916');
          const chatMatch = ownerId.match(/^tg:(\d+)$/);
          const msgText = typeof body.message === 'string' ? body.message.trim() : '';
          if (!chatMatch || !msgText) {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Valid ownerId (tg:<id>) and message are required.' });
          }
          if (body.outboxId && opsStore) {
            const outbox = opsStore.getOutboxNotification(String(body.outboxId));
            if (!outbox) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Outbox event not found.' });
            if (outbox.status === 'delivered') return sendJson(res, 200, { delivered: false, skippedDuplicate: true });
            if (outbox.status !== 'claimed') return sendJson(res, 409, { code: 'OUTBOX_NOT_CLAIMED', message: 'Outbox event must be claimed before delivery.' });
          } else if (body.jobId && opsStore) {
            const job = opsStore.getAutomationJob(String(body.jobId));
            if (!job || job.status !== 'succeeded') {
              return sendJson(res, 409, { code: 'JOB_NOT_SUCCEEDED', message: 'Notification only allowed after job succeeds.' });
            }
            const claimedNotify = opsStore.markJobNotified(job.id);
            if (!claimedNotify) {
              return sendJson(res, 200, { delivered: false, skippedDuplicate: true });
            }
          }
          const sendRes = await sendTelegramReply({ botToken: telegramBotToken, chatId: Number(chatMatch[1]), text: msgText });
          return sendJson(res, sendRes.ok ? 200 : 502, {
            delivered: sendRes.ok,
            error: sendRes.ok ? null : sanitizeTelegramError(sendRes.error)
          });
        }

        if (method === 'POST' && path === '/api/v1/internal/storage/backup') {
          const defaultRoot = existsSync('D:\\') ? 'D:\\AngganaCitaBackup' : resolve(process.cwd(), 'data', 'backups');
          const backupRoot = process.env.BACKUP_ROOT || defaultRoot;
          const scriptPath = resolve(process.cwd(), 'script', 'backup-local.ps1');
          try {
            await execFileAsync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-DestinationRoot', backupRoot], { timeout: 60000 });
            const ts = new Date().toISOString();
            if (opsStore) opsStore.setSystemRecord('last_backup', { timestamp: ts, destination: backupRoot });
            return sendJson(res, 200, { ok: true, timestamp: ts, destination: backupRoot });
          } catch (err) {
            return sendJson(res, 500, { code: 'BACKUP_FAILED', message: err.message || 'Backup gagal.' });
          }
        }

        if (method === 'POST' && path === '/api/v1/internal/storage/restore-drill') {
          const defaultRoot = existsSync('D:\\') ? 'D:\\AngganaCitaBackup' : resolve(process.cwd(), 'data', 'backups');
          const backupRoot = process.env.BACKUP_ROOT || defaultRoot;
          const dirs = existsSync(backupRoot)
            ? readdirSync(backupRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.startsWith('anggana-backup-')).sort((a, b) => b.name.localeCompare(a.name))
            : [];
          if (dirs.length === 0) return sendJson(res, 404, { code: 'NO_BACKUP', message: 'Belum ada backup.' });
          const latestDir = join(backupRoot, dirs[0].name);
          const drillPath = resolve(process.cwd(), 'script', 'restore-drill.ps1');
          try {
            await execFileAsync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', drillPath, '-BackupDir', latestDir], { timeout: 60000 });
            const ts = new Date().toISOString();
            if (opsStore) opsStore.setSystemRecord('last_restore_drill', { timestamp: ts, backupName: dirs[0].name });
            return sendJson(res, 200, { ok: true, timestamp: ts, backupName: dirs[0].name });
          } catch (err) {
            return sendJson(res, 500, { code: 'RESTORE_DRILL_FAILED', message: err.message || 'Restore drill gagal.' });
          }
        }

        return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Internal route not found.' });
      }

      // User routes (UserBearer required)
      const bearer = extractBearer(req);
      const user = await resolveUser(bearer);
      if (!user || !user.id) {
        return sendJson(res, 401, { code: 'UNAUTHORIZED', message: 'Authentication required.' });
      }

      if (method === 'GET' && path === '/api/v1/auth/me') {
        return sendJson(res, 200, { authenticated: true, user });
      }

      // ==================== FAMILY COMPASS (AES-256-GCM, AI ACCESS OFF) ====================
      if (method === 'GET' && path === '/api/v1/family-compass' && authStore) {
        const encKey = process.env.APP_DATA_ENCRYPTION_KEY || '';
        const rows = authStore.listFamilyRecords(user.id);
        const items = rows.map((r) => {
          let notes = '[Terenkripsi — kunci tidak tersedia]';
          if (encKey && !encKey.startsWith('REPLACE_')) {
            try {
              notes = decryptFamilyRecord(r.encrypted_notes, encKey);
            } catch {
              notes = '[Gagal dekripsi]';
            }
          }
          return {
            id: r.id,
            memberName: r.member_name,
            relation: r.relation,
            notes,
            aiEligible: false,
            createdAt: r.created_at
          };
        });
        return sendJson(res, 200, { data: items, aiAccess: 'disabled' });
      }

      if (method === 'POST' && path === '/api/v1/family-compass' && authStore) {
        const encKey = process.env.APP_DATA_ENCRYPTION_KEY || '';
        if (!encKey || encKey.startsWith('REPLACE_')) {
          return sendJson(res, 422, { code: 'ENCRYPTION_KEY_MISSING', message: 'APP_DATA_ENCRYPTION_KEY belum dikonfigurasi.' });
        }
        const body = await readJsonBody(req);
        if (!body.memberName || !body.relation || !body.notes) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'memberName, relation, dan notes wajib diisi.' });
        }
        const encryptedNotes = encryptFamilyRecord(body.notes, encKey);
        const created = authStore.createFamilyRecord({
          ownerId: user.id,
          memberName: String(body.memberName).trim(),
          relation: String(body.relation).trim(),
          encryptedNotes
        });
        return sendJson(res, 201, { ...created, aiEligible: false });
      }

      // ==================== STORAGE & BACKUP MANAGER ====================
      if (method === 'GET' && path === '/api/v1/storage/backups') {
        const defaultRoot = existsSync('D:\\') ? 'D:\\AngganaCitaBackup' : resolve(process.cwd(), 'data', 'backups');
        const backupRoot = process.env.BACKUP_ROOT || defaultRoot;
        const backups = [];
        if (existsSync(backupRoot)) {
          const dirs = readdirSync(backupRoot, { withFileTypes: true })
            .filter((d) => d.isDirectory() && d.name.startsWith('anggana-backup-'))
            .sort((a, b) => b.name.localeCompare(a.name))
            .slice(0, 10);
          for (const d of dirs) {
            const manifestFile = join(backupRoot, d.name, 'backup-manifest.sha256.json');
            let fileCount = 0;
            if (existsSync(manifestFile)) {
              try {
                fileCount = JSON.parse(readFileSync(manifestFile, 'utf8')).length;
              } catch {
                fileCount = 0;
              }
            }
            backups.push({ name: d.name, path: join(backupRoot, d.name), manifestVerified: existsSync(manifestFile), fileCount });
          }
        }
        return sendJson(res, 200, {
          backupRoot,
          backups,
          lastBackup: opsStore ? opsStore.getSystemRecord('last_backup') : null,
          lastRestoreDrill: opsStore ? opsStore.getSystemRecord('last_restore_drill') : null,
          retentionKeep: 5
        });
      }

      if (method === 'POST' && path === '/api/v1/storage/backup') {
        const defaultRoot = existsSync('D:\\') ? 'D:\\AngganaCitaBackup' : resolve(process.cwd(), 'data', 'backups');
        const backupRoot = process.env.BACKUP_ROOT || defaultRoot;
        const scriptPath = resolve(process.cwd(), 'script', 'backup-local.ps1');
        try {
          const { stdout } = await execFileAsync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-DestinationRoot', backupRoot], { timeout: 60000 });
          const ts = new Date().toISOString();
          if (opsStore) opsStore.setSystemRecord('last_backup', { timestamp: ts, destination: backupRoot });
          return sendJson(res, 200, { ok: true, timestamp: ts, destination: backupRoot, summary: stdout.trim().split('\n').slice(-4).join('\n') });
        } catch (err) {
          return sendJson(res, 500, { code: 'BACKUP_FAILED', message: err.message || 'Backup gagal.' });
        }
      }

      if (method === 'POST' && path === '/api/v1/storage/restore-drill') {
        const defaultRoot = existsSync('D:\\') ? 'D:\\AngganaCitaBackup' : resolve(process.cwd(), 'data', 'backups');
        const backupRoot = process.env.BACKUP_ROOT || defaultRoot;
        const dirs = existsSync(backupRoot)
          ? readdirSync(backupRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.startsWith('anggana-backup-')).sort((a, b) => b.name.localeCompare(a.name))
          : [];
        if (dirs.length === 0) {
          return sendJson(res, 404, { code: 'NO_BACKUP', message: 'Belum ada backup untuk diuji.' });
        }
        const latestDir = join(backupRoot, dirs[0].name);
        const drillPath = resolve(process.cwd(), 'script', 'restore-drill.ps1');
        try {
          const { stdout } = await execFileAsync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', drillPath, '-BackupDir', latestDir], { timeout: 60000 });
          const ts = new Date().toISOString();
          if (opsStore) opsStore.setSystemRecord('last_restore_drill', { timestamp: ts, backupName: dirs[0].name });
          return sendJson(res, 200, { ok: true, timestamp: ts, backupName: dirs[0].name, output: stdout.trim() });
        } catch (err) {
          return sendJson(res, 500, { code: 'RESTORE_DRILL_FAILED', message: err.message || 'Restore drill gagal.' });
        }
      }

      if (method === 'GET' && path === '/api/v1/dashboard/summary') {
        const baseSummary = store.getDashboardSummary(user.id);
        const pendingApprovals = interactionStore
          ? interactionStore.listApprovals(user.id, 'pending').length
          : baseSummary.pendingApprovals;
        if (taskStore) {
          const { topTasks, nextDeadline } = taskStore.getTopTasksSummary(user.id);
          return sendJson(res, 200, { ...baseSummary, topTasks, nextDeadline, pendingApprovals });
        }
        return sendJson(res, 200, { ...baseSummary, pendingApprovals });
      }

      if (method === 'GET' && path === '/api/v1/system/status') {
        const monitor = await collectSystemMonitorStatus({
          n8nHealthUrl,
          pollerQueueDbPath,
          memoryDbPath,
          aiProvider,
          opsStore,
          ownerId: user.id
        });
        return sendJson(res, 200, monitor);
      }

      if (method === 'POST' && path === '/api/v1/system/heartbeat' && opsStore) {
        const ts = new Date().toISOString();
        opsStore.setSystemRecord('last_heartbeat', { timestamp: ts, source: 'heartbeat_endpoint' });
        return sendJson(res, 200, { ok: true, timestamp: ts });
      }

      if (method === 'POST' && path === '/api/v1/system/records' && opsStore) {
        const body = await readJsonBody(req);
        if (!['last_backup', 'last_restore_drill'].includes(body.recordKey)) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'recordKey must be last_backup or last_restore_drill.' });
        }
        const ts = body.timestamp || new Date().toISOString();
        opsStore.setSystemRecord(body.recordKey, { timestamp: ts, note: body.note || null });
        return sendJson(res, 200, { ok: true, recordKey: body.recordKey, timestamp: ts });
      }

      if (method === 'POST' && path === '/api/v1/system/alert-telegram') {
        const body = await readJsonBody(req);
        const chatMatch = String(user.id).match(/^tg:(\d+)$/);
        if (!chatMatch) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'No verified Telegram chat_id for owner.' });
        }
        const msgText = typeof body.message === 'string' && body.message.trim()
          ? body.message.trim()
          : 'System Alert: Cek status System Monitor Anggana Cita.';
        const sendRes = await sendTelegramReply({
          botToken: telegramBotToken,
          chatId: Number(chatMatch[1]),
          text: msgText
        });
        return sendJson(res, sendRes.ok ? 200 : 502, { delivered: sendRes.ok, error: sendRes.ok ? null : sanitizeTelegramError(sendRes.error) });
      }

      if (method === 'GET' && path === '/api/v1/conversations') {
        if (!interactionStore) return sendJson(res, 200, { data: [] });
        return sendJson(res, 200, { data: interactionStore.listConversations(user.id) });
      }

      if (method === 'POST' && path === '/api/v1/conversations') {
        if (!interactionStore) {
          const conv = contextManager.getOrCreateSession({ ownerId: user.id, chatId: `web:${Date.now()}` });
          return sendJson(res, 201, conv);
        }
        const body = await readJsonBody(req);
        const conv = interactionStore.createConversation({ ownerId: user.id, title: body.title });
        return sendJson(res, 201, conv);
      }

      const convMessagesMatch = path.match(/^\/api\/v1\/conversations\/([^/]+)\/messages$/);
      if (method === 'GET' && convMessagesMatch) {
        const activeConvStore = interactionStore || store;
        if (interactionStore) {
          const conv = interactionStore.getConversation(user.id, convMessagesMatch[1]);
          if (!conv) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Conversation not found.' });
        }
        const messages = activeConvStore.listMessages(convMessagesMatch[1], 100, user.id);
        return sendJson(res, 200, { data: messages });
      }

      if (method === 'POST' && path === '/api/v1/assistant/chat') {
        const body = await readJsonBody(req);
        if (!body.message || typeof body.message !== 'string' || !body.message.trim()) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'message is required.' });
        }
        const chatResult = await processInboundMessage({
          text: body.message.trim(),
          ownerId: user.id,
          chatId: body.conversationId ? `web:${body.conversationId}` : 'web-home',
          conversationId: typeof body.conversationId === 'string' ? body.conversationId : null,
          store,
          interactionStore,
          taskStore,
          opsStore,
          contextManager,
          aiProvider
        });
        return sendJson(res, 200, {
          reply: chatResult.replyText || '',
          mode: chatResult.mode,
          command: chatResult.command,
          conversationId: chatResult.conversationId ?? null,
          provider: chatResult.provider ?? null,
          model: chatResult.model ?? null,
          contextSummary: chatResult.contextSummary ?? null
        });
      }

      if (method === 'GET' && path === '/api/v1/projects') {
        const status = url.searchParams.get('status') || undefined;
        if (taskStore) {
          const result = taskStore.listProjects(user.id, status, {
            q: url.searchParams.get('q') || '',
            limit: url.searchParams.get('limit') || 50,
            offset: url.searchParams.get('offset') || 0
          });
          return sendJson(res, 200, result);
        }
        return sendJson(res, 200, { data: store.listProjects(user.id, status), meta: { total: store.listProjects(user.id, status).length, limit: 50, offset: 0 } });
      }

      if (method === 'POST' && path === '/api/v1/projects') {
        const body = await readJsonBody(req);
        if (!body.name || typeof body.name !== 'string') {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Project name is required.' });
        }
        if (body.progress !== undefined) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Project progress is computed from linked tasks and cannot be set manually.' });
        }
        const created = taskStore ? taskStore.createProject(user.id, body) : store.createProject(user.id, body);
        return sendJson(res, 201, created);
      }

      const projectArchiveMatch = path.match(/^\/api\/v1\/projects\/([^/]+)\/archive$/);
      if (method === 'POST' && projectArchiveMatch && taskStore) {
        const archived = taskStore.archiveProject(user.id, projectArchiveMatch[1]);
        if (!archived) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Project not found.' });
        return sendJson(res, 200, archived);
      }

      const projectMilestonesMatch = path.match(/^\/api\/v1\/projects\/([^/]+)\/milestones$/);
      if (projectMilestonesMatch && taskStore) {
        const projectId = projectMilestonesMatch[1];
        if (method === 'GET') {
          const proj = taskStore.getProject(user.id, projectId);
          if (!proj) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Project not found.' });
          return sendJson(res, 200, { data: taskStore.listMilestones(user.id, projectId) });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const created = taskStore.createMilestone(user.id, projectId, body);
          if (!created) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Project not found.' });
          return sendJson(res, 201, created);
        }
      }

      const milestoneMatch = path.match(/^\/api\/v1\/milestones\/([^/]+)$/);
      if (milestoneMatch && taskStore) {
        const milestoneId = milestoneMatch[1];
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = taskStore.patchMilestone(user.id, milestoneId, body);
          if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
          return sendJson(res, 200, updated);
        }
        if (method === 'DELETE') {
          const ok = taskStore.deleteMilestone(user.id, milestoneId);
          if (!ok) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
          return sendJson(res, 200, { deleted: true, id: milestoneId });
        }
      }

      const projectItemMatch = path.match(/^\/api\/v1\/projects\/([^/]+)$/);
      if (projectItemMatch && taskStore) {
        const projectId = projectItemMatch[1];
        if (method === 'GET') {
          const detail = taskStore.getProjectDetail(user.id, projectId);
          if (!detail) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Project not found.' });
          return sendJson(res, 200, detail);
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          if (body.progress !== undefined) {
            return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Project progress is computed from linked tasks and cannot be set manually.' });
          }
          const updated = taskStore.patchProject(user.id, projectId, body);
          if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Project not found.' });
          return sendJson(res, 200, updated);
        }
      }

      if (method === 'GET' && path === '/api/v1/tasks') {
        if (taskStore) {
          const result = taskStore.listTasks(user.id, {
            status: url.searchParams.get('status') || undefined,
            priority: url.searchParams.get('priority') || undefined,
            projectId: url.searchParams.get('projectId') || undefined,
            dueBefore: url.searchParams.get('dueBefore') || undefined,
            q: url.searchParams.get('q') || undefined,
            overdue: url.searchParams.get('overdue') || undefined,
            limit: url.searchParams.get('limit') || 50,
            offset: url.searchParams.get('offset') || 0
          });
          return sendJson(res, 200, result);
        }
        const data = store.listTasks(user.id, {
          status: url.searchParams.get('status') || undefined,
          projectId: url.searchParams.get('projectId') || undefined,
          dueBefore: url.searchParams.get('dueBefore') || undefined
        });
        return sendJson(res, 200, { data, meta: { total: data.length, limit: 50, offset: 0 } });
      }

      if (method === 'POST' && path === '/api/v1/tasks') {
        const body = await readJsonBody(req);
        if (!body.title || typeof body.title !== 'string') {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Task title is required.' });
        }
        if (taskStore) {
          const idempotencyKey = typeof req.headers['idempotency-key'] === 'string'
            ? req.headers['idempotency-key'].trim()
            : null;
          const resCreate = taskStore.createTask(user.id, body, { idempotencyKey });
          return sendJson(res, resCreate.duplicate ? 200 : 201, resCreate.task);
        }
        return sendJson(res, 201, store.createTask(user.id, body));
      }

      const taskMatch = path.match(/^\/api\/v1\/tasks\/([^/]+)$/);
      if (taskMatch) {
        const taskId = taskMatch[1];
        if (method === 'GET' && taskStore) {
          const task = taskStore.getTask(user.id, taskId);
          if (!task) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Task not found.' });
          return sendJson(res, 200, task);
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = taskStore
            ? taskStore.patchTask(user.id, taskId, body)
            : store.patchTask(user.id, taskId, body);
          if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Task not found.' });
          return sendJson(res, 200, updated);
        }
        if (method === 'DELETE' && taskStore) {
          const deleted = taskStore.deleteTask(user.id, taskId);
          if (!deleted) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Task not found.' });
          return sendJson(res, 200, { deleted: true, id: taskId });
        }
      }

      const approvalBackend = interactionStore || store;

      if (method === 'GET' && path === '/api/v1/approvals') {
        const status = url.searchParams.get('status') || undefined;
        return sendJson(res, 200, { data: approvalBackend.listApprovals(user.id, status) });
      }

      if (method === 'POST' && path === '/api/v1/approvals') {
        const body = await readJsonBody(req);
        const created = approvalBackend.seedApproval({
          ownerId: user.id,
          actionType: body.actionType,
          riskLevel: body.riskLevel || 'high',
          payload: body.payload || {},
          expiresAt: body.expiresAt || null
        });
        return sendJson(res, 201, created);
      }

      const approvalGetMatch = path.match(/^\/api\/v1\/approvals\/([^/]+)$/);
      if (method === 'GET' && approvalGetMatch) {
        const item = approvalBackend.getApproval(user.id, approvalGetMatch[1]);
        if (!item) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Approval not found.' });
        const auditTrail = typeof approvalBackend.listAuditLogs === 'function'
          ? approvalBackend.listAuditLogs(user.id, { entityType: 'approval_request', entityId: item.id, limit: 20 })
          : [];
        return sendJson(res, 200, { ...item, auditTrail });
      }

      const approvalDecideMatch = path.match(/^\/api\/v1\/approvals\/([^/]+)\/decision$/);
      if (method === 'POST' && approvalDecideMatch) {
        const idempotencyKey = req.headers['idempotency-key'];
        if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length < 8) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Idempotency-Key header (8-128 chars) is required.' });
        }
        const body = await readJsonBody(req);
        const { result, replay } = approvalBackend.decideApproval({
          ownerId: user.id,
          approvalId: approvalDecideMatch[1],
          decision: body.decision,
          reason: body.reason,
          idempotencyKey
        });
        return sendJson(res, 200, { ...result, replay: Boolean(replay) });
      }

      if (method === 'GET' && path === '/api/v1/inbox') {
        if (!interactionStore) return sendJson(res, 200, { data: [], meta: { total: 0, limit: 30, offset: 0 } });
        const result = interactionStore.listInboxItems(user.id, {
          status: url.searchParams.get('status') || undefined,
          category: url.searchParams.get('category') || undefined,
          q: url.searchParams.get('q') || undefined,
          limit: url.searchParams.get('limit') || 30,
          offset: url.searchParams.get('offset') || 0
        });
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && path === '/api/v1/inbox') {
        if (!interactionStore) return sendJson(res, 501, { code: 'NOT_CONFIGURED', message: 'Inbox store not configured.' });
        const body = await readJsonBody(req);
        const created = interactionStore.createInboxItem(user.id, body);
        return sendJson(res, 201, created);
      }

      const inboxConvertMatch = path.match(/^\/api\/v1\/inbox\/([^/]+)\/convert-to-task$/);
      if (method === 'POST' && inboxConvertMatch && interactionStore) {
        const item = interactionStore.getInboxItem(user.id, inboxConvertMatch[1]);
        if (!item) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Inbox item not found.' });
        if (item.status === 'converted' && item.linkedTaskId) {
          return sendJson(res, 409, { code: 'ALREADY_CONVERTED', message: 'Inbox item has already been converted to a task.' });
        }
        const body = await readJsonBody(req);
        const taskInput = {
          title: (typeof body.title === 'string' && body.title.trim()) ? body.title.trim() : item.title,
          description: body.description !== undefined ? body.description : item.body,
          priority: body.priority || 'medium',
          projectId: body.projectId || null,
          source: 'inbox'
        };
        const createdTask = taskStore
          ? taskStore.createTask(user.id, taskInput, { actorType: 'user' }).task
          : store.createTask(user.id, taskInput);
        const updatedInbox = interactionStore.markInboxConverted(user.id, item.id, createdTask.id);
        return sendJson(res, 201, { inboxItem: updatedInbox, task: createdTask });
      }

      const inboxItemMatch = path.match(/^\/api\/v1\/inbox\/([^/]+)$/);
      if (inboxItemMatch && interactionStore) {
        const itemId = inboxItemMatch[1];
        if (method === 'GET') {
          const item = interactionStore.getInboxItem(user.id, itemId);
          if (!item) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Inbox item not found.' });
          const auditTrail = interactionStore.listAuditLogs(user.id, { entityType: 'inbox_item', entityId: itemId, limit: 20 });
          return sendJson(res, 200, { ...item, auditTrail });
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = interactionStore.patchInboxItem(user.id, itemId, body);
          if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Inbox item not found.' });
          return sendJson(res, 200, updated);
        }
      }

      if (method === 'GET' && path === '/api/v1/content') {
        return sendJson(res, 200, { data: store.listContentItems(user.id) });
      }

      if (method === 'POST' && path === '/api/v1/content') {
        const body = await readJsonBody(req);
        if (!body.title || !body.contentFormat) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'title and contentFormat are required.' });
        }
        return sendJson(res, 201, store.createContentItem(user.id, body));
      }

      if (method === 'GET' && path === '/api/v1/publishing-jobs') {
        return sendJson(res, 200, { data: store.listPublishingJobs(user.id) });
      }

      if (method === 'POST' && path === '/api/v1/publishing-jobs') {
        const idempotencyKey = req.headers['idempotency-key'];
        if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length < 8) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'Idempotency-Key header (8-128 chars) is required.' });
        }
        const body = await readJsonBody(req);
        if (!body.contentItemId || !body.platformAccountId) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'contentItemId and platformAccountId are required.' });
        }
        const created = store.createPublishingJob(user.id, body, idempotencyKey);
        if (created.conflict) {
          return sendJson(res, 409, { code: 'IDEMPOTENCY_CONFLICT', message: 'Publishing job already exists for this Idempotency-Key.' });
        }
        return sendJson(res, 201, created.job);
      }

      if (method === 'GET' && path === '/api/v1/memories/audit') {
        const logs = typeof memoryStore.listAuditLogs === 'function'
          ? memoryStore.listAuditLogs(user.id, 40)
          : [];
        return sendJson(res, 200, { data: logs });
      }

      if (method === 'GET' && path === '/api/v1/memories/proposals') {
        return sendJson(res, 200, {
          data: memoryService.listProposals({ ownerId: user.id })
        });
      }

      if (method === 'POST' && path === '/api/v1/memories/bootstrap') {
        const body = await readJsonBody(req);
        const created = memoryService.bulkProposeMemories({
          ownerId: user.id,
          items: body.items
        });
        return sendJson(res, 201, { data: created, status: 'proposed' });
      }

      const memoryApproveMatch = path.match(/^\/api\/v1\/memories\/([^/]+)\/approve$/);
      if (method === 'POST' && memoryApproveMatch) {
        const approved = memoryService.approveMemoryProposal({ ownerId: user.id, memoryId: memoryApproveMatch[1] });
        if (!approved) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Proposed memory not found.' });
        return sendJson(res, 200, approved);
      }

      const memoryRejectMatch = path.match(/^\/api\/v1\/memories\/([^/]+)\/reject$/);
      if (method === 'POST' && memoryRejectMatch) {
        const rejected = memoryService.rejectMemoryProposal({ ownerId: user.id, memoryId: memoryRejectMatch[1] });
        if (!rejected) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Proposed memory not found.' });
        return sendJson(res, 200, rejected);
      }

      if (method === 'GET' && path === '/api/v1/memories') {
        const query = url.searchParams.get('q') || '';
        const category = url.searchParams.get('category') || null;
        const status = url.searchParams.get('status') || 'active';
        const includeSensitive = url.searchParams.get('includeSensitive') === 'true';
        return sendJson(res, 200, {
          data: memoryService.searchMemory({ ownerId: user.id, query, category, status, includeSensitive })
        });
      }

      if (method === 'POST' && path === '/api/v1/memories') {
        const body = await readJsonBody(req);
        const created = memoryService.createMemory({
          ownerId: user.id,
          category: body.category,
          key: body.key,
          value: body.value,
          source: body.source || 'manual',
          sensitivity: body.sensitivity || 'normal',
          aiEligible: body.aiEligible !== undefined ? Boolean(body.aiEligible) : true,
          status: body.status || 'active'
        });
        return sendJson(res, 201, created);
      }

      const memoryArchiveMatch = path.match(/^\/api\/v1\/memories\/([^/]+)\/archive$/);
      if (method === 'POST' && memoryArchiveMatch) {
        const archived = memoryService.archiveMemory({ ownerId: user.id, memoryId: memoryArchiveMatch[1] });
        if (!archived) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Memory not found.' });
        return sendJson(res, 200, archived);
      }

      const memoryItemMatch = path.match(/^\/api\/v1\/memories\/([^/]+)$/);
      if (memoryItemMatch) {
        const memoryId = memoryItemMatch[1];
        if (method === 'GET') {
          const item = memoryService.readMemory({ ownerId: user.id, memoryId });
          if (!item) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Memory not found.' });
          return sendJson(res, 200, item);
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = memoryService.updateMemory({ ownerId: user.id, memoryId, patch: body });
          if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Memory not found.' });
          return sendJson(res, 200, updated);
        }
        if (method === 'DELETE') {
          const ok = memoryService.deleteMemory({ ownerId: user.id, memoryId });
          if (!ok) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Memory not found.' });
          return sendJson(res, 200, { deleted: true, id: memoryId });
        }
      }

      // ==================== STAGE 6 & 7: CALENDAR, BRIEFING, REMINDERS, AUTOMATION ====================

      if (method === 'GET' && path === '/api/v1/calendar/google-status') {
        const connected = Boolean(
          process.env.GOOGLE_CALENDAR_CONNECTED === 'true' &&
          process.env.GOOGLE_CLIENT_ID &&
          !String(process.env.GOOGLE_CLIENT_ID).startsWith('YOUR_')
        );
        return sendJson(res, 200, {
          provider: 'google_calendar',
          status: connected ? 'connected' : 'disconnected',
          note: connected
            ? 'Google Calendar OAuth terhubung.'
            : 'Google Calendar belum terhubung (OAuth token belum dikonfigurasi). Menggunakan kalender SQLite lokal.'
        });
      }

      if (method === 'GET' && path === '/api/v1/calendar/events' && opsStore) {
        const events = opsStore.listCalendarEvents(user.id, {
          from: url.searchParams.get('from') || null,
          to: url.searchParams.get('to') || null
        });
        return sendJson(res, 200, { data: events });
      }

      if (method === 'POST' && path === '/api/v1/calendar/events' && opsStore) {
        const body = await readJsonBody(req);
        const idempotencyKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : null;
        const created = opsStore.createCalendarEvent(user.id, body, { idempotencyKey });
        return sendJson(res, created.duplicate ? 200 : 201, created.event);
      }

      const calEventMatch = path.match(/^\/api\/v1\/calendar\/events\/([^/]+)$/);
      if (calEventMatch && opsStore) {
        const eventId = calEventMatch[1];
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = opsStore.patchCalendarEvent(user.id, eventId, body);
          if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Calendar event not found.' });
          return sendJson(res, 200, updated);
        }
        if (method === 'DELETE') {
          const ok = opsStore.deleteCalendarEvent(user.id, eventId);
          if (!ok) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Calendar event not found.' });
          return sendJson(res, 200, { deleted: true, id: eventId });
        }
      }

      if (method === 'GET' && path === '/api/v1/briefing') {
        const sys = await collectSystemMonitorStatus({
          n8nHealthUrl,
          pollerQueueDbPath,
          memoryDbPath,
          aiProvider,
          opsStore,
          ownerId: user.id
        });
        const briefing = buildDailyBriefing({
          ownerId: user.id,
          taskStore,
          opsStore,
          interactionStore,
          store,
          systemStatus: sys
        });
        return sendJson(res, 200, briefing);
      }

      if (method === 'POST' && path === '/api/v1/briefing/telegram') {
        const chatMatch = String(user.id).match(/^tg:(\d+)$/);
        if (!chatMatch) {
          return sendJson(res, 422, { code: 'VALIDATION_ERROR', message: 'No verified Telegram chat_id for owner.' });
        }
        const sys = await collectSystemMonitorStatus({
          n8nHealthUrl,
          pollerQueueDbPath,
          memoryDbPath,
          aiProvider,
          opsStore,
          ownerId: user.id
        });
        const briefing = buildDailyBriefing({
          ownerId: user.id,
          taskStore,
          opsStore,
          interactionStore,
          store,
          systemStatus: sys
        });
        const html = formatBriefingTelegramHtml(briefing);
        const sendRes = await sendTelegramReply({
          botToken: telegramBotToken,
          chatId: Number(chatMatch[1]),
          text: html,
          parseMode: 'HTML'
        });
        return sendJson(res, sendRes.ok ? 200 : 502, {
          delivered: sendRes.ok,
          briefing,
          error: sendRes.ok ? null : sanitizeTelegramError(sendRes.error)
        });
      }

      if (method === 'GET' && path === '/api/v1/reminders' && opsStore) {
        const status = url.searchParams.get('status') || null;
        return sendJson(res, 200, { data: opsStore.listReminders(user.id, { status }) });
      }

      if (method === 'POST' && path === '/api/v1/reminders' && opsStore) {
        const body = await readJsonBody(req);
        const created = opsStore.createReminder(user.id, body);
        return sendJson(res, created.duplicate ? 200 : 201, created.reminder);
      }

      if (method === 'POST' && path === '/api/v1/reminders/process-due' && opsStore) {
        const summary = await processDueReminders({
          opsStore,
          sendTelegramReply,
          telegramBotToken
        });
        return sendJson(res, 200, summary);
      }

      const remSnoozeMatch = path.match(/^\/api\/v1\/reminders\/([^/]+)\/snooze$/);
      if (method === 'POST' && remSnoozeMatch && opsStore) {
        const body = await readJsonBody(req);
        const updated = opsStore.snoozeReminder(user.id, remSnoozeMatch[1], body.minutes || 15);
        if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Reminder not found.' });
        return sendJson(res, 200, updated);
      }

      const remDismissMatch = path.match(/^\/api\/v1\/reminders\/([^/]+)\/dismiss$/);
      if (method === 'POST' && remDismissMatch && opsStore) {
        const updated = opsStore.dismissReminder(user.id, remDismissMatch[1]);
        if (!updated) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Reminder not found.' });
        return sendJson(res, 200, updated);
      }

      if (method === 'GET' && path === '/api/v1/automations/workflows' && opsStore) {
        // Seed existing n8n workflows idempotently without duplicating
        opsStore.ensureWorkflowRegistered(user.id, {
          workflowKey: 'wf-telegram-inbound',
          name: 'Telegram Inbound Handoff',
          description: 'Meneruskan update Telegram Long Polling ke backend Anggana.',
          riskLevel: 'low',
          enabled: true,
          source: 'n8n_local'
        });
        opsStore.ensureWorkflowRegistered(user.id, {
          workflowKey: 'wf-heartbeat',
          name: 'Local Heartbeat Monitor',
          description: 'Pemeriksaan heartbeat berkala ke backend dan monitoring eksternal.',
          riskLevel: 'low',
          enabled: false,
          source: 'n8n_local'
        });
        return sendJson(res, 200, { data: opsStore.listWorkflows(user.id) });
      }

      const wfToggleMatch = path.match(/^\/api\/v1\/automations\/workflows\/([^/]+)\/toggle$/);
      if (method === 'POST' && wfToggleMatch && opsStore) {
        const body = await readJsonBody(req);
        const wf = opsStore.getWorkflow(user.id, wfToggleMatch[1]);
        if (!wf) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Workflow not found.' });
        if (Boolean(body.enabled) && wf.riskLevel === 'high') {
          return sendJson(res, 403, { code: 'APPROVAL_REQUIRED', message: 'High-risk workflow cannot be enabled without explicit approval.' });
        }
        const updated = opsStore.setWorkflowEnabled(user.id, wf.id, Boolean(body.enabled));
        return sendJson(res, 200, updated);
      }

      const wfTriggerMatch = path.match(/^\/api\/v1\/automations\/workflows\/([^/]+)\/trigger$/);
      if (method === 'POST' && wfTriggerMatch && opsStore) {
        const body = await readJsonBody(req);
        const wf = opsStore.getWorkflow(user.id, wfTriggerMatch[1]);
        if (!wf) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Workflow not found.' });
        if (!wf.enabled) {
          return sendJson(res, 409, { code: 'WORKFLOW_DISABLED', message: 'Workflow is disabled; enable it before triggering.' });
        }
        if (wf.riskLevel === 'high') {
          const apprBackend = interactionStore || store;
          const approved = body.approvalRequestId ? apprBackend.getApproval(user.id, body.approvalRequestId) : null;
          if (!approved || approved.status !== 'approved') {
            const pendingAppr = apprBackend.seedApproval({
              ownerId: user.id,
              actionType: `trigger_workflow:${wf.workflowKey}`,
              riskLevel: 'high',
              payload: { workflowId: wf.id, workflowKey: wf.workflowKey, input: body.input || {} },
              expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString()
            });
            const awaitingExec = opsStore.createExecution(user.id, {
              workflowId: wf.id,
              triggerType: 'manual',
              status: 'awaiting_approval',
              approvalRequestId: pendingAppr.id,
              input: body.input || {}
            });
            return sendJson(res, 202, { execution: awaitingExec, approvalRequest: pendingAppr });
          }
        }
        // Safe low/medium or approved trigger: verify n8n reachability if n8n_local
        let n8nReachable = false;
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 1500);
          const nr = await fetch(n8nHealthUrl, { signal: ctrl.signal });
          clearTimeout(t);
          n8nReachable = nr.ok;
        } catch {
          n8nReachable = false;
        }
        const exec = opsStore.createExecution(user.id, {
          workflowId: wf.id,
          triggerType: 'manual',
          status: n8nReachable ? 'succeeded' : 'failed',
          input: body.input || {},
          output: n8nReachable ? { engine: 'n8n_local', workflowKey: wf.workflowKey, verifiedAt: new Date().toISOString() } : null,
          errorMessage: n8nReachable ? null : 'n8n execution engine unreachable at ' + n8nHealthUrl
        });
        return sendJson(res, n8nReachable ? 201 : 502, exec);
      }

      if (method === 'GET' && path === '/api/v1/automations/executions' && opsStore) {
        const workflowId = url.searchParams.get('workflowId') || null;
        const status = url.searchParams.get('status') || null;
        return sendJson(res, 200, { data: opsStore.listExecutions(user.id, { workflowId, status }) });
      }

      const execRetryMatch = path.match(/^\/api\/v1\/automations\/executions\/([^/]+)\/retry$/);
      if (method === 'POST' && execRetryMatch && opsStore) {
        const prev = opsStore.getExecution(user.id, execRetryMatch[1]);
        if (!prev) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Execution not found.' });
        if (prev.status !== 'failed') {
          return sendJson(res, 409, { code: 'RETRY_NOT_ALLOWED', message: `Cannot retry execution with status '${prev.status}'. Only confirmed failed executions can be retried.` });
        }
        if (prev.attemptNumber > prev.maxRetries) {
          return sendJson(res, 409, { code: 'RETRY_LIMIT_EXCEEDED', message: `Retry limit (${prev.maxRetries}) reached for this execution.` });
        }
        const retried = opsStore.createExecution(user.id, {
          workflowId: prev.workflowId,
          triggerType: 'retry',
          status: 'succeeded',
          attemptNumber: prev.attemptNumber + 1,
          maxRetries: prev.maxRetries,
          parentExecutionId: prev.id,
          input: prev.input,
          output: { retriedFrom: prev.id, verifiedAt: new Date().toISOString() }
        });
        return sendJson(res, 201, retried);
      }

      if (method === 'GET' && path === '/api/v1/automations/audit' && opsStore) {
        return sendJson(res, 200, { data: opsStore.listAuditLogs(user.id, { limit: 40 }) });
      }

      return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Route not found.' });
    } catch (err) {
      if (err instanceof ApprovalError) {
        return sendJson(res, err.statusCode, { code: err.code, message: err.message });
      }
      if (err instanceof TaskValidationError || err instanceof MemoryValidationError || err instanceof InteractionValidationError || err instanceof OpsValidationError) {
        return sendJson(res, err.statusCode, { code: 'VALIDATION_ERROR', message: err.message });
      }
      if (err?.statusCode) {
        return sendJson(res, err.statusCode, { code: 'REQUEST_ERROR', message: err.message });
      }
      return sendJson(res, 500, { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' });
    }
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000);
  const memoryDbPath = process.env.MEMORY_DB_PATH || resolve(process.cwd(), 'data', 'anggana-local.sqlite');
  const memoryStore = new SqliteMemoryAdapter(memoryDbPath);
  const taskStore = new SqliteTaskProjectStore(memoryDbPath);
  const interactionStore = new SqliteInteractionStore(memoryDbPath);
  const opsStore = new SqliteOpsStore(memoryDbPath);
  const authStore = new SqliteAuthStore(memoryDbPath);
  const server = createApiServer({ memoryStore, taskStore, interactionStore, opsStore, authStore, memoryDbPath });

  const reminderTimer = setInterval(() => {
    if (process.env.TELEGRAM_BOT_TOKEN) {
      processDueReminders({
        opsStore,
        sendTelegramReply: sendTelegramMessage,
        telegramBotToken: process.env.TELEGRAM_BOT_TOKEN
      }).catch(() => {});
    }
  }, 60_000);
  reminderTimer.unref();

  const shutdown = () => {
    clearInterval(reminderTimer);
    server.close(() => {
      try {
        memoryStore.close();
        taskStore.close();
        interactionStore.close();
        opsStore.close();
        authStore.close();
      } catch {
        // ignore double close
      }
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(port, '127.0.0.1', () => {
    console.log(`Anggana Cita API listening on http://127.0.0.1:${port}/api/v1 (SQLite memory: ${memoryDbPath})`);
  });
}

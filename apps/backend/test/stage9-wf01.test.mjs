import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApiServer } from '../src/server.mjs';
import { SqliteMemoryAdapter } from '../src/memory/sqlite-memory-adapter.mjs';
import { SqliteTaskProjectStore } from '../src/store/sqlite-task-store.mjs';
import { SqliteInteractionStore } from '../src/store/sqlite-interaction-store.mjs';
import { SqliteOpsStore } from '../src/store/sqlite-ops-store.mjs';
import { SqliteAuthStore } from '../src/security/auth-service.mjs';

function makeTempDb() {
  const dir = mkdtempSync(join(tmpdir(), 'anggana-stage9-'));
  return { dir, dbPath: join(dir, 'test.sqlite') };
}

test('Stage 9.2: Automation Job Contract (atomic claim, lease expiry, reconciliation, retry limit, restart)', async () => {
  const { dir, dbPath } = makeTempDb();
  try {
    const ops1 = new SqliteOpsStore(dbPath);
    const enq1 = ops1.enqueueAutomationJob({
      ownerId: 'tg:1325000916',
      jobType: 'task_deadline_check',
      payload: { taskId: 't-1', title: 'Audit' },
      maxAttempts: 2,
      idempotencyKey: 'task-job:t-1'
    });
    assert.equal(enq1.duplicate, false);
    const enqDup = ops1.enqueueAutomationJob({
      ownerId: 'tg:1325000916',
      jobType: 'task_deadline_check',
      payload: { taskId: 't-1', title: 'Audit' },
      maxAttempts: 2,
      idempotencyKey: 'task-job:t-1'
    });
    assert.equal(enqDup.duplicate, true);
    assert.equal(enqDup.job.id, enq1.job.id);

    // Worker 1 claims the job; Worker 2 cannot claim the same job
    const c1 = ops1.claimAutomationJobs({ workerId: 'w-1', limit: 1, jobTypes: ['task_deadline_check'], leaseSeconds: 60 });
    const c2 = ops1.claimAutomationJobs({ workerId: 'w-2', limit: 1, jobTypes: ['task_deadline_check'], leaseSeconds: 60 });
    assert.equal(c1.length, 1);
    assert.equal(c2.length, 0);

    // Ownership mismatch rejected
    const mismatch = ops1.completeAutomationJob(c1[0].id, { workerId: 'w-2', status: 'succeeded' });
    assert.equal(mismatch.conflict, true);
    assert.equal(mismatch.code, 'LEASE_OWNERSHIP_MISMATCH');

    // Lease expiration + reconciliation requeues job (attempt 1 < max 2)
    const future = new Date(Date.now() + 120_000);
    const rec = ops1.reconcileExpiredLeases(future);
    assert.equal(rec.requeued, 1);

    // Worker 2 claims attempt 2 and completes succeeded
    const c3 = ops1.claimAutomationJobs({ workerId: 'w-2', limit: 1, jobTypes: ['task_deadline_check'] });
    assert.equal(c3.length, 1);
    assert.equal(c3[0].attemptCount, 2);

    const comp = ops1.completeAutomationJob(c3[0].id, {
      workerId: 'w-2',
      status: 'succeeded',
      result: { ok: true }
    });
    assert.equal(comp.conflict, false);
    assert.equal(comp.job.status, 'succeeded');

    // Idempotent completion replay
    const compDup = ops1.completeAutomationJob(c3[0].id, { workerId: 'w-2', status: 'succeeded' });
    assert.equal(compDup.duplicate, true);
    ops1.close();

    // Verify persistence across restart
    const ops2 = new SqliteOpsStore(dbPath);
    const persisted = ops2.getAutomationJob(c3[0].id);
    assert.equal(persisted.status, 'succeeded');
    assert.equal(persisted.result.ok, true);
    ops2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Stage 9.2: ServiceBearer routes isolated from UserBearer & Family Compass, plus WF-01 job flow', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);
  const opsStore = new SqliteOpsStore(dbPath);
  const authStore = new SqliteAuthStore(dbPath);

  const sentReplies = [];
  const server = createApiServer({
    memoryStore,
    taskStore,
    interactionStore,
    opsStore,
    authStore,
    memoryDbPath: dbPath,
    serviceToken: 'svc-stage9-secret',
    allowedTelegramUserIds: [1325000916],
    sendTelegramReply: async ({ chatId, text }) => {
      sentReplies.push({ chatId, text });
      return { ok: true };
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/v1`;
  const svcHeaders = { Authorization: 'Bearer svc-stage9-secret', 'Content-Type': 'application/json' };
  const userHeaders = { Authorization: 'Bearer dev-user:tg:1325000916', 'Content-Type': 'application/json' };

  try {
    // 1. ServiceBearer CANNOT access Family Compass or user routes
    const svcFamily = await fetch(`${base}/family-compass`, { headers: svcHeaders });
    assert.equal(svcFamily.status, 401);
    const userInternal = await fetch(`${base}/internal/system/status`, { headers: userHeaders });
    assert.equal(userInternal.status, 401);

    // 2. ServiceBearer CAN access scoped internal routes
    const sysRes = await fetch(`${base}/internal/system/status`, { headers: svcHeaders });
    assert.equal(sysRes.status, 200);
    const hbRes = await fetch(`${base}/internal/system/heartbeat`, { method: 'POST', headers: svcHeaders });
    assert.equal(hbRes.status, 200);
    const briefRes = await fetch(`${base}/internal/briefing/telegram`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ ownerId: 'tg:1325000916' })
    });
    assert.equal(briefRes.status, 200);

    // 3. Telegram @aji task -> creates task + enqueues job -> claim -> complete -> notify
    const tgRes = await fetch(`${base}/internal/telegram-updates`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({
        updateId: 99501,
        updateType: 'message',
        telegramUserId: 1325000916,
        chatId: 1325000916,
        payload: { message: { from: { id: 1325000916 }, chat: { id: 1325000916 }, text: '@aji task Uji WF01 Live' } }
      })
    });
    assert.equal(tgRes.status, 202);

    // Task visible on Dashboard endpoint
    const tasksList = await (await fetch(`${base}/tasks`, { headers: userHeaders })).json();
    assert.equal(tasksList.data.length, 1);
    assert.equal(tasksList.data[0].title, 'Uji WF01 Live');

    // Claim & Complete via internal API
    const claimRes = await (await fetch(`${base}/internal/automation-jobs/claim`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01', limit: 1, jobTypes: ['task_deadline_check'] })
    })).json();
    assert.equal(claimRes.data.length, 1);
    assert.equal(claimRes.data[0].payload.title, 'Uji WF01 Live');

    const compRes = await fetch(`${base}/internal/automation-jobs/${claimRes.data[0].id}/complete`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01', status: 'succeeded', result: { evaluatedBy: 'wf01' } })
    });
    assert.equal(compRes.status, 200);
    assert.equal((await compRes.json()).status, 'succeeded');
  } finally {
    server.close();
    memoryStore.close();
    taskStore.close();
    interactionStore.close();
    opsStore.close();
    authStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Stage 9.2.1: Real task/project evaluation, error handling, retry exhaustion, and notification dedup', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);
  const opsStore = new SqliteOpsStore(dbPath);
  const authStore = new SqliteAuthStore(dbPath);

  const sentReplies = [];
  const server = createApiServer({
    memoryStore,
    taskStore,
    interactionStore,
    opsStore,
    authStore,
    memoryDbPath: dbPath,
    serviceToken: 'svc-stage921-secret',
    allowedTelegramUserIds: [1325000916],
    sendTelegramReply: async ({ chatId, text }) => {
      sentReplies.push({ chatId, text });
      return { ok: true };
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/v1`;
  const svcHeaders = { Authorization: 'Bearer svc-stage921-secret', 'Content-Type': 'application/json' };

  try {
    // 1. Overdue task -> evaluate returns isOverdue=true, shouldNotify=true
    const overdueTask = taskStore.createTask('tg:1325000916', {
      title: 'Laporan Pajak',
      priority: 'high',
      dueAt: new Date(Date.now() - 3600_000).toISOString()
    }).task;
    const job1 = opsStore.enqueueAutomationJob({
      ownerId: 'tg:1325000916',
      jobType: 'task_deadline_check',
      payload: { taskId: overdueTask.id, title: overdueTask.title },
      maxAttempts: 2,
      idempotencyKey: `eval:${overdueTask.id}`
    }).job;

    const claimed = await (await fetch(`${base}/internal/automation-jobs/claim`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01', limit: 1, jobTypes: ['task_deadline_check'] })
    })).json();
    assert.equal(claimed.data.length, 1);

    // Notification BEFORE completion must be rejected (409 JOB_NOT_SUCCEEDED)
    const earlyNotify = await fetch(`${base}/internal/telegram/notify`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ ownerId: 'tg:1325000916', jobId: job1.id, message: 'Early' })
    });
    assert.equal(earlyNotify.status, 409);

    // Evaluate returns actual overdue result
    const evalRes = await fetch(`${base}/internal/automation-jobs/${job1.id}/evaluate-task-project`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01' })
    });
    assert.equal(evalRes.status, 200);
    const evalJson = await evalRes.json();
    assert.equal(evalJson.evaluation.isOverdue, true);
    assert.equal(evalJson.shouldNotify, true);

    // Complete succeeded with evaluation payload
    const compOk = await fetch(`${base}/internal/automation-jobs/${job1.id}/complete`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01', status: 'succeeded', result: evalJson.evaluation })
    });
    assert.equal(compOk.status, 200);

    // First notify succeeds; second notify for same jobId is skipped (no duplicate!)
    const n1 = await (await fetch(`${base}/internal/telegram/notify`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ ownerId: 'tg:1325000916', jobId: job1.id, message: evalJson.notifyMessage })
    })).json();
    assert.equal(n1.delivered, true);

    const n2 = await (await fetch(`${base}/internal/telegram/notify`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ ownerId: 'tg:1325000916', jobId: job1.id, message: evalJson.notifyMessage })
    })).json();
    assert.equal(n2.delivered, false);
    assert.equal(n2.skippedDuplicate, true);
    assert.equal(sentReplies.length, 1);

    // 2. Missing task -> evaluate returns 404 retryable=false -> complete failed permanently
    const badJob = opsStore.enqueueAutomationJob({
      ownerId: 'tg:1325000916',
      jobType: 'task_deadline_check',
      payload: { taskId: 'missing-task-id' },
      maxAttempts: 2
    }).job;
    await fetch(`${base}/internal/automation-jobs/claim`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01', limit: 1, jobTypes: ['task_deadline_check'] })
    });
    const badEval = await fetch(`${base}/internal/automation-jobs/${badJob.id}/evaluate-task-project`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01' })
    });
    assert.equal(badEval.status, 404);
    const badEvalJson = await badEval.json();
    assert.equal(badEvalJson.retryable, false);

    const badComp = await (await fetch(`${base}/internal/automation-jobs/${badJob.id}/complete`, {
      method: 'POST',
      headers: svcHeaders,
      body: JSON.stringify({ workerId: 'n8n-wf01', status: 'failed', retryable: false, errorMessage: badEvalJson.message })
    })).json();
    assert.equal(badComp.status, 'failed');
  } finally {
    server.close();
    memoryStore.close();
    taskStore.close();
    interactionStore.close();
    opsStore.close();
    authStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

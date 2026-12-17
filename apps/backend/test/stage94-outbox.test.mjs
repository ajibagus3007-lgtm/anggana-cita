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
  const dir = mkdtempSync(join(tmpdir(), 'anggana-stage94-'));
  return { dir, dbPath: join(dir, 'test.sqlite') };
}

test('Stage 9.4 T1-T3, T6-T9, T10-T11: Transactional Outbox, Lease, Backoff, Restart & Callback Idempotency', () => {
  const { dir, dbPath } = makeTempDb();
  try {
    const ops1 = new SqliteOpsStore(dbPath);

    // T10 & T11: Callback failed replay deterministic + fingerprint mismatch rejected
    const jobFail = ops1.enqueueAutomationJob({
      ownerId: 'tg:1325000916',
      jobType: 'task_deadline_check',
      payload: { taskId: 't-fail' },
      maxAttempts: 3
    }).job;
    ops1.claimAutomationJobs({ workerId: 'w1', limit: 1, jobTypes: ['task_deadline_check'] });

    const cbFail1 = ops1.completeAutomationJob(jobFail.id, {
      workerId: 'w1',
      status: 'failed',
      errorMessage: 'Transient eval err',
      retryable: true,
      idempotencyKey: 'cb-fail-attempt-1'
    });
    assert.equal(cbFail1.conflict, false);
    assert.equal(cbFail1.job.status, 'pending'); // requeued!

    // Replay identical failed callback AFTER job is already 'pending' -> deterministic replay!
    const cbFailReplay = ops1.completeAutomationJob(jobFail.id, {
      workerId: 'w1',
      status: 'failed',
      errorMessage: 'Transient eval err',
      retryable: true,
      idempotencyKey: 'cb-fail-attempt-1'
    });
    assert.equal(cbFailReplay.conflict, false);
    assert.equal(cbFailReplay.duplicate, true);
    assert.equal(cbFailReplay.job.status, 'pending');

    // T11: Different payload with same idempotencyKey -> 409 CALLBACK_PAYLOAD_MISMATCH
    const cbMismatch = ops1.completeAutomationJob(jobFail.id, {
      workerId: 'w1',
      status: 'succeeded',
      result: { tampered: true },
      idempotencyKey: 'cb-fail-attempt-1'
    });
    assert.equal(cbMismatch.conflict, true);
    assert.equal(cbMismatch.code, 'CALLBACK_PAYLOAD_MISMATCH');

    // T1: Outbox atomic creation on job completion
    const jobOk = ops1.enqueueAutomationJob({
      ownerId: 'tg:1325000916',
      jobType: 'task_deadline_check',
      payload: { taskId: 't-ok' }
    }).job;
    ops1.claimAutomationJobs({ workerId: 'w1', limit: 5, jobTypes: ['task_deadline_check'] });
    const compOk = ops1.completeAutomationJob(jobOk.id, {
      workerId: 'w1',
      status: 'succeeded',
      result: { ok: true },
      idempotencyKey: 'cb-ok-1',
      outboxEvent: {
        eventType: 'telegram_notification',
        idempotencyKey: `wf01-notify:${jobOk.id}`,
        payload: { message: 'Task due soon' }
      }
    });
    assert.equal(compOk.job.outbox.status, 'pending');

    // T2: Duplicate outbox idempotency key does not create second row
    const dupOut = ops1.enqueueOutboxNotification({
      ownerId: 'tg:1325000916',
      idempotencyKey: `wf01-notify:${jobOk.id}`,
      payload: { message: 'Task due soon' }
    });
    assert.equal(dupOut.duplicate, true);
    assert.equal(dupOut.outbox.id, compOk.job.outbox.id);

    // T3: Two workers claim outbox concurrently -> only 1 wins
    const oc1 = ops1.claimOutboxNotifications({ workerId: 'out-w1', limit: 1, leaseSeconds: 30 });
    const oc2 = ops1.claimOutboxNotifications({ workerId: 'out-w2', limit: 1, leaseSeconds: 30 });
    assert.equal(oc1.length, 1);
    assert.equal(oc2.length, 0);

    // T8: Lease expiration & reconciliation
    const future = new Date(Date.now() + 60_000);
    const rec = ops1.reconcileOutboxLeases(future);
    assert.equal(rec.requeued, 1);

    // T6 & T7: Close and reopen store (restart) -> outbox survives and can be claimed & retried
    ops1.close();
    const ops2 = new SqliteOpsStore(dbPath);
    const oc3 = ops2.claimOutboxNotifications({ workerId: 'out-w2', limit: 1, now: future });
    assert.equal(oc3.length, 1);
    assert.equal(oc3[0].attemptCount, 2);

    // T9: Exhaust maxAttempts (set max_attempts = 2 on this test row) -> fail permanently
    ops2.db.prepare('UPDATE notification_outbox SET max_attempts = 2 WHERE id = ?').run(oc3[0].id);
    const failedFinal = ops2.failOutboxNotification(oc3[0].id, {
      workerId: 'out-w2',
      errorMessage: 'Telegram 503 exhausted',
      retryable: true,
      now: future
    });
    assert.equal(failedFinal.outbox.status, 'failed');
    ops2.close();
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('Stage 9.4 T4, T5, T12, T13, T14: HTTP Outbox APIs, Telegram Fail/Retry, Auth, and Dedup', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);
  const opsStore = new SqliteOpsStore(dbPath);
  const authStore = new SqliteAuthStore(dbPath);

  let telegramShouldFail = true;
  let sentMessages = [];
  const server = createApiServer({
    memoryStore, taskStore, interactionStore, opsStore, authStore, memoryDbPath: dbPath,
    serviceToken: 'svc-94-secret',
    sendTelegramReply: async ({ chatId, text }) => {
      if (telegramShouldFail) return { ok: false, error: '503 Telegram down' };
      sentMessages.push({ chatId, text });
      return { ok: true };
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const svcHeaders = { Authorization: 'Bearer svc-94-secret', 'Content-Type': 'application/json' };
  const userHeaders = { Authorization: 'Bearer dev-user:tg:1325000916', 'Content-Type': 'application/json' };

  try {
    // T12: UserBearer rejected on outbox internal endpoints
    const unauth = await fetch(`${base}/internal/notification-outbox/claim`, {
      method: 'POST',
      headers: userHeaders,
      body: JSON.stringify({ workerId: 'x' })
    });
    assert.equal(unauth.status, 401);

    // Seed job -> claim -> complete with outboxEvent
    const task = taskStore.createTask('tg:1325000916', { title: 'Outbox Live Test', priority: 'urgent' }).task;
    const job = opsStore.enqueueAutomationJob({
      ownerId: 'tg:1325000916',
      jobType: 'task_deadline_check',
      payload: { taskId: task.id }
    }).job;
    await fetch(`${base}/internal/automation-jobs/claim`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ workerId: 'n8n-wf01', limit: 1, jobTypes: ['task_deadline_check'] })
    });
    await fetch(`${base}/internal/automation-jobs/${job.id}/complete`, {
      method: 'POST',
      headers: { ...svcHeaders, 'Idempotency-Key': 'cb-t14-1' },
      body: JSON.stringify({
        workerId: 'n8n-wf01',
        status: 'succeeded',
        result: { evaluated: true },
        outboxEvent: { eventType: 'telegram_notification', idempotencyKey: `wf01:${job.id}`, payload: { message: 'Urgent Task' } }
      })
    });

    // Claim outbox -> T4: Telegram fails -> fail endpoint sets pending with backoff (NOT delivered!)
    const oc1 = await (await fetch(`${base}/internal/notification-outbox/claim`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ workerId: 'out-w1', limit: 1 })
    })).json();
    assert.equal(oc1.data.length, 1);
    const outId = oc1.data[0].id;

    // T12: Wrong worker rejected
    const wrongWorker = await fetch(`${base}/internal/notification-outbox/${outId}/complete`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ workerId: 'wrong-w' })
    });
    assert.equal(wrongWorker.status, 409);

    const notifyFail = await fetch(`${base}/internal/telegram/notify`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ ownerId: 'tg:1325000916', outboxId: outId, message: 'Urgent Task' })
    });
    assert.equal(notifyFail.status, 502);

    const failRes = await (await fetch(`${base}/internal/notification-outbox/${outId}/fail`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ workerId: 'out-w1', errorMessage: '503 Telegram down', retryable: true })
    })).json();
    assert.equal(failRes.status, 'pending'); // Ready for retry, NOT marked delivered!

    // Make next_attempt_at immediate for retry test, turn Telegram back ON
    opsStore.db.prepare('UPDATE notification_outbox SET next_attempt_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), outId);
    telegramShouldFail = false;

    const oc2 = await (await fetch(`${base}/internal/notification-outbox/claim`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ workerId: 'out-w1', limit: 1 })
    })).json();
    assert.equal(oc2.data.length, 1);

    const notifyOk = await (await fetch(`${base}/internal/telegram/notify`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ ownerId: 'tg:1325000916', outboxId: outId, message: 'Urgent Task' })
    })).json();
    assert.equal(notifyOk.delivered, true);
    assert.equal(sentMessages.length, 1);

    const compOut = await (await fetch(`${base}/internal/notification-outbox/${outId}/complete`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ workerId: 'out-w1' })
    })).json();
    assert.equal(compOut.status, 'delivered');

    // T13: Delivered outbox cannot be re-sent
    const dupNotify = await (await fetch(`${base}/internal/telegram/notify`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ ownerId: 'tg:1325000916', outboxId: outId, message: 'Urgent Task' })
    })).json();
    assert.equal(dupNotify.delivered, false);
    assert.equal(dupNotify.skippedDuplicate, true);
    assert.equal(sentMessages.length, 1);

    // T5: Simulate Telegram sent, DB complete failed -> lease expires -> reconcile -> at-least-once resend
    const outB = opsStore.enqueueOutboxNotification({
      ownerId: 'tg:1325000916',
      idempotencyKey: 't5-sim',
      payload: { message: 'T5' }
    }).outbox;
    opsStore.claimOutboxNotifications({ workerId: 'w-crash', limit: 1, leaseSeconds: 10 });
    await fetch(`${base}/internal/telegram/notify`, {
      method: 'POST', headers: svcHeaders, body: JSON.stringify({ ownerId: 'tg:1325000916', outboxId: outB.id, message: 'T5' })
    });
    // Worker crashes before calling /complete -> lease expires -> reconcile requeues to pending
    opsStore.reconcileOutboxLeases(new Date(Date.now() + 30_000));
    assert.equal(opsStore.getOutboxNotification(outB.id).status, 'pending');
  } finally {
    server.close();
    memoryStore.close(); taskStore.close(); interactionStore.close(); opsStore.close(); authStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import http from 'node:http';
import { createApiServer } from '../src/server.mjs';
import { SqliteMemoryAdapter } from '../src/memory/sqlite-memory-adapter.mjs';
import { SqliteTaskProjectStore } from '../src/store/sqlite-task-store.mjs';
import { SqliteInteractionStore } from '../src/store/sqlite-interaction-store.mjs';
import { SqliteOpsStore } from '../src/store/sqlite-ops-store.mjs';
import { SqliteAuthStore } from '../src/security/auth-service.mjs';
import { processDueReminders } from '../src/ops/reminder-engine.mjs';

function makeTempDb() {
  const dir = mkdtempSync(join(tmpdir(), 'anggana-stage67-'));
  return { dir, dbPath: join(dir, 'test.sqlite') };
}

test('Stage 6: Calendar CRUD, idempotency, and Reminder dedup across restart', async () => {
  const { dir, dbPath } = makeTempDb();
  try {
    const ops1 = new SqliteOpsStore(dbPath);
    const ev1 = ops1.createCalendarEvent(
      'tg:1325000916',
      {
        title: 'Sync Mingguan',
        startAt: '2026-12-16T09:00:00+07:00',
        endAt: '2026-12-16T10:00:00+07:00'
      },
      { idempotencyKey: 'cal-idem-01' }
    );
    assert.equal(ev1.duplicate, false);
    const evDup = ops1.createCalendarEvent(
      'tg:1325000916',
      {
        title: 'Sync Mingguan',
        startAt: '2026-12-16T09:00:00+07:00',
        endAt: '2026-12-16T10:00:00+07:00'
      },
      { idempotencyKey: 'cal-idem-01' }
    );
    assert.equal(evDup.duplicate, true);
    assert.equal(evDup.event.id, ev1.event.id);

    const rem = ops1.createReminder('tg:1325000916', {
      title: 'Kirim draft',
      remindAt: new Date(Date.now() - 60_000).toISOString(),
      recurrence: 'daily'
    });
    assert.equal(rem.duplicate, false);

    let sentCount = 0;
    const res1 = await processDueReminders({
      opsStore: ops1,
      telegramBotToken: 'dummy',
      sendTelegramReply: async () => {
        sentCount += 1;
        return { ok: true };
      }
    });
    assert.equal(res1.sent, 1);
    assert.equal(sentCount, 1);
    ops1.close();

    // Reopen after restart: already-sent reminder must NOT send again; next daily recurrence is future
    const ops2 = new SqliteOpsStore(dbPath);
    const events = ops2.listCalendarEvents('tg:1325000916');
    assert.equal(events.length, 1);

    const res2 = await processDueReminders({
      opsStore: ops2,
      telegramBotToken: 'dummy',
      sendTelegramReply: async () => {
        sentCount += 1;
        return { ok: true };
      }
    });
    assert.equal(res2.sent, 0);
    assert.equal(sentCount, 1);
    ops2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Stage 6 & 7: Daily Briefing, Automation approval/retry, System Monitor, and Telegram commands', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);
  const opsStore = new SqliteOpsStore(dbPath);
  const authStore = new SqliteAuthStore(dbPath);

  // Mock local n8n health server
  const mockN8n = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => mockN8n.listen(0, '127.0.0.1', resolve));
  const n8nPort = mockN8n.address().port;

  const sentReplies = [];
  const server = createApiServer({
    memoryStore,
    taskStore,
    interactionStore,
    opsStore,
    authStore,
    memoryDbPath: dbPath,
    n8nHealthUrl: `http://127.0.0.1:${n8nPort}/healthz`,
    serviceToken: 'svc-secret',
    allowedTelegramUserIds: [1325000916],
    sendTelegramReply: async ({ chatId, text }) => {
      sentReplies.push({ chatId, text });
      return { ok: true };
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/v1`;
  const authOwner = { Authorization: 'Bearer dev-user:tg:1325000916', 'Content-Type': 'application/json' };

  try {
    // 1. Seed 4 tasks + 1 overdue + 1 event today + 1 pending approval -> verify max 3 priorities in briefing
    for (let i = 1; i <= 4; i++) {
      await fetch(`${base}/tasks`, {
        method: 'POST',
        headers: authOwner,
        body: JSON.stringify({ title: `Task Prio ${i}`, priority: i === 1 ? 'urgent' : 'medium' })
      });
    }
    const todayWib = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    await fetch(`${base}/calendar/events`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({
        title: 'Review Harian',
        startAt: `${todayWib}T14:00:00+07:00`,
        endAt: `${todayWib}T15:00:00+07:00`
      })
    });
    await fetch(`${base}/approvals`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ actionType: 'youtube_upload', riskLevel: 'high', payload: { clip: 'ep1' } })
    });

    const briefRes = await fetch(`${base}/briefing`, { headers: authOwner });
    assert.equal(briefRes.status, 200);
    const brief = await briefRes.json();
    assert.equal(brief.topPriorities.length, 3);
    assert.equal(brief.agendaToday.length, 1);
    assert.equal(brief.pendingApprovals, 1);

    // 2. System Monitor checks
    await fetch(`${base}/system/heartbeat`, { method: 'POST', headers: authOwner });
    const sysRes = await fetch(`${base}/system/status`, { headers: authOwner });
    assert.equal(sysRes.status, 200);
    const sys = await sysRes.json();
    assert.equal(sys.components.backend.status, 'healthy');
    assert.equal(sys.components.sqlite.status, 'healthy');
    assert.equal(sys.components.n8n.status, 'healthy');
    assert.equal(sys.components.googleCalendar.status, 'disconnected');
    assert.equal(sys.components.backup.status, 'unavailable');
    assert.ok(sys.lastHeartbeatAt);

    // 3. Automation Hub: inventory, high-risk approval enforcement, and retry limit
    const wfsRes = await fetch(`${base}/automations/workflows`, { headers: authOwner });
    const wfs = (await wfsRes.json()).data;
    assert.ok(wfs.length >= 2);
    const inboundWf = wfs.find((w) => w.workflowKey === 'wf-telegram-inbound');

    const trigRes = await fetch(`${base}/automations/workflows/${inboundWf.id}/trigger`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ input: { dryRun: true } })
    });
    assert.equal(trigRes.status, 201);
    const execOk = await trigRes.json();
    assert.equal(execOk.status, 'succeeded');

    // Cannot retry succeeded execution
    const badRetry = await fetch(`${base}/automations/executions/${execOk.id}/retry`, {
      method: 'POST',
      headers: authOwner
    });
    assert.equal(badRetry.status, 409);

    // High-risk workflow requires approval
    const highWf = opsStore.ensureWorkflowRegistered('tg:1325000916', {
      workflowKey: 'wf-youtube-publish',
      name: 'YouTube Publish',
      riskLevel: 'high',
      enabled: true
    });
    const highTrig = await fetch(`${base}/automations/workflows/${highWf.id}/trigger`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ input: { video: 'v1' } })
    });
    assert.equal(highTrig.status, 202);
    const highJson = await highTrig.json();
    assert.equal(highJson.execution.status, 'awaiting_approval');
    assert.ok(highJson.approvalRequest.id);

    // 4. Telegram commands: @aji briefing, @aji today, @aji system, @aji automations
    for (const [idx, cmdText] of ['@aji briefing', '@aji today', '@aji system', '@aji automations'].entries()) {
      const tgRes = await fetch(`${base}/internal/telegram-updates`, {
        method: 'POST',
        headers: { Authorization: 'Bearer svc-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updateId: 99100 + idx,
          updateType: 'message',
          telegramUserId: 1325000916,
          chatId: 1325000916,
          payload: { message: { from: { id: 1325000916 }, chat: { id: 1325000916 }, text: cmdText } }
        })
      });
      assert.equal(tgRes.status, 202);
    }
    assert.equal(sentReplies.length, 4);
    assert.ok(sentReplies[0].text.includes('Daily Briefing'));
    assert.ok(sentReplies[1].text.includes('Agenda & Fokus'));
    assert.ok(sentReplies[2].text.includes('System Monitor Ringkas'));
    assert.ok(sentReplies[3].text.includes('Automation Hub'));
  } finally {
    server.close();
    mockN8n.close();
    memoryStore.close();
    taskStore.close();
    interactionStore.close();
    opsStore.close();
    authStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

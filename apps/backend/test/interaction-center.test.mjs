import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApiServer } from '../src/server.mjs';
import { SqliteMemoryAdapter } from '../src/memory/sqlite-memory-adapter.mjs';
import { SqliteTaskProjectStore } from '../src/store/sqlite-task-store.mjs';
import { SqliteInteractionStore } from '../src/store/sqlite-interaction-store.mjs';

function makeTempDb() {
  const dir = mkdtempSync(join(tmpdir(), 'anggana-stage5-'));
  return { dir, dbPath: join(dir, 'test.sqlite') };
}

test('Stage 5: Conversation & Approval persist across SQLite restarts', async () => {
  const { dir, dbPath } = makeTempDb();
  try {
    const store1 = new SqliteInteractionStore(dbPath);
    const conv = store1.createConversation({ ownerId: 'tg:1325000916', title: 'Sesi Restart Test' });
    store1.appendMessage({
      ownerId: 'tg:1325000916',
      conversationId: conv.id,
      role: 'user',
      content: 'Halo Anggana, catat sesi ini.'
    });
    const appr = store1.seedApproval({
      ownerId: 'tg:1325000916',
      actionType: 'publish_post',
      riskLevel: 'high',
      payload: { platform: 'instagram', title: 'Draft A' }
    });
    store1.close();

    const store2 = new SqliteInteractionStore(dbPath);
    const convs = store2.listConversations('tg:1325000916');
    assert.equal(convs.length, 1);
    assert.equal(convs[0].title, 'Sesi Restart Test');
    const msgs = store2.listMessages(conv.id, 20, 'tg:1325000916');
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].content, 'Halo Anggana, catat sesi ini.');

    const persistedAppr = store2.getApproval('tg:1325000916', appr.id);
    assert.equal(persistedAppr.status, 'pending');
    assert.equal(persistedAppr.hashValid, true);
    store2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Stage 5: Assistant chat, Memory privacy boundary, Inbox convert-to-task, and owner isolation', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);

  let capturedSystemPrompt = '';
  const mockAi = {
    configured: true,
    routingMode: 'hybrid',
    name: 'gemini',
    model: 'gemini-2.5-flash',
    async generateReply({ systemPrompt }) {
      capturedSystemPrompt = systemPrompt;
      return { text: 'Siap, konteks sudah dipakai.', provider: 'gemini', model: 'gemini-2.5-flash', inputTokens: 12, outputTokens: 8 };
    }
  };

  const server = createApiServer({
    memoryStore,
    taskStore,
    interactionStore,
    aiProvider: mockAi,
    serviceToken: 'svc-secret'
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/v1`;
  const authOwner = { Authorization: 'Bearer dev-user:tg:1325000916', 'Content-Type': 'application/json' };
  const authOther = { Authorization: 'Bearer dev-user:tg:999999', 'Content-Type': 'application/json' };

  try {
    // 1. Seed normal & restricted memories -> restricted must NEVER enter AI prompt
    await fetch(`${base}/memories`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ category: 'Projects', key: 'Anggana', value: 'Personal OS lokal', sensitivity: 'normal', aiEligible: true })
    });
    const privRes = await fetch(`${base}/memories`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ category: 'Personal', key: 'RahasiaKeluarga', value: 'Jangan bocor ke AI', sensitivity: 'restricted', aiEligible: true })
    });
    const privMem = await privRes.json();
    assert.equal(privMem.ai_eligible, false);

    // 2. Create conversation + send chat -> verify contextSummary, provider/model, and privacy boundary
    const convRes = await fetch(`${base}/conversations`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ title: 'Diskusi Anggana' })
    });
    assert.equal(convRes.status, 201);
    const conv = await convRes.json();

    const chatRes = await fetch(`${base}/assistant/chat`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ conversationId: conv.id, message: 'Bantu cek proyek Anggana' })
    });
    assert.equal(chatRes.status, 200);
    const chatData = await chatRes.json();
    assert.equal(chatData.conversationId, conv.id);
    assert.equal(chatData.provider, 'gemini');
    assert.equal(chatData.model, 'gemini-2.5-flash');
    assert.equal(chatData.contextSummary.memoryCount, 1);
    assert.ok(capturedSystemPrompt.includes('Personal OS lokal'));
    assert.ok(!capturedSystemPrompt.includes('Jangan bocor ke AI'));

    // 3. Memory PATCH, Archive, and Audit
    const patchMemRes = await fetch(`${base}/memories/${privMem.id}`, {
      method: 'PATCH',
      headers: authOwner,
      body: JSON.stringify({ value: 'Tetap rahasia' })
    });
    assert.equal(patchMemRes.status, 200);
    const archMemRes = await fetch(`${base}/memories/${privMem.id}/archive`, {
      method: 'POST',
      headers: authOwner
    });
    assert.equal(archMemRes.status, 200);
    assert.equal((await archMemRes.json()).status, 'archived');

    const auditRes = await fetch(`${base}/memories/audit`, { headers: authOwner });
    assert.equal(auditRes.status, 200);
    assert.ok((await auditRes.json()).data.length >= 3);

    // 4. Universal Inbox CRUD + status transitions + convert-to-task + owner isolation
    const inboxCreateRes = await fetch(`${base}/inbox`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ title: 'Follow up naskah TOS', body: 'Siapkan outline episode', category: 'task', status: 'new', source: 'web' })
    });
    assert.equal(inboxCreateRes.status, 201);
    const inboxItem = await inboxCreateRes.json();

    // Owner isolation
    const otherInbox = await fetch(`${base}/inbox/${inboxItem.id}`, { headers: authOther });
    assert.equal(otherInbox.status, 404);

    // Transition to needs_fix -> ready
    const patchInboxRes = await fetch(`${base}/inbox/${inboxItem.id}`, {
      method: 'PATCH',
      headers: authOwner,
      body: JSON.stringify({ status: 'ready' })
    });
    assert.equal(patchInboxRes.status, 200);
    assert.equal((await patchInboxRes.json()).status, 'ready');

    // Convert to task
    const convertRes = await fetch(`${base}/inbox/${inboxItem.id}/convert-to-task`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ priority: 'high' })
    });
    assert.equal(convertRes.status, 201);
    const converted = await convertRes.json();
    assert.equal(converted.inboxItem.status, 'converted');
    assert.equal(converted.task.title, 'Follow up naskah TOS');
    assert.equal(converted.inboxItem.linkedTaskId, converted.task.id);

    // Prevent duplicate conversion
    const dupConvert = await fetch(`${base}/inbox/${inboxItem.id}/convert-to-task`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({})
    });
    assert.equal(dupConvert.status, 409);
  } finally {
    server.close();
    memoryStore.close();
    taskStore.close();
    interactionStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Stage 5: Approval Engine hash/expiry/one-time/replay and Telegram-Dashboard consistency', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);

  const sentReplies = [];
  const server = createApiServer({
    memoryStore,
    taskStore,
    interactionStore,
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
    // 1. Seed approval for Telegram callback -> verify Dashboard sees it approved & cannot re-consume
    const apprRes = await fetch(`${base}/approvals`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({
        actionType: 'youtube_publish',
        riskLevel: 'critical',
        payload: { videoId: 'vid-01', privacy: 'public' },
        expiresAt: new Date(Date.now() + 3600_000).toISOString()
      })
    });
    assert.equal(apprRes.status, 201);
    const appr = await apprRes.json();

    // Home summary shows pendingApprovals = 1
    const homeBefore = await (await fetch(`${base}/dashboard/summary`, { headers: authOwner })).json();
    assert.equal(homeBefore.pendingApprovals, 1);

    // Approve via Telegram callback_query
    const tgCbRes = await fetch(`${base}/internal/telegram-updates`, {
      method: 'POST',
      headers: { Authorization: 'Bearer svc-secret', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        updateId: 88001,
        updateType: 'callback_query',
        telegramUserId: 1325000916,
        chatId: 1325000916,
        payload: {
          callback_query: {
            from: { id: 1325000916 },
            message: { chat: { id: 1325000916 } },
            data: `approval:approve:${appr.id}`
          }
        }
      })
    });
    assert.equal(tgCbRes.status, 202);
    assert.ok(sentReplies.some((r) => r.text.includes('approved')));

    // Dashboard GET sees status === 'approved' and auditTrail
    const dashAppr = await (await fetch(`${base}/approvals/${appr.id}`, { headers: authOwner })).json();
    assert.equal(dashAppr.status, 'approved');
    assert.ok(dashAppr.auditTrail.length >= 2);

    // Home summary now shows pendingApprovals = 0
    const homeAfter = await (await fetch(`${base}/dashboard/summary`, { headers: authOwner })).json();
    assert.equal(homeAfter.pendingApprovals, 0);

    // Dashboard cannot re-consume same approval (one-time)
    const reconsume = await fetch(`${base}/approvals/${appr.id}/decision`, {
      method: 'POST',
      headers: { ...authOwner, 'Idempotency-Key': 'dash-reconsume-1234' },
      body: JSON.stringify({ decision: 'reject' })
    });
    assert.equal(reconsume.status, 409);

    // 2. Expired approval test
    const expAppr = await (await fetch(`${base}/approvals`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({
        actionType: 'send_email',
        riskLevel: 'high',
        payload: { to: 'a@b.com' },
        expiresAt: new Date(Date.now() - 10_000).toISOString()
      })
    })).json();
    const expDecide = await fetch(`${base}/approvals/${expAppr.id}/decision`, {
      method: 'POST',
      headers: { ...authOwner, 'Idempotency-Key': 'exp-check-123456' },
      body: JSON.stringify({ decision: 'approve' })
    });
    assert.equal(expDecide.status, 410);

    // 3. Tampered payload hash test
    const tamperAppr = await (await fetch(`${base}/approvals`, {
      method: 'POST',
      headers: authOwner,
      body: JSON.stringify({ actionType: 'delete_file', riskLevel: 'critical', payload: { file: 'safe.txt' } })
    })).json();
    interactionStore.db.prepare('UPDATE approval_requests SET payload_json = ? WHERE id = ?').run(JSON.stringify({ file: 'prod.db' }), tamperAppr.id);
    const tamperDecide = await fetch(`${base}/approvals/${tamperAppr.id}/decision`, {
      method: 'POST',
      headers: { ...authOwner, 'Idempotency-Key': 'tamper-check-1234' },
      body: JSON.stringify({ decision: 'approve' })
    });
    assert.equal(tamperDecide.status, 409);
  } finally {
    server.close();
    memoryStore.close();
    taskStore.close();
    interactionStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

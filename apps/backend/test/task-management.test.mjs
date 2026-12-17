import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { SqliteTaskProjectStore } from '../src/store/sqlite-task-store.mjs';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';

test('SqliteTaskProjectStore persists tasks and projects across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'anggana-task-'));
  const dbPath = join(dir, 'anggana.sqlite');
  try {
    const store1 = new SqliteTaskProjectStore(dbPath);
    const proj = store1.createProject('owner-1', { name: 'Kibulogi Pilot' });
    const created = store1.createTask('owner-1', {
      title: 'Rilis Episode 1',
      projectId: proj.id,
      priority: 'high'
    }).task;
    store1.close();

    const store2 = new SqliteTaskProjectStore(dbPath);
    const loadedProj = store2.getProject('owner-1', proj.id);
    const loadedTask = store2.getTask('owner-1', created.id);
    assert.equal(loadedProj.name, 'Kibulogi Pilot');
    assert.equal(loadedTask.title, 'Rilis Episode 1');
    assert.equal(loadedTask.projectId, proj.id);
    store2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Task HTTP API handles CRUD, complete/reopen, filters, pagination, ownership, validation, and idempotency', async () => {
  const taskStore = new SqliteTaskProjectStore(':memory:');
  const server = createApiServer({ store: createMemoryStore(), taskStore, serviceToken: 'svc-task' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;
  const ownerA = { Authorization: 'Bearer dev-user:owner-a', 'Content-Type': 'application/json' };
  const ownerB = { Authorization: 'Bearer dev-user:owner-b', 'Content-Type': 'application/json' };

  try {
    // 1. Validation check
    const badRes = await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ title: '   ', priority: 'invalid' })
    });
    assert.equal(badRes.status, 422);

    // 2. Create with Idempotency-Key -> duplicate request returns same task without duplicating
    const idemHeaders = { ...ownerA, 'Idempotency-Key': 'task-idem-key-001' };
    const r1 = await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: idemHeaders,
      body: JSON.stringify({ title: 'Siapkan script YouTube', priority: 'urgent', dueAt: '2026-12-20T10:00:00.000Z' })
    });
    assert.equal(r1.status, 201);
    const t1 = await r1.json();

    const rDup = await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: idemHeaders,
      body: JSON.stringify({ title: 'Siapkan script YouTube', priority: 'urgent' })
    });
    assert.equal(rDup.status, 200);
    assert.equal((await rDup.json()).id, t1.id);

    // Create 2 more tasks for filter & pagination
    await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ title: 'Review carousel DIKAJI', priority: 'medium' })
    });
    await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ title: 'Arsip podcast TOS', priority: 'low' })
    });

    // 3. Filter & pagination
    const listFiltered = await (await fetch(`${baseUrl}/tasks?q=DIKAJI&limit=2&offset=0`, { headers: ownerA })).json();
    assert.equal(listFiltered.data.length, 1);
    assert.equal(listFiltered.meta.total, 1);

    const listPaged = await (await fetch(`${baseUrl}/tasks?limit=2&offset=0`, { headers: ownerA })).json();
    assert.equal(listPaged.data.length, 2);
    assert.equal(listPaged.meta.total, 3);

    // 4. Ownership isolation
    const bList = await (await fetch(`${baseUrl}/tasks`, { headers: ownerB })).json();
    assert.equal(bList.data.length, 0);
    assert.equal((await fetch(`${baseUrl}/tasks/${t1.id}`, { headers: ownerB })).status, 404);
    assert.equal((await fetch(`${baseUrl}/tasks/${t1.id}`, { method: 'DELETE', headers: ownerB })).status, 404);

    // 5. Complete & Reopen
    const doneRes = await (await fetch(`${baseUrl}/tasks/${t1.id}`, {
      method: 'PATCH',
      headers: ownerA,
      body: JSON.stringify({ status: 'done' })
    })).json();
    assert.equal(doneRes.status, 'done');
    assert.ok(doneRes.completedAt);

    const reopenRes = await (await fetch(`${baseUrl}/tasks/${t1.id}`, {
      method: 'PATCH',
      headers: ownerA,
      body: JSON.stringify({ status: 'todo' })
    })).json();
    assert.equal(reopenRes.status, 'todo');
    assert.equal(reopenRes.completedAt, null);

    // 6. Dashboard summary reflects persistent topTasks
    const summary = await (await fetch(`${baseUrl}/dashboard/summary`, { headers: ownerA })).json();
    assert.equal(summary.topTasks.length, 3);

    // 7. Safe delete
    const delRes = await fetch(`${baseUrl}/tasks/${t1.id}`, { method: 'DELETE', headers: ownerA });
    assert.equal(delRes.status, 200);
    assert.equal((await fetch(`${baseUrl}/tasks/${t1.id}`, { headers: ownerA })).status, 404);

    // Audit log recorded
    const audits = taskStore.listAuditLogs('owner-a');
    assert.ok(audits.some((a) => a.action_type === 'task.create'));
    assert.ok(audits.some((a) => a.action_type === 'task.complete'));
    assert.ok(audits.some((a) => a.action_type === 'task.reopen'));
    assert.ok(audits.some((a) => a.action_type === 'task.delete'));
  } finally {
    taskStore.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Telegram @aji task and @aji tasks integrate with persistent SqliteTaskProjectStore', async () => {
  const taskStore = new SqliteTaskProjectStore(':memory:');
  const sent = [];
  const server = createApiServer({
    store: createMemoryStore(),
    taskStore,
    serviceToken: 'svc-tg-task',
    telegramBotToken: 'dummy',
    allowedTelegramUserIds: [1325000916],
    sendTelegramReply: async ({ text }) => {
      sent.push(text);
      return { ok: true, messageId: sent.length };
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/api/v1/internal/telegram-updates`;
  const sendTg = (updateId, text) => fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer svc-tg-task', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      updateId,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 1325000916,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 1325000916 }, text } }
    })
  });

  try {
    await sendTg(5001, '@aji task Audit thumbnail Kibulogi');
    assert.match(sent[0], /Task dibuat: .* Audit thumbnail Kibulogi/);

    await sendTg(5002, '@aji tasks');
    assert.match(sent[1], /Task aktif \(1\):/);
    assert.match(sent[1], /Audit thumbnail Kibulogi/);
  } finally {
    taskStore.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

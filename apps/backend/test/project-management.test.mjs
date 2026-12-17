import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { SqliteTaskProjectStore } from '../src/store/sqlite-task-store.mjs';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';

test('SqliteTaskProjectStore persists projects, milestones, and linked tasks across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'anggana-proj-'));
  const dbPath = join(dir, 'anggana.sqlite');
  try {
    const s1 = new SqliteTaskProjectStore(dbPath);
    const proj = s1.createProject('owner-1', { name: 'Anggana Cita', description: 'Personal OS' });
    const ms = s1.createMilestone('owner-1', proj.id, { title: 'Stage 4 Done', status: 'in_progress' });
    s1.createTask('owner-1', { title: 'Build UI', projectId: proj.id, status: 'done' });
    s1.close();

    const s2 = new SqliteTaskProjectStore(dbPath);
    const detail = s2.getProjectDetail('owner-1', proj.id);
    assert.equal(detail.name, 'Anggana Cita');
    assert.equal(detail.milestones.length, 1);
    assert.equal(detail.milestones[0].id, ms.id);
    assert.equal(detail.linkedTasks.length, 1);
    assert.equal(detail.progress.percentage, 100);
    s2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Project & Milestone API enforces computed progress, archive safety, owner isolation, and search/pagination', async () => {
  const taskStore = new SqliteTaskProjectStore(':memory:');
  const server = createApiServer({ store: createMemoryStore(), taskStore, serviceToken: 'svc-proj' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;
  const ownerA = { Authorization: 'Bearer dev-user:owner-a', 'Content-Type': 'application/json' };
  const ownerB = { Authorization: 'Bearer dev-user:owner-b', 'Content-Type': 'application/json' };

  try {
    // 1. Reject manual progress override
    const manualProgRes = await fetch(`${baseUrl}/projects`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ name: 'Bad Project', progress: 80 })
    });
    assert.equal(manualProgRes.status, 422);

    // 2. Create project -> 0 tasks -> percentage: null, hasTasks: false
    const proj = await (await fetch(`${baseUrl}/projects`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ name: 'Kibulogi', description: 'Komik digital', targetDate: '2026-12-31' })
    })).json();
    assert.equal(proj.progress.hasTasks, false);
    assert.equal(proj.progress.percentage, null);

    // 3. Link 2 tasks (1 todo, 1 done) -> progress 50%
    const t1 = await (await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ title: 'Task 1', projectId: proj.id, status: 'done' })
    })).json();
    await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ title: 'Task 2', projectId: proj.id, status: 'todo' })
    });

    const detail = await (await fetch(`${baseUrl}/projects/${proj.id}`, { headers: ownerA })).json();
    assert.equal(detail.progress.hasTasks, true);
    assert.equal(detail.progress.percentage, 50);
    assert.equal(detail.linkedTasks.length, 2);

    // 4. Milestones CRUD
    const ms = await (await fetch(`${baseUrl}/projects/${proj.id}/milestones`, {
      method: 'POST',
      headers: ownerA,
      body: JSON.stringify({ title: 'Pilot 10 Shorts', dueAt: '2026-12-25T10:00:00.000Z' })
    })).json();
    assert.equal(ms.status, 'pending');

    const msUpdated = await (await fetch(`${baseUrl}/milestones/${ms.id}`, {
      method: 'PATCH',
      headers: ownerA,
      body: JSON.stringify({ status: 'completed' })
    })).json();
    assert.equal(msUpdated.status, 'completed');

    // 5. Search & pagination
    await fetch(`${baseUrl}/projects`, { method: 'POST', headers: ownerA, body: JSON.stringify({ name: 'DIKAJI Academy' }) });
    const searchRes = await (await fetch(`${baseUrl}/projects?q=Kibulogi&limit=1&offset=0`, { headers: ownerA })).json();
    assert.equal(searchRes.data.length, 1);
    assert.equal(searchRes.meta.total, 1);

    // 6. Owner B isolation
    assert.equal((await fetch(`${baseUrl}/projects/${proj.id}`, { headers: ownerB })).status, 404);
    assert.equal((await fetch(`${baseUrl}/projects/${proj.id}/archive`, { method: 'POST', headers: ownerB })).status, 404);
    assert.equal((await fetch(`${baseUrl}/milestones/${ms.id}`, { method: 'DELETE', headers: ownerB })).status, 404);

    // 7. Archive safety -> project archived, linked tasks NOT deleted!
    const archived = await (await fetch(`${baseUrl}/projects/${proj.id}/archive`, { method: 'POST', headers: ownerA })).json();
    assert.equal(archived.status, 'archived');
    const t1StillExists = await fetch(`${baseUrl}/tasks/${t1.id}`, { headers: ownerA });
    assert.equal(t1StillExists.status, 200);

    // Audit logs recorded
    const audits = taskStore.listAuditLogs('owner-a');
    assert.ok(audits.some((a) => a.action_type === 'project.create'));
    assert.ok(audits.some((a) => a.action_type === 'project.archive'));
    assert.ok(audits.some((a) => a.action_type === 'milestone.create'));
  } finally {
    taskStore.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Telegram @aji project and @aji projects work with SqliteTaskProjectStore', async () => {
  const taskStore = new SqliteTaskProjectStore(':memory:');
  const sent = [];
  const server = createApiServer({
    store: createMemoryStore(),
    taskStore,
    serviceToken: 'svc-tg-proj',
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
    headers: { Authorization: 'Bearer svc-tg-proj', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      updateId,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 1325000916,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 1325000916 }, text } }
    })
  });

  try {
    await sendTg(6001, '@aji project TOS Podcast');
    assert.match(sent[0], /Proyek dibuat: .* TOS Podcast/);

    await sendTg(6002, '@aji projects');
    assert.match(sent[1], /TOS Podcast/);
    assert.match(sent[1], /belum ada task/);
  } finally {
    taskStore.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

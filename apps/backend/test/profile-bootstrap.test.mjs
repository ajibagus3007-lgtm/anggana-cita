import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';

test('Bulk bootstrap creates proposed memories and supports review/approve/reject via API', async () => {
  const store = createMemoryStore();
  const server = createApiServer({ store, serviceToken: 'svc-test' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;
  const userHeaders = { Authorization: 'Bearer dev-user:owner-a', 'Content-Type': 'application/json' };

  try {
    // 1. Bulk bootstrap -> all must be 'proposed', never directly 'active'
    const bootRes = await fetch(`${baseUrl}/memories/bootstrap`, {
      method: 'POST',
      headers: userHeaders,
      body: JSON.stringify({
        items: [
          { category: 'Preferences', key: 'timezone', value: 'Asia/Jakarta (WIB)', source: 'import', sensitivity: 'normal' },
          { category: 'Personal', key: 'catatan_privat', value: 'Data sensitif', source: 'import', sensitivity: 'restricted' }
        ]
      })
    });
    assert.equal(bootRes.status, 201);
    const bootJson = await bootRes.json();
    assert.equal(bootJson.data.length, 2);
    assert.equal(bootJson.data[0].status, 'proposed');
    assert.equal(bootJson.data[0].ai_eligible, true);
    assert.equal(bootJson.data[1].status, 'proposed');
    assert.equal(bootJson.data[1].ai_eligible, false);

    // 2. List proposals
    const propRes = await fetch(`${baseUrl}/memories/proposals`, { headers: userHeaders });
    const propJson = await propRes.json();
    assert.equal(propJson.data.length, 2);

    // 3. Approve first, reject second
    const approveRes = await fetch(`${baseUrl}/memories/${bootJson.data[0].id}/approve`, { method: 'POST', headers: userHeaders });
    assert.equal(approveRes.status, 200);
    assert.equal((await approveRes.json()).status, 'active');

    const rejectRes = await fetch(`${baseUrl}/memories/${bootJson.data[1].id}/reject`, { method: 'POST', headers: userHeaders });
    assert.equal(rejectRes.status, 200);
    assert.equal((await rejectRes.json()).status, 'archived');

    // Audit logs recorded
    const audits = store.listAuditLogs('owner-a');
    assert.ok(audits.some((a) => a.actionType === 'memory.bulk_propose'));
    assert.ok(audits.some((a) => a.actionType === 'memory.approve'));
    assert.ok(audits.some((a) => a.actionType === 'memory.reject'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Telegram @aji remember/approve/memory/projects/forget and AI memory retrieval work end-to-end', async () => {
  const store = createMemoryStore();
  const serviceToken = 'svc-tg-mem';
  const sentMessages = [];
  const capturedPrompts = [];

  const mockAi = {
    name: 'mock-gemini',
    model: 'gemini-3.5-flash-lite',
    configured: true,
    async generateReply({ systemPrompt }) {
      capturedPrompts.push(systemPrompt);
      return { text: 'Target Kibulogi lo 36 short + 2 long-form per minggu.', provider: 'mock-gemini', model: 'gemini-3.5-flash-lite', inputTokens: 20, outputTokens: 15 };
    }
  };

  const server = createApiServer({
    store,
    serviceToken,
    telegramBotToken: 'dummy',
    allowedTelegramUserIds: [1325000916],
    aiProvider: mockAi,
    sendTelegramReply: async ({ chatId, text }) => {
      sentMessages.push({ chatId, text });
      return { ok: true, messageId: sentMessages.length };
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/api/v1/internal/telegram-updates`;
  const sendTg = (updateId, text) => fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${serviceToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      updateId,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 1325000916,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 1325000916 }, text } }
    })
  }).then((r) => r.json());

  try {
    // 1. @aji remember -> creates proposal (NOT active yet)
    await sendTg(4001, '@aji remember Projects: kibulogi_target = 36 short + 2 long-form');
    const remReply = sentMessages[0].text;
    assert.match(remReply, /Proposal memori dibuat \(belum aktif\)/);
    const idMatch = remReply.match(/@aji approve ([a-f0-9]+)/);
    assert.ok(idMatch);
    const shortId = idMatch[1];

    // 2. Before approval, AI must NOT retrieve proposed memory
    await sendTg(4002, 'Berapa target kibulogi gue?');
    assert.doesNotMatch(capturedPrompts[0], /36 short \+ 2 long-form/);

    // 3. @aji approve <id> -> activates memory
    await sendTg(4003, `@aji approve ${shortId}`);
    assert.match(sentMessages[2].text, /sekarang ACTIVE/);

    // 4. @aji memory & @aji projects show active memory
    await sendTg(4004, '@aji memory');
    assert.match(sentMessages[3].text, /kibulogi_target: 36 short \+ 2 long-form/);

    await sendTg(4005, '@aji projects');
    assert.match(sentMessages[4].text, /kibulogi_target: 36 short \+ 2 long-form/);

    // 5. Free-form AI question now retrieves active memory
    await sendTg(4006, 'Berapa target kibulogi gue?');
    assert.match(capturedPrompts[1], /\[Projects\] kibulogi_target: 36 short \+ 2 long-form/);

    // 6. @aji forget asks explicit confirmation without deleting
    await sendTg(4007, '@aji forget kibulogi_target');
    assert.match(sentMessages[6].text, /Konfirmasi diperlukan \(belum dihapus\)/);
    assert.match(sentMessages[6].text, new RegExp(`@aji confirm forget ${shortId}`));

    // Still active until confirmed
    await sendTg(4008, '@aji memory');
    assert.match(sentMessages[7].text, /Memori aktif: 1/);

    // 7. Explicit confirmation archives memory
    await sendTg(4009, `@aji confirm forget ${shortId}`);
    assert.match(sentMessages[8].text, /berhasil diarsipkan/);

    await sendTg(4010, '@aji memory');
    assert.match(sentMessages[9].text, /Memori aktif: 0/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

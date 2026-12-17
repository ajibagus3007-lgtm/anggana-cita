import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';

test('GET /api/v1/system/status reports real status and unavailable when unverified', async () => {
  const store = createMemoryStore();
  const server = createApiServer({
    store,
    serviceToken: 'svc-home',
    pollerQueueDbPath: 'C:\\non-existent-path\\missing.sqlite',
    n8nHealthUrl: 'http://127.0.0.1:59999/healthz'
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const headers = { Authorization: 'Bearer dev-user:owner-home' };

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/system/status`, { headers });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.components.backend.status, 'healthy');
    assert.equal(body.components.telegramPoller.status, 'unavailable');
    assert.equal(body.components.n8n.status, 'offline');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/v1/assistant/chat routes deterministic @aji and AI messages safely', async () => {
  const store = createMemoryStore();
  const mockAi = {
    name: 'mock-gemini',
    model: 'gemini-3.5-flash-lite',
    configured: true,
    routingMode: 'hybrid',
    async generateReply({ messages }) {
      return {
        text: `Siap, fokus hari ini: ${messages[messages.length - 1].content}`,
        provider: 'mock-gemini',
        model: 'gemini-3.5-flash-lite',
        inputTokens: 10,
        outputTokens: 8
      };
    }
  };

  const server = createApiServer({ store, serviceToken: 'svc-home', aiProvider: mockAi });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const headers = { Authorization: 'Bearer dev-user:owner-home', 'Content-Type': 'application/json' };

  try {
    const badRes = await fetch(`http://127.0.0.1:${port}/api/v1/assistant/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: '   ' })
    });
    assert.equal(badRes.status, 422);

    const pingRes = await fetch(`http://127.0.0.1:${port}/api/v1/assistant/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: '@aji ping' })
    });
    const pingJson = await pingRes.json();
    assert.equal(pingJson.mode, 'deterministic');
    assert.match(pingJson.reply, /^pong/);

    const aiRes = await fetch(`http://127.0.0.1:${port}/api/v1/assistant/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: 'rapikan prioritas' })
    });
    const aiJson = await aiRes.json();
    assert.equal(aiJson.mode, 'ai');
    assert.match(aiJson.reply, /rapikan prioritas/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

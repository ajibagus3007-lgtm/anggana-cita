import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';
import { ContextManager } from '../src/ai/context-manager.mjs';
import { createAiProviderFromEnv, sanitizeProviderError } from '../src/ai/provider-adapter.mjs';
import { ANGGANA_SYSTEM_PROMPT } from '../src/ai/system-prompt.mjs';

test('createAiProviderFromEnv stays disabled when AI_BRAIN_ENABLED is not true or keys are placeholders', () => {
  const p1 = createAiProviderFromEnv({ GEMINI_API_KEY: 'OPTIONAL_PROVIDER_API_KEY', AI_BRAIN_ENABLED: 'false' });
  assert.equal(p1.configured, false);
  assert.equal(p1.name, 'disabled');

  const p2 = createAiProviderFromEnv({ GEMINI_API_KEY: 'AIzaTestRealLookingKey12345', AI_BRAIN_ENABLED: 'false' });
  assert.equal(p2.configured, false);

  const sanitized = sanitizeProviderError('Failed https://generativelanguage.googleapis.com?key=AIzaSecret1234567890');
  assert.doesNotMatch(sanitized, /AIzaSecret/);
});

test('ContextManager bounds conversation history and excludes restricted memories', () => {
  const store = createMemoryStore();
  const cm = new ContextManager({ store, maxMessages: 3, maxTotalChars: 500 });
  const ownerId = 'tg:1325000916';
  const session = cm.getOrCreateSession({ ownerId, chatId: 777 });

  for (let i = 1; i <= 5; i++) {
    cm.appendTurn({ ownerId, conversationId: session.id, role: 'user', content: `msg-${i}` });
  }

  store.seedMemory({ ownerId, title: 'Kerja', content: 'Fokus YouTube pilot', sensitivity: 'normal', aiEligible: true });
  store.seedMemory({ ownerId, title: 'Privat', content: 'Data rahasia keluarga', sensitivity: 'restricted', aiEligible: false });

  const ctx = cm.buildModelContext({ ownerId, conversationId: session.id });
  assert.equal(ctx.messages.length, 3);
  assert.deepEqual(ctx.messages.map((m) => m.content), ['msg-3', 'msg-4', 'msg-5']);
  assert.equal(ctx.eligibleMemories.length, 1);
  assert.equal(ctx.eligibleMemories[0].title, 'Kerja');
});

test('AI Brain MVP routes free text to AI with context, keeps @aji commands, handles errors, whitelist, and dedup', async () => {
  const store = createMemoryStore();
  const serviceToken = 'svc-ai-test';
  const sentCalls = [];
  const aiCalls = [];
  let forceAiError = false;

  const mockAiProvider = {
    name: 'mock-gemini',
    model: 'mock-flash',
    configured: true,
    async generateReply({ systemPrompt, messages }) {
      aiCalls.push({ systemPrompt, messages });
      if (forceAiError) {
        throw new Error('Upstream failure key=AIzaSECRET_SHOULD_NOT_LEAK');
      }
      const lastUser = messages[messages.length - 1]?.content || '';
      return {
        text: `Siap, gue tangkap (${messages.length} msg di konteks): ${lastUser}`,
        provider: 'mock-gemini',
        model: 'mock-flash',
        inputTokens: 20,
        outputTokens: 12,
        latencyMs: 15
      };
    }
  };

  const server = createApiServer({
    store,
    serviceToken,
    telegramBotToken: 'dummy-token',
    allowedTelegramUserIds: [1325000916],
    aiProvider: mockAiProvider,
    sendTelegramReply: async ({ chatId, text }) => {
      sentCalls.push({ chatId, text });
      return { ok: true, messageId: sentCalls.length };
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/api/v1/internal/telegram-updates`;
  const postMsg = (updateId, text, userId = 1325000916) => fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${serviceToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      updateId,
      updateType: 'message',
      telegramUserId: userId,
      chatId: userId,
      payload: { message: { from: { id: userId }, chat: { id: userId }, text } }
    })
  }).then((r) => r.json());

  try {
    // 1. Old deterministic command -> must NOT call AI
    const rPing = await postMsg(3001, '@aji ping');
    assert.equal(rPing.commandResult.mode, 'deterministic');
    assert.equal(aiCalls.length, 0);
    assert.match(sentCalls[0].text, /^pong/);

    // 2. Free-form message -> enters AI Brain with system prompt
    const rChat1 = await postMsg(3002, 'Bantu gue review ide konten hari ini');
    assert.equal(rChat1.commandResult.mode, 'ai');
    assert.equal(rChat1.commandResult.replyStatus, 'sent');
    assert.equal(aiCalls.length, 1);
    assert.equal(aiCalls[0].systemPrompt.startsWith(ANGGANA_SYSTEM_PROMPT), true);
    assert.equal(aiCalls[0].messages.length, 1);

    // 3. Follow-up message -> preserves previous turn in context (user + assistant + user = 3)
    const rChat2 = await postMsg(3003, 'Fokus ke short dulu ya');
    assert.equal(rChat2.commandResult.mode, 'ai');
    assert.equal(aiCalls.length, 2);
    assert.equal(aiCalls[1].messages.length, 3);

    // 4. Duplicate updateId -> must NOT re-call AI or re-send Telegram message
    const rDup = await postMsg(3003, 'Fokus ke short dulu ya');
    assert.equal(rDup.duplicate, true);
    assert.equal(rDup.commandResult.replyStatus, 'skipped_duplicate');
    assert.equal(aiCalls.length, 2);
    assert.equal(sentCalls.length, 3);

    // 5. Non-whitelisted user -> blocked before AI or sendMessage
    const rIntruder = await postMsg(3004, 'Halo Anggana', 999999);
    assert.equal(rIntruder.commandResult.replyStatus, 'rejected_not_whitelisted');
    assert.equal(aiCalls.length, 2);
    assert.equal(sentCalls.length, 3);

    // 6. AI provider error -> safe fallback message, no secret leaked
    forceAiError = true;
    const rErr = await postMsg(3005, 'Tes error handling');
    assert.equal(rErr.commandResult.mode, 'ai_error');
    assert.equal(rErr.commandResult.replyStatus, 'sent');
    assert.match(sentCalls[3].text, /gangguan/);
    assert.doesNotMatch(sentCalls[3].text, /AIzaSECRET/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

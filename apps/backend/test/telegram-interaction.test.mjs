import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';
import { parseAjiCommand, buildAjiReply } from '../src/telegram/command-handler.mjs';
import { sendTelegramMessage, sanitizeTelegramError } from '../src/telegram/sender.mjs';

test('parseAjiCommand parses valid, unknown, and non-aji messages deterministically', () => {
  assert.deepEqual(parseAjiCommand('  @aji   PING  '), { isAjiCommand: true, command: 'ping', arg: null });
  assert.deepEqual(parseAjiCommand('@AJI status'), { isAjiCommand: true, command: 'status', arg: null });
  assert.deepEqual(parseAjiCommand('@aji help'), { isAjiCommand: true, command: 'help', arg: null });
  assert.deepEqual(parseAjiCommand('@aji'), { isAjiCommand: true, command: 'help', arg: null });
  assert.deepEqual(parseAjiCommand('@aji foo'), { isAjiCommand: true, command: 'foo', arg: null });
  assert.deepEqual(parseAjiCommand('halo biasa'), { isAjiCommand: false, command: null, arg: null });

  const store = createMemoryStore();
  assert.match(buildAjiReply({ command: 'ping', store }), /^pong — Anggana Cita aktif/);
  assert.match(buildAjiReply({ command: 'status', store }), /Anggana Cita Status:/);
  assert.match(buildAjiReply({ command: 'help', store }), /Perintah Anggana Cita/);
  assert.match(buildAjiReply({ command: 'foo', store }), /Perintah tidak dikenal: "foo"/);
});

test('sendTelegramMessage retries transient 5xx, fails safely, and redacts tokens', async () => {
  assert.equal(
    sanitizeTelegramError('request to https://api.telegram.org/bot123456:ABC_SECRET/sendMessage failed'),
    'request to https://api.telegram.org/bot[REDACTED]/sendMessage failed'
  );

  let attempts = 0;
  const okAfterRetry = await sendTelegramMessage({
    botToken: '123456:TEST_TOKEN',
    chatId: 999,
    text: 'pong',
    retryDelayMs: 0,
    fetchImpl: async () => {
      attempts++;
      if (attempts === 1) return new Response('upstream error', { status: 502 });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 });
    }
  });
  assert.equal(okAfterRetry.ok, true);
  assert.equal(okAfterRetry.attempts, 2);
  assert.equal(okAfterRetry.messageId, 42);

  const failRes = await sendTelegramMessage({
    botToken: '123456:TEST_TOKEN',
    chatId: 999,
    text: 'pong',
    maxAttempts: 2,
    retryDelayMs: 0,
    fetchImpl: async () => {
      throw new Error('connect failed https://api.telegram.org/bot123456:TEST_TOKEN/sendMessage');
    }
  });
  assert.equal(failRes.ok, false);
  assert.doesNotMatch(failRes.error, /TEST_TOKEN/);
  assert.match(failRes.error, /bot\[REDACTED\]/);
});

test('HTTP internal/telegram-updates handles @aji commands, unknown, duplicates, whitelist, and sendMessage failure', async () => {
  const store = createMemoryStore();
  const serviceToken = 'svc-token-test';
  const sentCalls = [];
  let forceFailSend = false;

  const server = createApiServer({
    store,
    serviceToken,
    telegramBotToken: 'dummy-token',
    allowedTelegramUserIds: [1325000916],
    sendTelegramReply: async ({ chatId, text }) => {
      if (forceFailSend) {
        return { ok: false, error: 'HTTP 500' };
      }
      sentCalls.push({ chatId, text });
      return { ok: true, messageId: sentCalls.length };
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/api/v1/internal/telegram-updates`;
  const postUpdate = (body) => fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${serviceToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  try {
    // 1. Valid @aji ping from whitelisted user -> sends to verified chat_id 777
    const rPing = await (await postUpdate({
      updateId: 2001,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 777,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 777 }, text: '@aji ping' } }
    })).json();
    assert.equal(rPing.commandResult.replyStatus, 'sent');
    assert.equal(sentCalls.length, 1);
    assert.equal(sentCalls[0].chatId, 777);
    assert.match(sentCalls[0].text, /^pong/);

    // 2. Duplicate updateId 2001 -> must NOT send a second reply
    const rDup = await (await postUpdate({
      updateId: 2001,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 777,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 777 }, text: '@aji ping' } }
    })).json();
    assert.equal(rDup.duplicate, true);
    assert.equal(rDup.commandResult.replyStatus, 'skipped_duplicate');
    assert.equal(sentCalls.length, 1);

    // 3. Valid @aji status & @aji help
    const rStatus = await (await postUpdate({
      updateId: 2002,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 777,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 777 }, text: '@aji status' } }
    })).json();
    assert.equal(rStatus.commandResult.command, 'status');
    assert.equal(rStatus.commandResult.replyStatus, 'sent');

    const rHelp = await (await postUpdate({
      updateId: 2003,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 777,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 777 }, text: '@aji help' } }
    })).json();
    assert.equal(rHelp.commandResult.command, 'help');
    assert.equal(rHelp.commandResult.replyStatus, 'sent');

    // 4. Unknown command -> deterministic help hint
    const rUnknown = await (await postUpdate({
      updateId: 2004,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 777,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 777 }, text: '@aji reboot' } }
    })).json();
    assert.equal(rUnknown.commandResult.command, 'reboot');
    assert.equal(rUnknown.commandResult.replyStatus, 'sent');
    assert.match(sentCalls[sentCalls.length - 1].text, /Perintah tidak dikenal/);

    // 5. Non-whitelisted user -> blocked, no sendMessage
    const countBefore = sentCalls.length;
    const rIntruder = await (await postUpdate({
      updateId: 2005,
      updateType: 'message',
      telegramUserId: 888888,
      chatId: 888,
      payload: { message: { from: { id: 888888 }, chat: { id: 888 }, text: '@aji ping' } }
    })).json();
    assert.equal(rIntruder.commandResult.replyStatus, 'rejected_not_whitelisted');
    assert.equal(sentCalls.length, countBefore);

    // 6. sendMessage failure -> recorded as failed without crashing
    forceFailSend = true;
    const rFail = await (await postUpdate({
      updateId: 2006,
      updateType: 'message',
      telegramUserId: 1325000916,
      chatId: 777,
      payload: { message: { from: { id: 1325000916 }, chat: { id: 777 }, text: '@aji ping' } }
    })).json();
    assert.equal(rFail.commandResult.replyStatus, 'failed');
    assert.equal(store.getTelegramUpdate(2006).replyStatus, 'failed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

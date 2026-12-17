import test from 'node:test';
import assert from 'node:assert/strict';
import { PollerQueue } from '../src/queue.mjs';
import { ensurePollingReady, pollOnce, flushQueueToN8n } from '../src/poller.mjs';

test('PollerQueue persists updates, enforces whitelist, deduplicates update_id, and advances offset', () => {
  const queue = new PollerQueue(':memory:');
  try {
    assert.equal(queue.getNextOffset(), 0);

    const res1 = queue.persistBatch([
      { update_id: 500, message: { from: { id: 12345 }, chat: { id: 12345 }, text: '@aji hello' } },
      { update_id: 501, message: { from: { id: 99999 }, chat: { id: 99999 }, text: 'intruder' } }
    ], [12345]);

    assert.equal(res1.inserted, 2);
    assert.equal(res1.rejected, 1);
    assert.equal(res1.nextOffset, 502);
    assert.equal(queue.getNextOffset(), 502);

    // Duplicate delivery does not re-insert
    const resDup = queue.persistBatch([
      { update_id: 500, message: { from: { id: 12345 }, chat: { id: 12345 }, text: '@aji hello' } }
    ], [12345]);
    assert.equal(resDup.inserted, 0);

    // Only whitelisted update 500 is pending for forward
    const pending = queue.getPendingForForward();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].update_id, 500);
  } finally {
    queue.close();
  }
});

test('ensurePollingReady blocks active webhook unless allowDeleteWebhook=true', async () => {
  const mockFetchActive = async (url) => {
    if (url.endsWith('/getWebhookInfo')) {
      return new Response(JSON.stringify({ ok: true, result: { url: 'https://example.com/hook' } }), { status: 200 });
    }
    if (url.endsWith('/deleteWebhook')) {
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  await assert.rejects(
    () => ensurePollingReady({ botToken: 'test', allowDeleteWebhook: false, fetchImpl: mockFetchActive }),
    /Active Telegram webhook detected/
  );

  const migrated = await ensurePollingReady({ botToken: 'test', allowDeleteWebhook: true, fetchImpl: mockFetchActive });
  assert.equal(migrated.hadWebhook, true);
});

test('flushQueueToN8n retains queued updates when n8n is offline and forwards on recovery', async () => {
  const queue = new PollerQueue(':memory:');
  try {
    await pollOnce({
      botToken: 'test',
      queue,
      allowedUserIds: [12345],
      fetchImpl: async () => new Response(JSON.stringify({
        ok: true,
        result: [{ update_id: 700, callback_query: { from: { id: 12345 }, data: 'appr:abc', message: { chat: { id: 12345 } } } }]
      }), { status: 200 })
    });

    // Simulate n8n down
    const failFlush = await flushQueueToN8n({
      queue,
      n8nWebhookUrl: 'http://127.0.0.1:5678/webhook/telegram-inbound',
      localWebhookSecret: 'local-secret',
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); }
    });
    assert.equal(failFlush.failed, 1);
    assert.equal(queue.getPendingForForward().length, 1);

    // Simulate n8n back online (200 OK)
    const okFlush = await flushQueueToN8n({
      queue,
      n8nWebhookUrl: 'http://127.0.0.1:5678/webhook/telegram-inbound',
      localWebhookSecret: 'local-secret',
      fetchImpl: async (_url, init) => {
        assert.equal(init.headers['x-anggana-local-secret'], 'local-secret');
        return new Response('{"ok":true}', { status: 200 });
      }
    });
    assert.equal(okFlush.forwarded, 1);
    assert.equal(queue.getPendingForForward().length, 0);
  } finally {
    queue.close();
  }
});

import { PollerQueue } from './queue.mjs';
import { ensurePollingReady, pollOnce, flushQueueToN8n } from './poller.mjs';

function requireEnv(name) {
  const val = process.env[name];
  if (!val || val.startsWith('STORE_') || val.startsWith('REPLACE_') || val.startsWith('YOUR_')) {
    throw new Error(`Missing or placeholder environment variable: ${name}`);
  }
  return val;
}

async function pingHeartbeat(url) {
  if (!url || url.startsWith('YOUR_')) return;
  try {
    await fetch(url, { method: 'GET' });
  } catch {
    // Heartbeat failures must not crash the poller loop.
  }
}

async function main() {
  const botToken = requireEnv('TELEGRAM_BOT_TOKEN');
  const allowedUserIds = requireEnv('TELEGRAM_ALLOWED_USER_IDS')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (allowedUserIds.length === 0) {
    throw new Error('TELEGRAM_ALLOWED_USER_IDS must contain at least one numeric Telegram user ID.');
  }

  const localWebhookSecret = requireEnv('TELEGRAM_LOCAL_WEBHOOK_SECRET');
  const n8nWebhookUrl = process.env.TELEGRAM_LOCAL_N8N_URL || 'http://127.0.0.1:5678/webhook/telegram-inbound';
  const dbPath = process.env.TELEGRAM_QUEUE_DB_PATH || './data/telegram-poller.sqlite';
  const timeoutSeconds = Number(process.env.TELEGRAM_POLL_TIMEOUT_SECONDS || 30);
  const maxRetrySeconds = Number(process.env.TELEGRAM_POLL_MAX_RETRY_SECONDS || 60);
  const allowDeleteWebhook = process.env.TELEGRAM_ALLOW_DELETE_WEBHOOK === 'true';
  const heartbeatUrl = process.env.HEALTHCHECKS_PING_URL || '';

  const queue = new PollerQueue(dbPath);
  let running = true;
  process.on('SIGINT', () => { running = false; });
  process.on('SIGTERM', () => { running = false; });

  await ensurePollingReady({ botToken, allowDeleteWebhook });
  console.log('Telegram Long Polling adapter started (SQLite WAL durable queue ready).');

  let backoffSeconds = 2;
  let lastHeartbeatMs = 0;

  while (running) {
    try {
      await pollOnce({ botToken, queue, allowedUserIds, timeoutSeconds });
      await flushQueueToN8n({ queue, n8nWebhookUrl, localWebhookSecret });
      backoffSeconds = 2;

      if (Date.now() - lastHeartbeatMs > 60_000) {
        await pingHeartbeat(heartbeatUrl);
        lastHeartbeatMs = Date.now();
      }
    } catch (err) {
      console.error(`Poller cycle error: ${err.message}. Retrying in ${backoffSeconds}s.`);
      await new Promise((r) => setTimeout(r, backoffSeconds * 1000));
      backoffSeconds = Math.min(backoffSeconds * 2, maxRetrySeconds);
    }
  }

  queue.close();
  console.log('Telegram Long Polling adapter stopped cleanly.');
}

main().catch((err) => {
  console.error(`Fatal startup error: ${err.message}`);
  process.exit(1);
});

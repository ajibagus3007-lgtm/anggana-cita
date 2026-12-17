/**
 * Ensures Telegram Bot API has no active webhook before starting getUpdates.
 * Never drops pending updates during controlled migration.
 */
export async function ensurePollingReady({
  botToken,
  allowDeleteWebhook = false,
  fetchImpl = fetch,
  apiBase = 'https://api.telegram.org'
}) {
  const infoRes = await fetchImpl(`${apiBase}/bot${botToken}/getWebhookInfo`);
  if (!infoRes.ok) {
    throw new Error(`getWebhookInfo failed with HTTP ${infoRes.status}`);
  }
  const infoJson = await infoRes.json();
  if (!infoJson.ok) {
    throw new Error(`getWebhookInfo returned error: ${infoJson.description || 'unknown'}`);
  }

  const webhookUrl = infoJson.result?.url || '';
  if (webhookUrl) {
    if (!allowDeleteWebhook) {
      throw new Error(
        `Active Telegram webhook detected (${webhookUrl}). ` +
        'Long polling and webhooks are mutually exclusive. Set TELEGRAM_ALLOW_DELETE_WEBHOOK=true to remove it safely.'
      );
    }
    const delRes = await fetchImpl(`${apiBase}/bot${botToken}/deleteWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drop_pending_updates: false })
    });
    if (!delRes.ok) {
      throw new Error(`deleteWebhook failed with HTTP ${delRes.status}`);
    }
    const delJson = await delRes.json();
    if (!delJson.ok) {
      throw new Error(`deleteWebhook error: ${delJson.description || 'unknown'}`);
    }
  }
  return { hadWebhook: Boolean(webhookUrl) };
}

/**
 * Performs one getUpdates long-poll request, persists updates to SQLite
 * before advancing offset, and returns batch stats.
 */
export async function pollOnce({
  botToken,
  queue,
  allowedUserIds,
  timeoutSeconds = 30,
  allowedUpdates = ['message', 'callback_query'],
  fetchImpl = fetch,
  apiBase = 'https://api.telegram.org'
}) {
  const offset = queue.getNextOffset();
  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), (timeoutSeconds + 15) * 1000);

  try {
    const res = await fetchImpl(`${apiBase}/bot${botToken}/getUpdates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        offset,
        timeout: timeoutSeconds,
        allowed_updates: allowedUpdates
      })
    });
    if (!res.ok) {
      throw new Error(`getUpdates HTTP ${res.status}`);
    }
    const body = await res.json();
    if (!body.ok) {
      throw new Error(`getUpdates API error: ${body.description || 'unknown'}`);
    }
    return queue.persistBatch(body.result || [], allowedUserIds);
  } finally {
    clearTimeout(abortTimer);
  }
}

/**
 * Forwards queued/failed updates from SQLite to the local-only n8n webhook.
 * Marks forwarded ONLY on HTTP 2xx.
 */
export async function flushQueueToN8n({
  queue,
  n8nWebhookUrl,
  localWebhookSecret,
  fetchImpl = fetch,
  limit = 20
}) {
  const pending = queue.getPendingForForward(limit);
  let forwarded = 0;
  let failed = 0;

  for (const row of pending) {
    try {
      const payload = JSON.parse(row.payload_json);
      const res = await fetchImpl(n8nWebhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-anggana-local-secret': localWebhookSecret
        },
        body: JSON.stringify({
          updateId: row.update_id,
          updateType: row.update_type,
          telegramUserId: row.telegram_user_id,
          chatId: row.chat_id,
          payload
        })
      });
      if (res.status >= 200 && res.status < 300) {
        queue.markForwarded(row.update_id);
        forwarded += 1;
      } else {
        queue.markFailed(row.update_id, `n8n HTTP ${res.status}`);
        failed += 1;
      }
    } catch (err) {
      queue.markFailed(row.update_id, err.message || 'network error');
      failed += 1;
    }
  }
  return { attempted: pending.length, forwarded, failed };
}

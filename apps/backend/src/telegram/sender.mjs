/**
 * Redacts any Telegram bot token pattern before logging or returning errors.
 */
export function sanitizeTelegramError(message) {
  return String(message || 'unknown error').replace(/bot[0-9A-Za-z:_-]+/g, 'bot[REDACTED]');
}

/**
 * Sends a text reply via Telegram Bot API sendMessage with bounded retry
 * for transient network/5xx/429 failures. Never logs secrets.
 */
export async function sendTelegramMessage({
  botToken,
  chatId,
  text,
  fetchImpl = fetch,
  apiBase = 'https://api.telegram.org',
  maxAttempts = 2,
  retryDelayMs = 250
}) {
  if (!botToken || botToken.startsWith('STORE_')) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not configured.' };
  }
  if (!Number.isInteger(chatId)) {
    return { ok: false, error: 'Invalid chat_id.' };
  }

  let lastError = 'unknown error';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetchImpl(`${apiBase}/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          chat_id: chatId,
          text: String(text)
        })
      });

      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) {
        return {
          ok: true,
          messageId: body.result?.message_id ?? null,
          attempts: attempt
        };
      }

      lastError = sanitizeTelegramError(body.description || `HTTP ${res.status}`);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === maxAttempts) {
        return { ok: false, error: lastError, attempts: attempt };
      }
    } catch (err) {
      lastError = sanitizeTelegramError(err?.message || 'network error');
      if (attempt === maxAttempts) {
        return { ok: false, error: lastError, attempts: attempt };
      }
    } finally {
      clearTimeout(timer);
    }

    if (retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
    }
  }

  return { ok: false, error: lastError, attempts: maxAttempts };
}

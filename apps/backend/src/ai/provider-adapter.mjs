export class ProviderCallError extends Error {
  constructor(message, { statusCode = null, isAuthOrConfig = false, retryable = false } = {}) {
    super(sanitizeProviderError(message));
    this.statusCode = statusCode;
    this.isAuthOrConfig = isAuthOrConfig;
    this.retryable = retryable;
  }
}

export function sanitizeProviderError(message) {
  return String(message || 'AI provider error')
    .replace(/key=[^&\s]+/gi, 'key=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{10,}|AQ\.[0-9A-Za-z._-]{10,})/g, '[REDACTED_KEY]');
}

function isPlaceholder(value) {
  return !value || /^(REPLACE_|STORE_|YOUR_|OPTIONAL_)/.test(String(value).trim());
}

/**
 * Provider-agnostic Gemini REST adapter (text-only, no tool calling).
 */
export function createGeminiProvider({ apiKey, model = 'gemini-3.5-flash-lite', fetchImpl = fetch }) {
  return {
    name: 'gemini',
    model,
    configured: !isPlaceholder(apiKey),
    async generateReply({ systemPrompt, messages, maxOutputTokens = 512 }) {
      const started = Date.now();
      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      }));

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: { maxOutputTokens, temperature: 0.4 }
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const isAuthOrConfig = res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404;
          const retryable = res.status === 429 || res.status >= 500;
          throw new ProviderCallError(data.error?.message || `Gemini HTTP ${res.status}`, {
            statusCode: res.status,
            isAuthOrConfig,
            retryable
          });
        }
        const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
        if (!text) throw new ProviderCallError('Gemini returned empty response', { retryable: true });
        return {
          text,
          provider: 'gemini',
          model,
          inputTokens: data.usageMetadata?.promptTokenCount ?? null,
          outputTokens: data.usageMetadata?.candidatesTokenCount ?? null,
          latencyMs: Date.now() - started
        };
      } catch (err) {
        if (err instanceof ProviderCallError) throw err;
        throw new ProviderCallError(err?.message || 'Gemini network error', { retryable: true });
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

/**
 * Provider-agnostic OpenAI-compatible REST adapter (text-only, no tool calling).
 */
export function createOpenAiProvider({ apiKey, model = 'gpt-4o-mini', baseUrl = 'https://api.openai.com/v1', fetchImpl = fetch }) {
  return {
    name: 'openai',
    model,
    configured: !isPlaceholder(apiKey),
    async generateReply({ systemPrompt, messages, maxOutputTokens = 512 }) {
      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            max_tokens: maxOutputTokens,
            temperature: 0.4,
            messages: [
              { role: 'system', content: systemPrompt },
              ...messages.map((m) => ({
                role: m.role === 'assistant' ? 'assistant' : 'user',
                content: m.content
              }))
            ]
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const isAuthOrConfig = res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404;
          const retryable = res.status === 429 || res.status >= 500;
          throw new ProviderCallError(data.error?.message || `OpenAI HTTP ${res.status}`, {
            statusCode: res.status,
            isAuthOrConfig,
            retryable
          });
        }
        const text = data.choices?.[0]?.message?.content?.trim();
        if (!text) throw new ProviderCallError('OpenAI returned empty response', { retryable: true });
        return {
          text,
          provider: 'openai',
          model,
          inputTokens: data.usage?.prompt_tokens ?? null,
          outputTokens: data.usage?.completion_tokens ?? null,
          latencyMs: Date.now() - started
        };
      } catch (err) {
        if (err instanceof ProviderCallError) throw err;
        throw new ProviderCallError(err?.message || 'OpenAI network error', { retryable: true });
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

/**
 * Resolves the active AI provider from environment variables.
 * Never enables paid API calls unless AI_BRAIN_ENABLED=true and a real key is present.
 */
export function createAiProviderFromEnv(env = process.env, fetchImpl = fetch) {
  const enabled = env.AI_BRAIN_ENABLED === 'true';
  const hasGemini = !isPlaceholder(env.GEMINI_API_KEY);
  const hasOpenAi = !isPlaceholder(env.OPENAI_API_KEY);

  if (enabled && hasGemini) {
    return createGeminiProvider({ apiKey: env.GEMINI_API_KEY, model: env.AI_GEMINI_MODEL || env.GEMINI_MODEL || 'gemini-3.5-flash-lite', fetchImpl });
  }
  if (enabled && hasOpenAi) {
    return createOpenAiProvider({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL || 'gpt-4o-mini', fetchImpl });
  }

  return {
    name: 'disabled',
    model: null,
    configured: false,
    reason: !enabled
      ? 'AI_BRAIN_ENABLED is not true (cost-safe default).'
      : 'No valid GEMINI_API_KEY or OPENAI_API_KEY configured.',
    async generateReply() {
      throw new Error('AI provider is not enabled or configured.');
    }
  };
}

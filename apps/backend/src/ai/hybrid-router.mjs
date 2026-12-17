import {
  createGeminiProvider,
  createOpenAiProvider,
  sanitizeProviderError,
  ProviderCallError
} from './provider-adapter.mjs';
import { createBudgetManagerFromEnv } from './budget-manager.mjs';

export class ProviderCircuitBreaker {
  constructor({ failureThreshold = 3, cooldownMs = 60_000 } = {}) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this.state = new Map();
  }

  _entry(name) {
    if (!this.state.has(name)) {
      this.state.set(name, { failures: 0, openUntil: 0, authBlocked: false });
    }
    return this.state.get(name);
  }

  canCall(name, nowMs = Date.now()) {
    const e = this._entry(name);
    if (e.authBlocked) return false;
    if (e.openUntil > nowMs) return false;
    return true;
  }

  recordSuccess(name) {
    const e = this._entry(name);
    e.failures = 0;
    e.openUntil = 0;
    e.authBlocked = false;
  }

  recordFailure(name, { isAuthOrConfig = false } = {}, nowMs = Date.now()) {
    const e = this._entry(name);
    if (isAuthOrConfig) {
      // Auth/config errors trip immediately to avoid hammering bad credentials
      e.authBlocked = true;
      e.openUntil = nowMs + this.cooldownMs;
      return;
    }
    e.failures += 1;
    if (e.failures >= this.failureThreshold) {
      e.openUntil = nowMs + this.cooldownMs;
    }
  }

  getStatus(name, nowMs = Date.now()) {
    const e = this._entry(name);
    return {
      failures: e.failures,
      authBlocked: e.authBlocked,
      open: e.authBlocked || e.openUntil > nowMs
    };
  }
}

/**
 * Sequential Hybrid AI Router:
 * - Primary provider runs first (never parallel).
 * - Fallback runs ONLY on eligible primary transient failures, when routingMode === 'hybrid',
 *   circuit is closed, and AiBudgetManager allows paid fallback.
 */
export function createHybridAiRouter({
  routingMode = 'hybrid',
  primaryProvider = null,
  fallbackProvider = null,
  budgetManager = createBudgetManagerFromEnv({}),
  circuitBreaker = new ProviderCircuitBreaker(),
  maxPrimaryRetries = 1,
  retryDelayMs = 200,
  nowFn = () => new Date()
} = {}) {
  const primaryConfigured = Boolean(primaryProvider && primaryProvider.configured);
  const fallbackConfigured = Boolean(fallbackProvider && fallbackProvider.configured);
  const configured = routingMode !== 'disabled' && (primaryConfigured || (routingMode === 'hybrid' && fallbackConfigured));

  async function callWithRetry(provider, payload, maxRetries) {
    let lastErr;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await provider.generateReply(payload);
        circuitBreaker.recordSuccess(provider.name);
        return res;
      } catch (err) {
        lastErr = err;
        const isAuth = Boolean(err?.isAuthOrConfig);
        const retryable = Boolean(err?.retryable) && !isAuth;
        if (!retryable || attempt === maxRetries) {
          circuitBreaker.recordFailure(provider.name, { isAuthOrConfig: isAuth }, nowFn().getTime());
          throw err;
        }
        if (retryDelayMs > 0) {
          await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  }

  return {
    name: `hybrid(${primaryProvider?.name || 'none'}->${fallbackProvider?.name || 'none'})`,
    model: primaryProvider?.model || fallbackProvider?.model || null,
    configured,
    routingMode,
    budgetManager,
    circuitBreaker,
    async generateReply({ systemPrompt, messages, maxOutputTokens = 512 }) {
      const now = nowFn();
      const nowMs = now.getTime();
      if (!configured) {
        throw new ProviderCallError('AI router is disabled or unconfigured.', { isAuthOrConfig: true });
      }

      let primaryErr = null;

      // 1. Try Primary Provider (Gemini free tier target)
      if (primaryConfigured && circuitBreaker.canCall(primaryProvider.name, nowMs)) {
        try {
          const res = await callWithRetry(primaryProvider, { systemPrompt, messages, maxOutputTokens }, maxPrimaryRetries);
          const { summary } = budgetManager.recordUsage({
            provider: res.provider || primaryProvider.name,
            model: res.model || primaryProvider.model,
            inputTokens: res.inputTokens,
            outputTokens: res.outputTokens,
            isFallback: false,
            now
          });
          return { ...res, usedFallback: false, budgetWarnings: summary.warnings };
        } catch (err) {
          primaryErr = err;
          // Do not fall back on auth/config errors
          if (err?.isAuthOrConfig) {
            throw err;
          }
        }
      } else if (primaryConfigured) {
        primaryErr = new ProviderCallError(`Primary provider '${primaryProvider.name}' circuit is open.`, { retryable: true });
      }

      // 2. Check Fallback Eligibility
      if (routingMode !== 'hybrid' || !fallbackConfigured) {
        throw primaryErr || new ProviderCallError('Primary failed and fallback is disabled.');
      }

      if (!circuitBreaker.canCall(fallbackProvider.name, nowMs)) {
        throw new ProviderCallError(`Fallback provider '${fallbackProvider.name}' circuit is open.`, { retryable: true });
      }

      const budgetCheck = budgetManager.canUsePaidProvider({ isFallback: true, now });
      if (!budgetCheck.allowed) {
        throw new ProviderCallError(`Paid fallback blocked: ${budgetCheck.reason}`, { isAuthOrConfig: false });
      }

      // 3. Call Paid Fallback Provider (OpenAI)
      const fbRes = await callWithRetry(fallbackProvider, { systemPrompt, messages, maxOutputTokens }, 0);
      const { summary } = budgetManager.recordUsage({
        provider: fbRes.provider || fallbackProvider.name,
        model: fbRes.model || fallbackProvider.model,
        inputTokens: fbRes.inputTokens,
        outputTokens: fbRes.outputTokens,
        isFallback: true,
        now
      });
      return { ...fbRes, usedFallback: true, budgetWarnings: summary.warnings };
    }
  };
}

export function createHybridRouterFromEnv(env = process.env, fetchImpl = fetch) {
  const enabled = env.AI_BRAIN_ENABLED === 'true';
  if (!enabled) {
    return createHybridAiRouter({ routingMode: 'disabled' });
  }

  const routingMode = env.AI_ROUTING_MODE || 'hybrid';
  const gemini = createGeminiProvider({
    apiKey: env.GEMINI_API_KEY,
    model: env.AI_GEMINI_MODEL || env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    fetchImpl
  });
  const openai = createOpenAiProvider({
    apiKey: env.OPENAI_API_KEY,
    model: env.AI_OPENAI_MODEL || env.OPENAI_MODEL || 'gpt-4o-mini',
    fetchImpl
  });

  const primaryName = (env.AI_PRIMARY_PROVIDER || 'gemini').toLowerCase();
  const fallbackName = (env.AI_FALLBACK_PROVIDER || 'openai').toLowerCase();
  const map = { gemini, openai };

  return createHybridAiRouter({
    routingMode,
    primaryProvider: map[primaryName] || null,
    fallbackProvider: map[fallbackName] || null,
    budgetManager: createBudgetManagerFromEnv(env),
    maxPrimaryRetries: Number(env.AI_PRIMARY_MAX_RETRIES ?? 1),
    retryDelayMs: Number(env.AI_RETRY_DELAY_MS ?? 200)
  });
}

export { sanitizeProviderError };

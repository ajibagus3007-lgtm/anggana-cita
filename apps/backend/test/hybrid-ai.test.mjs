import test from 'node:test';
import assert from 'node:assert/strict';
import { AiBudgetManager } from '../src/ai/budget-manager.mjs';
import { createHybridAiRouter, ProviderCircuitBreaker } from '../src/ai/hybrid-router.mjs';
import { ProviderCallError } from '../src/ai/provider-adapter.mjs';

function makeMockProvider(name, impl) {
  return {
    name,
    model: `${name}-model`,
    configured: true,
    generateReply: impl
  };
}

test('Hybrid router: Gemini succeeds -> OpenAI fallback is NOT called', async () => {
  let openaiCalls = 0;
  const gemini = makeMockProvider('gemini', async () => ({
    text: 'Jawaban Gemini',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    inputTokens: 100,
    outputTokens: 50
  }));
  const openai = makeMockProvider('openai', async () => {
    openaiCalls++;
    return { text: 'Jawaban OpenAI', provider: 'openai', model: 'gpt-4o-mini', inputTokens: 10, outputTokens: 10 };
  });

  const router = createHybridAiRouter({
    routingMode: 'hybrid',
    primaryProvider: gemini,
    fallbackProvider: openai,
    retryDelayMs: 0
  });

  const res = await router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: 'halo' }] });
  assert.equal(res.text, 'Jawaban Gemini');
  assert.equal(res.usedFallback, false);
  assert.equal(openaiCalls, 0);
});

test('Hybrid router: Gemini transient failure -> falls back to OpenAI', async () => {
  let geminiCalls = 0;
  let openaiCalls = 0;
  const gemini = makeMockProvider('gemini', async () => {
    geminiCalls++;
    throw new ProviderCallError('Service unavailable', { statusCode: 503, retryable: true });
  });
  const openai = makeMockProvider('openai', async () => {
    openaiCalls++;
    return { text: 'Fallback OpenAI OK', provider: 'openai', model: 'gpt-4o-mini', inputTokens: 100, outputTokens: 40 };
  });

  const router = createHybridAiRouter({
    routingMode: 'hybrid',
    primaryProvider: gemini,
    fallbackProvider: openai,
    maxPrimaryRetries: 1,
    retryDelayMs: 0
  });

  const res = await router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: 'halo' }] });
  assert.equal(geminiCalls, 2); // 1 initial + 1 retry
  assert.equal(openaiCalls, 1);
  assert.equal(res.usedFallback, true);
  assert.equal(res.text, 'Fallback OpenAI OK');
});

test('Hybrid router: both providers fail -> throws error cleanly', async () => {
  const gemini = makeMockProvider('gemini', async () => {
    throw new ProviderCallError('Gemini 500', { statusCode: 500, retryable: true });
  });
  const openai = makeMockProvider('openai', async () => {
    throw new ProviderCallError('OpenAI 502', { statusCode: 502, retryable: true });
  });

  const router = createHybridAiRouter({
    routingMode: 'hybrid',
    primaryProvider: gemini,
    fallbackProvider: openai,
    maxPrimaryRetries: 0,
    retryDelayMs: 0
  });

  await assert.rejects(
    () => router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: 'halo' }] }),
    /OpenAI 502/
  );
});

test('Hybrid router: fallback disabled (primary_only) does NOT call OpenAI on Gemini failure', async () => {
  let openaiCalls = 0;
  const gemini = makeMockProvider('gemini', async () => {
    throw new ProviderCallError('Gemini 429', { statusCode: 429, retryable: true });
  });
  const openai = makeMockProvider('openai', async () => {
    openaiCalls++;
    return { text: 'Should not run' };
  });

  const router = createHybridAiRouter({
    routingMode: 'primary_only',
    primaryProvider: gemini,
    fallbackProvider: openai,
    maxPrimaryRetries: 0,
    retryDelayMs: 0
  });

  await assert.rejects(() => router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: 'halo' }] }));
  assert.equal(openaiCalls, 0);
});

test('Hybrid router: auth/config error on primary does NOT fall back and trips circuit breaker', async () => {
  let openaiCalls = 0;
  let geminiCalls = 0;
  const gemini = makeMockProvider('gemini', async () => {
    geminiCalls++;
    throw new ProviderCallError('Invalid API key', { statusCode: 401, isAuthOrConfig: true, retryable: false });
  });
  const openai = makeMockProvider('openai', async () => {
    openaiCalls++;
    return { text: 'Should not run' };
  });

  const cb = new ProviderCircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 });
  const router = createHybridAiRouter({
    routingMode: 'hybrid',
    primaryProvider: gemini,
    fallbackProvider: openai,
    circuitBreaker: cb,
    retryDelayMs: 0
  });

  await assert.rejects(() => router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: 'halo' }] }));
  assert.equal(geminiCalls, 1);
  assert.equal(openaiCalls, 0);
  assert.equal(cb.getStatus('gemini').open, true);
});

test('Circuit breaker opens after threshold transient failures and skips primary until cooldown', async () => {
  let geminiCalls = 0;
  const gemini = makeMockProvider('gemini', async () => {
    geminiCalls++;
    throw new ProviderCallError('Timeout', { statusCode: 504, retryable: true });
  });
  const openai = makeMockProvider('openai', async () => ({
    text: 'OpenAI OK',
    provider: 'openai',
    model: 'gpt-4o-mini',
    inputTokens: 10,
    outputTokens: 10
  }));

  let nowMs = 1_000_000;
  const cb = new ProviderCircuitBreaker({ failureThreshold: 2, cooldownMs: 30_000 });
  const router = createHybridAiRouter({
    routingMode: 'hybrid',
    primaryProvider: gemini,
    fallbackProvider: openai,
    circuitBreaker: cb,
    maxPrimaryRetries: 0,
    retryDelayMs: 0,
    nowFn: () => new Date(nowMs)
  });

  await router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: '1' }] });
  await router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: '2' }] });
  assert.equal(geminiCalls, 2);
  assert.equal(cb.getStatus('gemini', nowMs).open, true);

  // 3rd call within cooldown skips Gemini completely
  await router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: '3' }] });
  assert.equal(geminiCalls, 2);
});

test('BudgetManager enforces Rp40.000 operational cap, warns at 70%/90%, logs without prompts/secrets, and resets monthly', async () => {
  let currentNow = new Date('2026-12-16T05:00:00.000Z');
  const bm = new AiBudgetManager({
    monthlyBudgetIdr: 50000,
    fallbackBudgetIdr: 40000,
    reserveIdr: 10000,
    usdToIdrRate: 16000
  });

  // 70% of 40.000 = 28.000
  const r70 = bm.recordUsage({ provider: 'openai', model: 'gpt-4o-mini', inputTokens: 100, outputTokens: 50, isFallback: true, estimatedCostIdr: 28000, now: currentNow });
  assert.deepEqual(r70.summary.warnings, ['BUDGET_70_PERCENT']);
  assert.equal(bm.canUsePaidProvider({ isFallback: true, now: currentNow }).allowed, true);

  // Ensure recorded usage contains NO prompt or secret fields
  assert.equal('prompt' in r70.entry, false);
  assert.equal('apiKey' in r70.entry, false);

  // 90% of 40.000 = 36.000
  const r90 = bm.recordUsage({ provider: 'openai', model: 'gpt-4o-mini', isFallback: true, estimatedCostIdr: 8000, now: currentNow });
  assert.deepEqual(r90.summary.warnings, ['BUDGET_90_PERCENT']);

  // Reach 40.000 cap (leaving 10.000 reserve untouched) -> must reject paid fallback
  bm.recordUsage({ provider: 'openai', model: 'gpt-4o-mini', isFallback: true, estimatedCostIdr: 4000, now: currentNow });
  const blocked = bm.canUsePaidProvider({ isFallback: true, now: currentNow });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'MONTHLY_OPERATIONAL_BUDGET_EXHAUSTED');

  // Verify router blocks OpenAI fallback when budget exhausted
  const gemini = makeMockProvider('gemini', async () => { throw new ProviderCallError('503', { statusCode: 503, retryable: true }); });
  let openaiCalls = 0;
  const openai = makeMockProvider('openai', async () => { openaiCalls++; return { text: 'x' }; });
  const router = createHybridAiRouter({
    routingMode: 'hybrid',
    primaryProvider: gemini,
    fallbackProvider: openai,
    budgetManager: bm,
    maxPrimaryRetries: 0,
    retryDelayMs: 0,
    nowFn: () => currentNow
  });
  await assert.rejects(() => router.generateReply({ systemPrompt: 'sys', messages: [{ role: 'user', content: 'hi' }] }), /BUDGET_EXHAUSTED/);
  assert.equal(openaiCalls, 0);

  // Monthly reset in January 2027
  currentNow = new Date('2027-01-01T00:00:00.000Z');
  const nextMonth = bm.canUsePaidProvider({ isFallback: true, now: currentNow });
  assert.equal(nextMonth.allowed, true);
  assert.equal(nextMonth.summary.totalSpentIdr, 0);
});

/**
 * Tracks monthly AI usage and enforces IDR budget caps with configurable exchange rate.
 * Never stores full prompts or API keys.
 */
export class AiBudgetManager {
  constructor({
    monthlyBudgetIdr = 50000,
    fallbackBudgetIdr = 40000,
    reserveIdr = 10000,
    usdToIdrRate = 16000,
    pricingUsdPer1M = {
      gemini: { input: 0, output: 0 },
      openai: { input: 0.15, output: 0.60 }
    }
  } = {}) {
    this.monthlyBudgetIdr = Number(monthlyBudgetIdr);
    this.fallbackBudgetIdr = Number(fallbackBudgetIdr);
    this.reserveIdr = Number(reserveIdr);
    this.usdToIdrRate = Number(usdToIdrRate);
    this.pricingUsdPer1M = pricingUsdPer1M;
    this.records = [];
  }

  getMonthKey(now = new Date()) {
    return now.toISOString().slice(0, 7); // YYYY-MM (UTC)
  }

  estimateCostIdr({ provider, inputTokens = 0, outputTokens = 0 }) {
    const rates = this.pricingUsdPer1M[provider] || { input: 0, output: 0 };
    const inUsd = (Math.max(0, Number(inputTokens || 0)) / 1_000_000) * rates.input;
    const outUsd = (Math.max(0, Number(outputTokens || 0)) / 1_000_000) * rates.output;
    return Math.round((inUsd + outUsd) * this.usdToIdrRate * 100) / 100;
  }

  getMonthlySummary(now = new Date()) {
    const month = this.getMonthKey(now);
    const monthRecords = this.records.filter((r) => r.month === month);
    const totalSpentIdr = monthRecords.reduce((acc, r) => acc + r.estimatedCostIdr, 0);
    const fallbackSpentIdr = monthRecords
      .filter((r) => r.isFallback)
      .reduce((acc, r) => acc + r.estimatedCostIdr, 0);

    const operationalCapIdr = Math.max(0, this.monthlyBudgetIdr - this.reserveIdr);
    const utilizationRatio = operationalCapIdr > 0 ? totalSpentIdr / operationalCapIdr : 1;
    const warnings = [];
    if (utilizationRatio >= 0.9) warnings.push('BUDGET_90_PERCENT');
    else if (utilizationRatio >= 0.7) warnings.push('BUDGET_70_PERCENT');

    return {
      month,
      monthlyBudgetIdr: this.monthlyBudgetIdr,
      fallbackBudgetIdr: this.fallbackBudgetIdr,
      reserveIdr: this.reserveIdr,
      operationalCapIdr,
      totalSpentIdr: Math.round(totalSpentIdr * 100) / 100,
      fallbackSpentIdr: Math.round(fallbackSpentIdr * 100) / 100,
      warnings
    };
  }

  canUsePaidProvider({ isFallback = false, now = new Date() } = {}) {
    const summary = this.getMonthlySummary(now);
    if (summary.totalSpentIdr >= summary.operationalCapIdr) {
      return { allowed: false, reason: 'MONTHLY_OPERATIONAL_BUDGET_EXHAUSTED', summary };
    }
    if (isFallback && summary.fallbackSpentIdr >= this.fallbackBudgetIdr) {
      return { allowed: false, reason: 'FALLBACK_BUDGET_EXHAUSTED', summary };
    }
    return { allowed: true, reason: null, summary };
  }

  recordUsage({
    provider,
    model = null,
    inputTokens = 0,
    outputTokens = 0,
    isFallback = false,
    estimatedCostIdr = null,
    now = new Date()
  }) {
    const cost = estimatedCostIdr !== null
      ? Number(estimatedCostIdr)
      : this.estimateCostIdr({ provider, inputTokens, outputTokens });

    const entry = {
      month: this.getMonthKey(now),
      timestamp: now.toISOString(),
      provider,
      model,
      inputTokens: Number(inputTokens || 0),
      outputTokens: Number(outputTokens || 0),
      estimatedCostIdr: cost,
      isFallback
    };
    this.records.push(entry);
    return { entry, summary: this.getMonthlySummary(now) };
  }
}

export function createBudgetManagerFromEnv(env = process.env) {
  return new AiBudgetManager({
    monthlyBudgetIdr: Number(env.AI_MONTHLY_BUDGET_IDR || 50000),
    fallbackBudgetIdr: Number(env.AI_FALLBACK_BUDGET_IDR || 40000),
    reserveIdr: Number(env.AI_BUDGET_RESERVE_IDR || 10000),
    usdToIdrRate: Number(env.AI_USD_TO_IDR_RATE || 16000),
    pricingUsdPer1M: {
      gemini: {
        input: Number(env.AI_GEMINI_INPUT_USD_PER_1M || 0),
        output: Number(env.AI_GEMINI_OUTPUT_USD_PER_1M || 0)
      },
      openai: {
        input: Number(env.AI_OPENAI_INPUT_USD_PER_1M || 0.15),
        output: Number(env.AI_OPENAI_OUTPUT_USD_PER_1M || 0.60)
      }
    }
  });
}

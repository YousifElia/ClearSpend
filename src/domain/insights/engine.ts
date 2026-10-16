import { monthsWithData } from '../summary';
import type { MonthKey } from '../types';
import { ALL_RULES } from './rules';
import type { Insight, InsightContext, InsightProvider } from './types';

export const rulesInsightProvider: InsightProvider = {
  id: 'rules',
  label: 'Transparent rules',
  kind: 'rules',
  description:
    'Insights are calculated on this device from the transactions, budgets, bills and goals you’ve recorded, using fixed, documented rules. No AI service is involved.',
  generate(ctx) {
    const seen = new Set<string>();
    const results: Insight[] = [];
    for (const rule of ALL_RULES) {
      for (const insight of rule(ctx)) {
        if (seen.has(insight.id)) continue;
        seen.add(insight.id);
        results.push(insight);
      }
    }
    // One story per category: when a budget insight already covers a category, an "increase vs
    // last month" insight about the same category adds noise rather than information.
    const budgetCovered = new Set(results.filter((i) => i.rule === 'over-budget' || i.rule === 'budget-pace').map((i) => i.id.split(':')[1]));
    return results
      .filter((i) => !(i.rule === 'category-change' && i.tone === 'attention' && budgetCovered.has(i.id.split(':')[1])))
      .sort((a, b) => b.priority - a.priority);
  },
};

export function generateInsights(ctx: InsightContext, provider: InsightProvider = rulesInsightProvider): Insight[] {
  return provider.generate(ctx);
}

export interface DataCoverage {
  monthsWithData: number;
  earliestMonth: MonthKey | null;
  /** Comparisons need at least two months; trends need four. */
  canCompare: boolean;
  canTrend: boolean;
}

export function dataCoverage(ctx: Pick<InsightContext, 'transactions'>): DataCoverage {
  const months = [...monthsWithData(ctx.transactions)].sort();
  return {
    monthsWithData: months.length,
    earliestMonth: months[0] ?? null,
    canCompare: months.length >= 2,
    canTrend: months.length >= 4,
  };
}

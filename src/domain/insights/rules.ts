/**
 * Deterministic insight rules. Each rule only speaks when the recorded data supports it, and
 * every message answers: what happened, why it might matter, and what to do next.
 */
import { computeBudgetReport } from '../budgets';
import { normalizeDescription } from '../csvImport';
import { addDays, daysRemainingInMonth, formatMonth, formatMonthName, isCurrentMonth, monthRange, shiftMonth } from '../dates';
import { goalProgress } from '../goals';
import { budgetsLink, monthTransactionsLink } from '../links';
import { monthlyEquivalentMinor } from '../recurring';
import { computeMonthTotals, countsInReports, UNCATEGORIZED } from '../summary';
import { compareCategorySpending, comparisonPeriods } from './compare';
import type { Insight, InsightContext, InsightRule } from './types';

const DOLLARS_20 = 2000;

function monthTx(ctx: InsightContext, month: string) {
  return ctx.byMonth.get(month) ?? [];
}

function reportableCount(ctx: InsightContext, month: string): number {
  return monthTx(ctx, month).filter(countsInReports).length;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function periodLabel(ctx: InsightContext): { current: string; previous: string; monthToDate: boolean } {
  if (isCurrentMonth(ctx.month, ctx.today)) {
    return { current: 'so far this month', previous: 'at the same point last month', monthToDate: true };
  }
  return {
    current: `in ${formatMonthName(ctx.month, ctx.settings.locale)}`,
    previous: `in ${formatMonthName(shiftMonth(ctx.month, -1), ctx.settings.locale)}`,
    monthToDate: false,
  };
}

function budgetReport(ctx: InsightContext) {
  return computeBudgetReport(ctx.month, ctx.budgets, monthTx(ctx, ctx.month), {
    today: ctx.today,
    warningThreshold: ctx.settings.budgetWarningThreshold,
    pacingAlerts: ctx.settings.pacingAlerts,
  });
}

export const budgetPaceRule: InsightRule = (ctx) => {
  if (!isCurrentMonth(ctx.month, ctx.today)) return [];
  const report = budgetReport(ctx);
  return report.lines
    .filter(
      (line) =>
        (line.aheadOfPace && line.status === 'on-track') ||
        // A warning driven almost entirely by fixed bill payments isn't something to act on.
        (line.status === 'warning' && line.committedMinor < line.spentMinor * 0.8),
    )
    .map((line): Insight => {
      const name = ctx.categoryName(line.categoryId);
      const used = Math.round(line.usedPercent ?? 0);
      const days = report.daysRemaining;
      const projected = line.projectedMinor;
      const committed = line.committedMinor > 0 ? ` (${ctx.fmt(line.committedMinor)} of that is recorded bill payments)` : '';
      const projection =
        projected !== null
          ? ` If your other spending here continues at the same daily rate, you’d reach about ${ctx.fmt(projected)} by month end — an estimate, not a certainty.`
          : '';
      return {
        id: `budget-pace:${line.categoryId}:${ctx.month}`,
        rule: 'budget-pace',
        tone: 'attention',
        basis: projected !== null ? 'mixed' : 'observed',
        title: `You’ve used ${used}% of your ${name} budget, with ${plural(days, 'day')} left in the month.`,
        why: `${ctx.fmt(line.spentMinor)} is already spent${committed}; ${ctx.fmt(line.remainingMinor)} of the ${ctx.fmt(line.limitMinor)} limit remains.${projection}`,
        action: `Look over this month’s ${name} transactions, or raise the limit if it was unrealistic to begin with.`,
        evidence: [
          { label: 'Spent', value: ctx.fmt(line.spentMinor) },
          { label: 'Budget', value: ctx.fmt(line.limitMinor) },
          { label: 'Remaining', value: ctx.fmt(line.remainingMinor) },
          { label: 'Month elapsed', value: `${Math.round(report.elapsedFraction * 100)}%` },
        ],
        link: { label: `View ${name} transactions`, to: monthTransactionsLink(ctx.month, { category: line.categoryId, type: 'expense' }) },
        priority: 85 + used / 100,
      };
    });
};

export const overBudgetRule: InsightRule = (ctx) => {
  const report = budgetReport(ctx);
  const monthLabel = formatMonth(ctx.month, ctx.settings.locale);
  return report.lines
    .filter((line) => line.status === 'over')
    .map((line): Insight => {
      const name = ctx.categoryName(line.categoryId);
      return {
        id: `over-budget:${line.categoryId}:${ctx.month}`,
        rule: 'over-budget',
        tone: 'attention',
        basis: 'observed',
        title: `${name} is ${ctx.fmt(-line.remainingMinor)} over budget for ${monthLabel}.`,
        why: `You set ${ctx.fmt(line.limitMinor)} and spent ${ctx.fmt(line.spentMinor)}. Going over in one category leaves less room elsewhere — unless it was a deliberate choice.`,
        action: 'If it was worth it, move budget from a category with room left. If not, check which purchases drove it.',
        evidence: [
          { label: 'Spent', value: ctx.fmt(line.spentMinor) },
          { label: 'Budget', value: ctx.fmt(line.limitMinor) },
          { label: 'Over by', value: ctx.fmt(-line.remainingMinor) },
        ],
        link: { label: 'Review budget', to: budgetsLink(ctx.month) },
        records: { label: `View the ${name} transactions`, to: monthTransactionsLink(ctx.month, { category: line.categoryId, type: 'expense' }) },
        priority: 90,
      };
    });
};

export const withinBudgetRule: InsightRule = (ctx) => {
  if (ctx.month >= ctx.today.slice(0, 7)) return []; // only once a month is complete
  const report = budgetReport(ctx);
  if (report.lines.length === 0) return [];
  const within = report.lines.filter((l) => l.spentMinor <= l.limitMinor);
  if (within.length === 0) return [];
  const monthName = formatMonthName(ctx.month, ctx.settings.locale);
  const names = within.slice(0, 3).map((l) => ctx.categoryName(l.categoryId));
  const all = within.length === report.lines.length;
  const title = all
    ? report.lines.length === 1
      ? `You stayed within your ${names[0]} budget in ${monthName}.`
      : `You stayed within all ${report.lines.length} of your budgets in ${monthName}.`
    : `You stayed within your ${names.join(', ')} ${within.length === 1 ? 'budget' : 'budgets'} in ${monthName}.`;
  const leftover = within.reduce((sum, l) => sum + l.remainingMinor, 0);
  return [
    {
      id: `within-budget:${ctx.month}`,
      rule: 'within-budget',
      tone: 'positive',
      basis: 'observed',
      title,
      why: `Following a plan you set yourself is the core budgeting skill. Together these categories finished ${ctx.fmt(leftover)} under their limits.`,
      action: 'If a limit had lots left over, you could lower it next month and point the difference at a savings goal.',
      evidence: [
        { label: 'Within budget', value: `${within.length} of ${report.lines.length}` },
        { label: 'Left over', value: ctx.fmt(leftover) },
      ],
      link: { label: 'See budgets', to: budgetsLink(ctx.month) },
      records: { label: `View ${monthName}’s expenses`, to: monthTransactionsLink(ctx.month, { type: 'expense' }) },
      priority: 45,
    },
  ];
};

export const categoryChangeRule: InsightRule = (ctx) => {
  if (ctx.month > ctx.today.slice(0, 7)) return []; // a future month has no spending to compare yet
  const periods = comparisonPeriods(ctx.month, ctx.today);
  if (reportableCount(ctx, periods.previousMonth) < 3) return []; // not enough history to compare
  const comparison = compareCategorySpending(monthTx(ctx, ctx.month), monthTx(ctx, periods.previousMonth), periods);
  const labels = periodLabel(ctx);
  const significant = comparison.rows.filter(
    (row) => row.key !== UNCATEGORIZED && Math.abs(row.diffMinor) >= Math.max(DOLLARS_20, Math.round(row.previousMinor * 0.25)),
  );
  const increases = significant.filter((r) => r.diffMinor > 0).slice(0, 2);
  const decreases = significant.filter((r) => r.diffMinor < 0).slice(0, 1);
  return [...increases, ...decreases].map((row): Insight => {
    const name = ctx.categoryName(row.key);
    const increase = row.diffMinor > 0;
    const link = { label: `View ${name} transactions`, to: monthTransactionsLink(ctx.month, { category: row.key, type: 'expense' }) };
    const evidence = [
      { label: labels.monthToDate ? 'This month so far' : formatMonth(ctx.month, ctx.settings.locale), value: ctx.fmt(row.currentMinor) },
      {
        label: labels.monthToDate ? 'Same days last month' : formatMonth(periods.previousMonth, ctx.settings.locale),
        value: ctx.fmt(row.previousMinor),
      },
      { label: 'Difference', value: ctx.fmt(Math.abs(row.diffMinor)) },
    ];
    if (increase) {
      return {
        id: `category-change:${row.key}:${ctx.month}`,
        rule: 'category-change',
        tone: 'attention',
        basis: 'observed',
        title:
          row.previousMinor === 0
            ? `You spent ${ctx.fmt(row.currentMinor)} on ${name} ${labels.current}, and none ${labels.previous}.`
            : `You spent ${ctx.fmt(row.diffMinor)} more on ${name} ${labels.current} than ${labels.previous}.`,
        why: 'The figures show what changed, not why. The transactions behind it will show whether it was a single purchase or several smaller ones.',
        action: `Open the ${name} transactions to see which purchases made the difference.`,
        evidence,
        link,
        priority: 75,
      };
    }
    return {
      id: `category-change:${row.key}:${ctx.month}`,
      rule: 'category-change',
      tone: 'positive',
      basis: 'observed',
      title: `You spent ${ctx.fmt(-row.diffMinor)} less on ${name} ${labels.current} than ${labels.previous}.`,
      why: 'Money not spent here is available for other plans this month.',
      action: 'If you’d like to keep the difference, you could record it as a savings contribution now, before it’s spent elsewhere.',
      evidence,
      link,
      priority: 42,
    };
  });
};

export const consecutiveIncreaseRule: InsightRule = (ctx) => {
  // Use complete months only: the selected month if finished, otherwise the month before it.
  const lastComplete = isCurrentMonth(ctx.month, ctx.today) || ctx.month > ctx.today.slice(0, 7) ? shiftMonth(ctx.month, -1) : ctx.month;
  const months = [3, 2, 1, 0].map((n) => shiftMonth(lastComplete, -n));
  if (months.some((m) => reportableCount(ctx, m) < 3)) return []; // every month needs real data
  const totals = months.map((m) => computeMonthTotals(monthTx(ctx, m), m).spendingByCategory);
  const keys = new Set([...totals.flatMap((t) => [...t.keys()])]);
  const results: Insight[] = [];
  for (const key of keys) {
    if (key === UNCATEGORIZED) continue;
    const values = totals.map((t) => t.get(key) ?? 0);
    const increasing = values.every((v, i) => i === 0 || v > values[i - 1]!);
    if (!increasing || values[0]! <= 0 || values[3]! - values[0]! < DOLLARS_20) continue;
    const name = ctx.categoryName(key);
    results.push({
      id: `consecutive-increase:${key}:${lastComplete}`,
      rule: 'consecutive-increase',
      tone: 'attention',
      basis: 'observed',
      title: `${name} spending has increased for three consecutive months.`,
      why: 'Three increases in a row is a trend rather than a single unusual month. If it isn’t what you intended, it’s easier to adjust early.',
      action: `Look through these months’ ${name} transactions to see what grew, then decide whether to adjust your spending or your ${name} budget.`,
      evidence: months.map((m, i) => ({ label: formatMonth(m, ctx.settings.locale, 'short'), value: ctx.fmt(values[i]!) })),
      link: { label: `View ${name} transactions`, to: monthTransactionsLink(lastComplete, { category: key, type: 'expense' }) },
      priority: 72,
    });
  }
  return results.slice(0, 2);
};

export const subscriptionsRule: InsightRule = (ctx) => {
  const subs = ctx.recurring.filter((b) => b.status === 'active' && b.isSubscription);
  if (subs.length === 0) return [];
  const monthly = subs.reduce((sum, b) => sum + monthlyEquivalentMinor(b), 0);
  return [
    {
      id: 'subscriptions-total',
      rule: 'subscriptions',
      tone: 'neutral',
      basis: 'observed',
      title: `Your recorded recurring subscriptions total ${ctx.fmt(monthly)} per month.`,
      why: `That’s about ${ctx.fmt(monthly * 12)} a year across ${plural(subs.length, 'subscription')}. Small recurring charges are easy to stop noticing. Only bills you’ve marked as subscriptions are included.`,
      action: 'Go through the list and cancel anything you no longer use or value.',
      evidence: subs
        .slice()
        .sort((a, b) => monthlyEquivalentMinor(b) - monthlyEquivalentMinor(a))
        .slice(0, 4)
        .map((b) => ({ label: b.name, value: `${ctx.fmt(monthlyEquivalentMinor(b))}/mo` })),
      link: { label: 'Review subscriptions', to: '/recurring?view=subscriptions' },
      priority: 50,
    },
  ];
};

export const savingsPaceRule: InsightRule = (ctx) => {
  if (!isCurrentMonth(ctx.month, ctx.today)) return [];
  const results: Insight[] = [];
  for (const goal of ctx.goals) {
    if (goal.archived) continue;
    const entries = ctx.goalEntries.filter((e) => e.goalId === goal.id);
    if (entries.length === 0) continue;
    const progress = goalProgress(goal, ctx.goalEntries, ctx.today, ctx.fmt);
    const link = { label: 'Open goals', to: '/goals' };
    if (progress.status === 'complete') {
      results.push({
        id: `goal-complete:${goal.id}`,
        rule: 'savings-pace',
        tone: 'positive',
        basis: 'observed',
        title: `You reached your ${goal.name} goal.`,
        why: `You’ve saved ${ctx.fmt(progress.savedMinor)} toward a ${ctx.fmt(goal.targetMinor)} target.`,
        action: 'Archive the goal when you’re ready, or set the next one while the habit is fresh.',
        evidence: [{ label: 'Saved', value: ctx.fmt(progress.savedMinor) }],
        link,
        priority: 48,
      });
      continue;
    }
    const lastEntry = entries.reduce((max, e) => (e.date > max ? e.date : max), entries[0]!.date);
    if (lastEntry < addDays(ctx.today, -60)) {
      results.push({
        id: `goal-stalled:${goal.id}`,
        rule: 'savings-pace',
        tone: 'neutral',
        basis: 'observed',
        title: `No contributions to ${goal.name} have been recorded in the last 60 days.`,
        why: `It’s at ${ctx.fmt(progress.savedMinor)} of ${ctx.fmt(goal.targetMinor)}. Regular small contributions usually beat occasional large ones.`,
        action: 'Record a contribution if you’ve saved outside the app, or pick a small amount to set aside each payday.',
        evidence: [
          { label: 'Saved', value: ctx.fmt(progress.savedMinor) },
          { label: 'Last entry', value: ctx.formatDate(lastEntry) },
        ],
        link,
        priority: 52,
      });
      continue;
    }
    const projection = progress.projection;
    if (!goal.targetDate || !projection || projection.projectedDate === null || projection.monthsLate === null) continue;
    if (projection.monthsLate >= 1) {
      results.push({
        id: `goal-behind:${goal.id}`,
        rule: 'savings-pace',
        tone: 'attention',
        basis: 'estimate',
        title: `At your current recorded savings pace, you may reach ${goal.name} about ${plural(projection.monthsLate, 'month')} later than planned.`,
        why: `Finishing by ${ctx.formatDate(goal.targetDate)} would take about ${ctx.fmt(progress.requiredPerMonthMinor ?? 0)} a month; you’ve been saving about ${ctx.fmt(projection.monthlyPaceMinor)}.`,
        action: 'You could raise regular contributions, move the target date, or accept the later date — each is a reasonable choice.',
        evidence: [
          { label: 'Projected', value: ctx.formatDate(projection.projectedDate) },
          { label: 'Target', value: ctx.formatDate(goal.targetDate) },
          { label: 'Needed per month', value: ctx.fmt(progress.requiredPerMonthMinor ?? 0) },
        ],
        assumptions: projection.assumptions,
        link,
        priority: 68,
      });
    } else {
      results.push({
        id: `goal-on-track:${goal.id}`,
        rule: 'savings-pace',
        tone: 'positive',
        basis: 'estimate',
        title: `You’re on pace to reach ${goal.name} by ${ctx.formatDate(projection.projectedDate)}.`,
        why: `That’s on or before your target of ${ctx.formatDate(goal.targetDate)}.`,
        action: 'Keep your current rhythm. If money gets tight, you have a little room before the goal slips.',
        evidence: [
          { label: 'Saving about', value: `${ctx.fmt(projection.monthlyPaceMinor)}/mo` },
          { label: 'Remaining', value: ctx.fmt(progress.remainingMinor) },
        ],
        assumptions: projection.assumptions,
        link,
        priority: 44,
      });
    }
  }
  return results;
};

export const netCashFlowRule: InsightRule = (ctx) => {
  const totals = computeMonthTotals(monthTx(ctx, ctx.month), ctx.month);
  // Mid-month cash flow mostly reflects timing (rent leaves before the second paycheque), so
  // only judge completed months or the last few days of the current one.
  if (ctx.month > ctx.today.slice(0, 7)) return [];
  if (isCurrentMonth(ctx.month, ctx.today) && daysRemainingInMonth(ctx.month, ctx.today) > 4) return [];
  if (totals.incomeMinor === 0 && totals.spendingMinor === 0) return [];
  const labels = periodLabel(ctx);
  const evidence = [
    { label: 'Income', value: ctx.fmt(totals.incomeMinor) },
    { label: 'Spending', value: ctx.fmt(totals.spendingMinor) },
  ];
  const note = 'Based on recorded income and spending; transfers between your accounts are excluded.';
  if (totals.netMinor < 0) {
    return [
      {
        id: `net-negative:${ctx.month}`,
        rule: 'net-cash-flow',
        tone: 'attention',
        basis: 'observed',
        title: `You spent ${ctx.fmt(-totals.netMinor)} more than you earned ${labels.current}.`,
        why: `That can be fine in a month with a planned large purchase or irregular income, but it can’t continue indefinitely without using savings or adding debt. ${note}`,
        action: 'Check this month’s largest expenses and whether they were one-offs.',
        evidence,
        link: { label: 'Largest expenses', to: `${monthTransactionsLink(ctx.month, { type: 'expense' })}&sort=amount-desc` },
        priority: 66,
      },
    ];
  }
  if (totals.netMinor > 0 && totals.incomeMinor > 0) {
    return [
      {
        id: `net-positive:${ctx.month}`,
        rule: 'net-cash-flow',
        tone: 'positive',
        basis: 'observed',
        title: `You earned ${ctx.fmt(totals.netMinor)} more than you spent ${labels.current}.`,
        why: `Positive cash flow is what makes saving possible. ${note}`,
        action: 'Decide where the difference should go — a savings goal, a buffer, or extra debt payments — before it gets absorbed.',
        evidence,
        link: { label: 'Savings goals', to: '/goals' },
        priority: 40,
      },
    ];
  }
  return [];
};

export const unbudgetedRule: InsightRule = (ctx) => {
  const report = budgetReport(ctx);
  if (report.lines.length === 0 || report.totalSpentMinor === 0) return [];
  const share = report.unbudgetedSpentMinor / report.totalSpentMinor;
  if (share < 0.1 || report.unbudgetedSpentMinor < DOLLARS_20) return [];
  const top = report.unbudgetedByCategory[0];
  if (!top) return [];
  const topName = ctx.categoryName(top.key);
  const monthName = formatMonthName(ctx.month, ctx.settings.locale);
  return [
    {
      id: `unbudgeted:${ctx.month}`,
      rule: 'unbudgeted',
      tone: 'neutral',
      basis: 'observed',
      title: `${ctx.fmt(report.unbudgetedSpentMinor)} of ${monthName}’s spending isn’t covered by a budget.`,
      why: `The largest part is ${topName} (${ctx.fmt(top.amountMinor)}). Unbudgeted spending still counts in your totals, but not in budget utilization — so your budget can look healthier than your month really is.`,
      action: top.key === UNCATEGORIZED ? 'Categorize those transactions first, then decide which need a budget.' : `If ${topName} is a regular expense, give it a budget.`,
      evidence: report.unbudgetedByCategory.slice(0, 3).map((e) => ({ label: ctx.categoryName(e.key), value: ctx.fmt(e.amountMinor) })),
      link: { label: 'Open budgets', to: budgetsLink(ctx.month) },
      records: { label: `View the ${topName} transactions`, to: monthTransactionsLink(ctx.month, { category: top.key, type: 'expense' }) },
      priority: 60,
    },
  ];
};

export const uncategorizedRule: InsightRule = (ctx) => {
  const uncategorized = monthTx(ctx, ctx.month).filter((t) => countsInReports(t) && t.categoryId === null);
  if (uncategorized.length === 0) return [];
  const total = uncategorized.reduce((sum, t) => sum + t.amountMinor, 0);
  return [
    {
      id: `uncategorized:${ctx.month}`,
      rule: 'uncategorized',
      tone: 'neutral',
      basis: 'observed',
      title: `${plural(uncategorized.length, 'transaction')} this month ${uncategorized.length === 1 ? 'has' : 'have'} no category.`,
      why: `Together they add up to ${ctx.fmt(total)}. Uncategorized transactions make budgets and category insights less accurate.`,
      action: 'Assign categories — it takes a minute and sharpens every other insight.',
      evidence: [{ label: 'Uncategorized total', value: ctx.fmt(total) }],
      link: { label: 'Categorize them', to: monthTransactionsLink(ctx.month, { category: 'uncategorized' }) },
      priority: 70,
    },
  ];
};

export const largeTransactionRule: InsightRule = (ctx) => {
  const range = monthRange(ctx.month);
  const lookbackStart = monthRange(shiftMonth(ctx.month, -6)).start;
  const history = ctx.transactions.filter((t) => t.type === 'expense' && !t.excluded && t.date >= lookbackStart && t.date < range.start);
  const byCategory = new Map<string, number[]>();
  for (const t of history) {
    if (!t.categoryId) continue;
    (byCategory.get(t.categoryId) ?? byCategory.set(t.categoryId, []).get(t.categoryId)!).push(t.amountMinor);
  }
  // Merchants that already appear in recent months (a monthly pass, a regular bill) aren't unusual.
  const familiar = new Set(history.map((t) => normalizeDescription(t.description)));
  let best: { ratio: number; insight: Insight } | null = null;
  for (const t of monthTx(ctx, ctx.month)) {
    if (t.type !== 'expense' || t.excluded || !t.categoryId || t.recurringId || t.amountMinor < 5000) continue;
    if (familiar.has(normalizeDescription(t.description))) continue;
    const samples = byCategory.get(t.categoryId);
    if (!samples || samples.length < 6) continue;
    const sorted = [...samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    if (median <= 0) continue;
    const ratio = t.amountMinor / median;
    if (ratio < 3 || (best && best.ratio >= ratio)) continue;
    const name = ctx.categoryName(t.categoryId);
    best = {
      ratio,
      insight: {
        id: `large-transaction:${t.id}`,
        rule: 'large-transaction',
        tone: 'neutral',
        basis: 'observed',
        title: `A ${ctx.fmt(t.amountMinor)} ${name} purchase on ${ctx.formatDate(t.date)} is about ${Math.round(ratio)}× your typical ${name} transaction.`,
        why: 'Large one-off purchases can make a month look unusual. Knowing which ones they are helps you read your trends accurately.',
        action: 'If it was planned or one-off, nothing to do. If it will be reimbursed, you can exclude it from reports.',
        evidence: [
          { label: 'This purchase', value: ctx.fmt(t.amountMinor) },
          { label: `Typical ${name}`, value: ctx.fmt(median) },
          { label: 'Merchant', value: t.description },
        ],
        link: { label: 'View transaction', to: monthTransactionsLink(ctx.month, { q: t.description, category: t.categoryId }) },
        priority: 55,
      },
    };
  }
  return best ? [best.insight] : [];
};

export const ALL_RULES: InsightRule[] = [
  overBudgetRule,
  budgetPaceRule,
  categoryChangeRule,
  consecutiveIncreaseRule,
  uncategorizedRule,
  savingsPaceRule,
  netCashFlowRule,
  unbudgetedRule,
  largeTransactionRule,
  subscriptionsRule,
  withinBudgetRule,
];

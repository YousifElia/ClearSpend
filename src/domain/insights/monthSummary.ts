/**
 * "This month at a glance": four short, factual answers and one next step.
 *
 *  1. Spending — how much, and how it compares with a fair previous period.
 *  2. Budgets — how spending compares with the limits the person set.
 *  3. Categories — the biggest increase and decrease.
 *  4. Savings — progress against each goal (projections clearly marked as estimates).
 *  → Next step — one specific, constructive action, chosen by fixed priorities.
 *
 * Everything comes from stored records. Lines that would need history the person hasn't
 * recorded say so instead of guessing; future months are never compared.
 */
import { computeBudgetReport } from '../budgets';
import { daysRemainingInMonth, formatMonth, formatMonthName, isCurrentMonth } from '../dates';
import { goalProgress } from '../goals';
import { budgetsLink, monthTransactionsLink } from '../links';
import { computeMonthTotals, countsInReports, rankCategories, UNCATEGORIZED } from '../summary';
import { compareCategorySpending, comparisonPeriods } from './compare';
import type { InsightContext } from './types';

export type SummaryTopic = 'spending' | 'budgets' | 'categories' | 'savings';

export interface SummaryLine {
  topic: SummaryTopic;
  tone: 'positive' | 'neutral' | 'attention';
  basis: 'observed' | 'estimate';
  text: string;
  link?: { label: string; to: string };
}

export interface MonthSummary {
  lines: SummaryLine[];
  nextStep: { text: string; link: { label: string; to: string } } | null;
}

/** Below this, a difference isn't worth calling out ($5). */
const MEANINGFUL_DIFF = 500;

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function buildMonthSummary(ctx: InsightContext): MonthSummary {
  const { fmt } = ctx;
  const currentMonthKey = ctx.today.slice(0, 7);
  const monthName = formatMonthName(ctx.month, ctx.settings.locale);
  const lines: SummaryLine[] = [];

  if (ctx.month > currentMonthKey) {
    return {
      lines: [{ topic: 'spending', tone: 'neutral', basis: 'observed', text: `${formatMonth(ctx.month, ctx.settings.locale)} hasn’t started yet, so there’s nothing to compare. You can plan its budgets ahead of time.` }],
      nextStep: { text: `Set budgets for ${monthName} so you start the month with a plan.`, link: { label: 'Plan budgets', to: budgetsLink(ctx.month) } },
    };
  }

  const inProgress = isCurrentMonth(ctx.month, ctx.today);
  const monthTx = ctx.byMonth.get(ctx.month) ?? [];
  const totals = computeMonthTotals(monthTx, ctx.month);
  const periods = comparisonPeriods(ctx.month, ctx.today);
  const previousTx = ctx.byMonth.get(periods.previousMonth) ?? [];
  const canCompare = previousTx.filter(countsInReports).length >= 3;
  const comparison = canCompare ? compareCategorySpending(monthTx, previousTx, periods) : null;
  const previousName = formatMonthName(periods.previousMonth, ctx.settings.locale);
  const spentLabel = inProgress ? 'You’ve spent' : 'You spent';
  const when = inProgress ? 'so far this month' : `in ${monthName}`;
  const versus = inProgress ? 'the same days last month' : previousName;

  // 1. Spending
  if (totals.transactionCount === 0) {
    lines.push({ topic: 'spending', tone: 'neutral', basis: 'observed', text: `No transactions recorded ${when} yet.` });
  } else if (comparison) {
    const diff = comparison.currentTotal - comparison.previousTotal;
    const change =
      Math.abs(diff) < MEANINGFUL_DIFF
        ? `about the same as ${versus} (${fmt(comparison.previousTotal)})`
        : `${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${versus} (${fmt(comparison.previousTotal)})`;
    lines.push({
      topic: 'spending',
      tone: 'neutral',
      basis: 'observed',
      text: `${spentLabel} ${fmt(comparison.currentTotal)} ${when} — ${change}.${totals.refundsMinor > 0 ? ` That’s after ${fmt(totals.refundsMinor)} in refunds.` : ''}`,
      link: { label: 'See transactions', to: monthTransactionsLink(ctx.month, { type: 'expense' }) },
    });
  } else {
    lines.push({
      topic: 'spending',
      tone: 'neutral',
      basis: 'observed',
      text: `${spentLabel} ${fmt(totals.spendingMinor)} ${when}. ${previousName} has too few records to compare with yet.`,
      link: { label: 'See transactions', to: monthTransactionsLink(ctx.month, { type: 'expense' }) },
    });
  }

  // 2. Budgets
  const report = computeBudgetReport(ctx.month, ctx.budgets, monthTx, {
    today: ctx.today,
    warningThreshold: ctx.settings.budgetWarningThreshold,
    pacingAlerts: ctx.settings.pacingAlerts,
  });
  const over = report.lines.filter((l) => l.status === 'over').sort((a, b) => a.remainingMinor - b.remainingMinor);
  const ahead = report.lines.filter((l) => l.aheadOfPace && l.status !== 'over').sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0));
  if (report.lines.length === 0) {
    lines.push({ topic: 'budgets', tone: 'neutral', basis: 'observed', text: `No budgets are set for ${monthName}, so there’s nothing to compare spending against.`, link: { label: 'Create a budget', to: budgetsLink(ctx.month) } });
  } else {
    const within = report.lines.length - over.length;
    const used = Math.round(report.utilizationPercent ?? 0);
    const overNames = over.map((l) => ctx.categoryName(l.categoryId));
    const listed = overNames.length <= 3 ? overNames.join(', ') : `${overNames.slice(0, 2).join(', ')} and ${overNames.length - 2} more`;
    const statusText = over.length > 0 ? `${plural(over.length, 'category', 'categories')} over (${listed})` : 'none over';
    const text = inProgress
      ? `${used}% of your ${fmt(report.totalLimitMinor)} in budgets is used, with ${Math.round(report.elapsedFraction * 100)}% of the month gone. ${within} of ${report.lines.length} within their limit; ${statusText}.`
      : `${monthName} finished with ${within} of ${report.lines.length} budgets within their limit and ${used}% of the total used; ${statusText}.`;
    const unbudgeted = report.unbudgetedSpentMinor >= 2000 ? ` ${fmt(report.unbudgetedSpentMinor)} of spending had no budget.` : '';
    lines.push({ topic: 'budgets', tone: over.length > 0 ? 'attention' : 'positive', basis: 'observed', text: text + unbudgeted, link: { label: 'Open budgets', to: budgetsLink(ctx.month) } });
  }

  // 3. Categories
  if (comparison) {
    const named = comparison.rows.filter((r) => r.key !== UNCATEGORIZED);
    const up = named.filter((r) => r.diffMinor >= MEANINGFUL_DIFF).sort((a, b) => b.diffMinor - a.diffMinor)[0];
    const down = named.filter((r) => r.diffMinor <= -MEANINGFUL_DIFF).sort((a, b) => a.diffMinor - b.diffMinor)[0];
    const parts: string[] = [];
    if (up) parts.push(`biggest increase: ${ctx.categoryName(up.key)} (+${fmt(up.diffMinor)})`);
    if (down) parts.push(`biggest decrease: ${ctx.categoryName(down.key)} (−${fmt(-down.diffMinor)})`);
    lines.push({
      topic: 'categories',
      tone: 'neutral',
      basis: 'observed',
      text: parts.length > 0 ? `Compared with ${versus}, the ${parts.join('; the ')}.` : `No category changed by more than ${fmt(MEANINGFUL_DIFF)} compared with ${versus}.`,
      link: up ? { label: `View ${ctx.categoryName(up.key)}`, to: monthTransactionsLink(ctx.month, { category: up.key, type: 'expense' }) } : undefined,
    });
  } else if (totals.spendingMinor > 0) {
    const top = rankCategories(totals.spendingByCategory)[0];
    if (top) {
      lines.push({
        topic: 'categories',
        tone: 'neutral',
        basis: 'observed',
        text: `Your largest category ${when} is ${ctx.categoryName(top.key)} (${fmt(top.amountMinor)}). Increases and decreases appear once ${previousName} has records.`,
      });
    }
  }

  // 4. Savings
  const goals = ctx.goals.filter((g) => !g.archived);
  let behindGoal: { name: string; perMonth: number; targetDate: string } | null = null;
  if (goals.length === 0) {
    lines.push({ topic: 'savings', tone: 'neutral', basis: 'observed', text: 'No savings goals yet.', link: { label: 'Create a goal', to: '/goals' } });
  } else {
    const open = goals
      .map((g) => goalProgress(g, ctx.goalEntries, ctx.today, fmt))
      .filter((p) => p.status !== 'complete')
      .sort((a, b) => (a.goal.targetDate ?? '9999').localeCompare(b.goal.targetDate ?? '9999'));
    const progress = open.slice(0, 2);
    // Goal progress is always as of today, even when looking back at an earlier month.
    const asOf = inProgress ? '' : 'Today, ';
    const completed = goals.length - goals.filter((g) => goalProgress(g, ctx.goalEntries, ctx.today).status !== 'complete').length;
    if (progress.length === 0) {
      lines.push({ topic: 'savings', tone: 'positive', basis: 'observed', text: `You’ve reached ${plural(completed, 'savings goal')}.`, link: { label: 'Open goals', to: '/goals' } });
    }
    for (const p of progress) {
      let text = `${asOf}${p.goal.name}: ${fmt(p.savedMinor)} of ${fmt(p.goal.targetMinor)} saved (${Math.round(p.percent)}%).`;
      let tone: SummaryLine['tone'] = 'neutral';
      let basis: SummaryLine['basis'] = 'observed';
      if (p.goal.targetDate && p.requiredPerMonthMinor !== null) {
        text += ` Finishing by ${ctx.formatDate(p.goal.targetDate)} needs about ${fmt(p.requiredPerMonthMinor)} a month.`;
        if (p.projection && p.projection.monthlyPaceMinor > 0) {
          basis = 'estimate';
          text += ` Your recent pace is about ${fmt(p.projection.monthlyPaceMinor)} a month (average of the last 90 days).`;
          if (p.status === 'behind') {
            tone = 'attention';
            behindGoal ??= { name: p.goal.name, perMonth: p.requiredPerMonthMinor, targetDate: p.goal.targetDate };
          } else tone = 'positive';
        }
      } else if (p.status === 'past-due') {
        text += ' Its target date has passed — you can set a new one.';
        tone = 'attention';
      }
      lines.push({ topic: 'savings', tone, basis, text, link: { label: 'Open goals', to: '/goals' } });
    }
    if (open.length > progress.length) {
      lines.push({ topic: 'savings', tone: 'neutral', basis: 'observed', text: `${plural(open.length - progress.length, 'more goal')} in progress.`, link: { label: 'See all goals', to: '/goals' } });
    }
  }

  // → Next step: the first that applies, in order of how much it improves the picture.
  const uncategorized = monthTx.filter((t) => countsInReports(t) && t.categoryId === null).length;
  const topCategory = rankCategories(totals.spendingByCategory).find((r) => r.key !== UNCATEGORIZED);
  let nextStep: MonthSummary['nextStep'];
  if (uncategorized > 0) {
    nextStep = {
      text: `Categorize the ${plural(uncategorized, 'transaction')} without a category, so your budgets and comparisons count every dollar.`,
      link: { label: 'Categorize them', to: monthTransactionsLink(ctx.month, { category: 'uncategorized' }) },
    };
  } else if (over[0] && inProgress) {
    const name = ctx.categoryName(over[0].categoryId);
    nextStep = {
      text: `${name} is ${fmt(-over[0].remainingMinor)} over its budget. If that spending was worth it, move budget from a category with room left; otherwise look at what added up.`,
      link: { label: 'Review budgets', to: budgetsLink(ctx.month) },
    };
  } else if (ahead[0] && inProgress) {
    const name = ctx.categoryName(ahead[0].categoryId);
    const days = daysRemainingInMonth(ctx.month, ctx.today);
    nextStep = {
      text: `${name} has ${fmt(ahead[0].remainingMinor)} left for ${plural(days, 'day')}. Checking its recent transactions now leaves time to adjust before the month ends.`,
      link: { label: `View ${name}`, to: monthTransactionsLink(ctx.month, { category: ahead[0].categoryId, type: 'expense' }) },
    };
  } else if (over[0] && !inProgress) {
    const name = ctx.categoryName(over[0].categoryId);
    nextStep = {
      text: `${name} finished ${fmt(-over[0].remainingMinor)} over its budget in ${monthName}. When planning ${formatMonthName(currentMonthKey, ctx.settings.locale)}, decide whether the limit or the spending should change.`,
      link: { label: 'Plan this month', to: budgetsLink(currentMonthKey) },
    };
  } else if (report.lines.length === 0 && topCategory) {
    nextStep = {
      text: `Set a budget for ${ctx.categoryName(topCategory.key)}, your largest category ${when}. Starting from what you actually spend makes it realistic.`,
      link: { label: 'Create a budget', to: budgetsLink(inProgress ? ctx.month : currentMonthKey) },
    };
  } else if (behindGoal) {
    nextStep = {
      text: `To finish ${behindGoal.name} by ${ctx.formatDate(behindGoal.targetDate)}, you’d need about ${fmt(behindGoal.perMonth)} a month. A small automatic contribution each payday, or a later target date, would both work.`,
      link: { label: 'Open goals', to: '/goals' },
    };
  } else if (goals.length === 0) {
    nextStep = { text: 'Create a savings goal. An emergency fund is a common first one, even if you start small.', link: { label: 'Create a goal', to: '/goals' } };
  } else if (totals.transactionCount === 0) {
    nextStep = { text: 'Record or import this month’s transactions to see how it’s going.', link: { label: 'Import a CSV', to: '/import' } };
  } else {
    nextStep = { text: 'Nothing needs attention right now. A quick weekly check-in keeps it that way.', link: { label: 'Open weekly check-in', to: '/insights/weekly' } };
  }

  return { lines, nextStep };
}

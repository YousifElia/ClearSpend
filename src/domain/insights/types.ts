import type { CategoryKey } from '../summary';
import type { Budget, Category, Goal, GoalEntry, ISODate, MonthKey, RecurringBill, Settings, Transaction } from '../types';

export type InsightTone = 'positive' | 'neutral' | 'attention';

/**
 * `observed`: a fact computed from recorded data.
 * `estimate`: a projection that depends on stated assumptions.
 * `mixed`: an observed fact accompanied by an estimate (the estimate is called out in `why`).
 */
export type InsightBasis = 'observed' | 'estimate' | 'mixed';

export interface InsightEvidence {
  label: string;
  value: string;
}

export interface Insight {
  /** Stable id, e.g. `category-change:cat-dining:2026-10`. */
  id: string;
  rule: string;
  tone: InsightTone;
  basis: InsightBasis;
  /** What happened. */
  title: string;
  /** Why it might matter. */
  why: string;
  /** What the person can do next. */
  action: string;
  evidence: InsightEvidence[];
  assumptions?: string[];
  link?: { label: string; to: string };
  /** The transactions behind this insight, when `link` points somewhere else (e.g. a budget). */
  records?: { label: string; to: string };
  /** Higher sorts first. */
  priority: number;
}

export interface InsightContext {
  month: MonthKey;
  today: ISODate;
  transactions: readonly Transaction[];
  byMonth: ReadonlyMap<MonthKey, readonly Transaction[]>;
  categories: readonly Category[];
  budgets: readonly Budget[];
  recurring: readonly RecurringBill[];
  goals: readonly Goal[];
  goalEntries: readonly GoalEntry[];
  settings: Pick<Settings, 'budgetWarningThreshold' | 'pacingAlerts' | 'locale' | 'dateFormat'>;
  fmt: (minor: number) => string;
  formatDate: (date: ISODate) => string;
  categoryName: (key: CategoryKey) => string;
}

export type InsightRule = (ctx: InsightContext) => Insight[];

/**
 * A source of insights. ClearSpend ships a deterministic rules provider; an AI-backed provider
 * could implement the same interface later, as long as it is clearly labelled as such.
 */
export interface InsightProvider {
  id: string;
  label: string;
  kind: 'rules' | 'ai';
  description: string;
  generate(ctx: InsightContext): Insight[];
}

import type { CategoryKind, Settings } from './types';

export interface DefaultCategory {
  key: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
}

/**
 * Default categories. Colors are mid-tone so they read on both light and dark surfaces.
 * `key` is a stable id so default categories keep the same id across installs (handy for
 * backups and tests).
 */
export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { key: 'housing', name: 'Housing', kind: 'expense', color: '#5B6C8F', icon: 'home' },
  { key: 'groceries', name: 'Groceries', kind: 'expense', color: '#3F8F6B', icon: 'shopping-basket' },
  { key: 'dining', name: 'Dining Out', kind: 'expense', color: '#C2703D', icon: 'utensils' },
  { key: 'transportation', name: 'Transportation', kind: 'expense', color: '#4E86A8', icon: 'bus' },
  { key: 'bills', name: 'Bills and Utilities', kind: 'expense', color: '#8A7A3C', icon: 'plug' },
  { key: 'shopping', name: 'Shopping', kind: 'expense', color: '#A65D7B', icon: 'shopping-bag' },
  { key: 'entertainment', name: 'Entertainment', kind: 'expense', color: '#7A62A8', icon: 'ticket' },
  { key: 'health', name: 'Health and Personal Care', kind: 'expense', color: '#3E9A9A', icon: 'heart-pulse' },
  { key: 'education', name: 'Education', kind: 'expense', color: '#5A7FBF', icon: 'graduation-cap' },
  { key: 'subscriptions', name: 'Subscriptions', kind: 'expense', color: '#B5566A', icon: 'repeat' },
  { key: 'travel', name: 'Travel', kind: 'expense', color: '#2F8FA3', icon: 'plane' },
  { key: 'debt', name: 'Debt Payments', kind: 'expense', color: '#9C5B45', icon: 'landmark' },
  { key: 'other', name: 'Other', kind: 'expense', color: '#7D8380', icon: 'circle-dashed' },
  { key: 'employment', name: 'Employment', kind: 'income', color: '#2F7A55', icon: 'briefcase' },
  { key: 'freelance', name: 'Freelance', kind: 'income', color: '#3C8C7A', icon: 'laptop' },
  { key: 'financial-aid', name: 'Scholarships and Financial Aid', kind: 'income', color: '#4F7FA0', icon: 'graduation-cap' },
  { key: 'gifts', name: 'Gifts', kind: 'income', color: '#A0669A', icon: 'gift' },
  { key: 'investment', name: 'Investment Income', kind: 'income', color: '#6C7E3A', icon: 'trending-up' },
  { key: 'other-income', name: 'Other Income', kind: 'income', color: '#7D8380', icon: 'circle-plus' },
];

export const CATEGORY_COLOR_CHOICES = [
  '#5B6C8F', '#3F8F6B', '#C2703D', '#4E86A8', '#8A7A3C', '#A65D7B', '#7A62A8', '#3E9A9A',
  '#5A7FBF', '#B5566A', '#2F8FA3', '#9C5B45', '#6C7E3A', '#7D8380',
];

export const GOAL_COLOR_CHOICES = ['#2F7A55', '#4E86A8', '#7A62A8', '#C2703D', '#3E9A9A', '#A65D7B'];

export function defaultCategoryId(key: string): string {
  return `cat-${key}`;
}

export const DEFAULT_SETTINGS: Omit<Settings, 'createdAt' | 'updatedAt'> = {
  id: 'settings',
  currency: 'CAD',
  locale: 'en-CA',
  dateFormat: 'medium',
  theme: 'system',
  weekStartsOn: 1,
  budgetWarningThreshold: 80,
  pacingAlerts: true,
  onboarded: false,
};

export const SUPPORTED_LOCALES: Array<{ code: string; name: string }> = [
  { code: 'en-CA', name: 'English (Canada)' },
  { code: 'fr-CA', name: 'Français (Canada)' },
  { code: 'en-US', name: 'English (United States)' },
  { code: 'en-GB', name: 'English (United Kingdom)' },
  { code: 'en-AU', name: 'English (Australia)' },
  { code: 'de-DE', name: 'Deutsch (Deutschland)' },
  { code: 'fr-FR', name: 'Français (France)' },
  { code: 'es-ES', name: 'Español (España)' },
  { code: 'es-MX', name: 'Español (México)' },
  { code: 'en-IN', name: 'English (India)' },
];

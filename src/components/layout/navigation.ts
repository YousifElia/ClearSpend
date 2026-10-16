import { ArrowLeftRight, BookOpen, CalendarClock, House, Lightbulb, PiggyBank, Settings, Wallet, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shown directly in the mobile bottom bar (the rest live under "More"). */
  primaryOnMobile?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: House, primaryOnMobile: true },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight, primaryOnMobile: true },
  { to: '/budgets', label: 'Budgets', icon: Wallet, primaryOnMobile: true },
  { to: '/recurring', label: 'Recurring Bills', icon: CalendarClock },
  { to: '/goals', label: 'Savings Goals', icon: PiggyBank },
  { to: '/insights', label: 'Insights', icon: Lightbulb, primaryOnMobile: true },
  { to: '/learn', label: 'Learn', icon: BookOpen },
  { to: '/settings', label: 'Settings', icon: Settings },
];

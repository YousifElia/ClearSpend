/**
 * Sample data for exploring ClearSpend. Every record created here has `isDemo: true` and is
 * shown with a "Sample" label, so it can never be confused with the person's own records and
 * can be removed in one step (Settings → Sample data).
 *
 * The data is generated relative to today with a seeded random generator, so it always
 * covers the last five months plus the current month.
 */
import { addDays, addMonthsClamped, daysInMonth, monthRange, parseISODate, shiftMonth, todayISO, toISODate, monthKeyOf } from '../domain/dates';
import { defaultCategoryId as cat } from '../domain/defaults';
import { newId, nowISO } from '../domain/ids';
import { nextDueAfter } from '../domain/recurring';
import type { Account, Budget, Goal, GoalEntry, ID, ISODate, MonthKey, RecurringBill, Transaction } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';
import { ensureDefaults } from './setup';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DemoDataset {
  accounts: Account[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringBill[];
  goals: Goal[];
  goalEntries: GoalEntry[];
}

export function generateDemoData(today: ISODate = todayISO(), seed = 20261012): DemoDataset {
  const rand = mulberry32(seed);
  const between = (min: number, max: number) => Math.round(min + rand() * (max - min));
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const now = nowISO();
  const currentMonth = monthKeyOf(today);
  const firstMonth = shiftMonth(currentMonth, -5);
  const startDate = monthRange(firstMonth).start;

  const account = (name: string, type: Account['type'], openingBalanceMinor: number): Account => ({
    id: newId(), name, type, openingBalanceMinor, archived: false, isDemo: true, createdAt: now, updatedAt: now,
  });
  const chequing = account('Everyday Chequing', 'checking', 245000);
  const visa = account('Visa Card', 'credit', -32000);
  const savings = account('High-Interest Savings', 'savings', 300000);
  const accounts = [chequing, visa, savings];

  const transactions: Transaction[] = [];
  const tx = (partial: Partial<Transaction> & Pick<Transaction, 'type' | 'amountMinor' | 'date' | 'description'>): Transaction => {
    const t: Transaction = {
      id: newId(),
      categoryId: null,
      accountId: chequing.id,
      toAccountId: null,
      notes: '',
      excluded: false,
      isDemo: true,
      source: 'demo',
      importBatchId: null,
      importFingerprint: null,
      recurringId: null,
      recurringDueDate: null,
      goalEntryId: null,
      createdAt: now,
      updatedAt: now,
      ...partial,
    };
    transactions.push(t);
    return t;
  };

  // ── Recurring bills and their past payments ──────────────────────────────────────────
  const recurring: RecurringBill[] = [];
  const bill = (name: string, amountMinor: number, categoryId: ID, interval: RecurringBill['interval'], firstDue: ISODate, isSubscription: boolean, accountId: ID) => {
    const b: RecurringBill = {
      id: newId(), name, amountMinor, categoryId, accountId, interval, anchorDate: firstDue, nextDueDate: firstDue,
      status: 'active', isSubscription, notes: '', isDemo: true, createdAt: now, updatedAt: now,
    };
    // Pay every occurrence that is already due (bills due today stay open so "mark paid" can be tried).
    while (b.nextDueDate < today) {
      tx({ type: 'expense', amountMinor, date: b.nextDueDate, description: name, categoryId, accountId, source: 'demo', recurringId: b.id, recurringDueDate: b.nextDueDate });
      b.nextDueDate = nextDueAfter(b, b.nextDueDate);
    }
    recurring.push(b);
    return b;
  };
  const dayIn = (month: MonthKey, day: number) => {
    const { start } = monthRange(month);
    const p = parseISODate(start)!;
    return toISODate(p.year, p.month, Math.min(day, daysInMonth(p.year, p.month)));
  };
  bill('Rent', 145000, cat('housing'), 'monthly', dayIn(firstMonth, 1), false, chequing.id);
  bill('Phone plan', 6500, cat('bills'), 'monthly', dayIn(firstMonth, 15), false, visa.id);
  bill('Home internet', 7000, cat('bills'), 'monthly', dayIn(firstMonth, 20), false, chequing.id);
  bill('Streaming service', 1699, cat('subscriptions'), 'monthly', dayIn(firstMonth, 8), true, visa.id);
  bill('Music streaming', 1099, cat('subscriptions'), 'monthly', dayIn(firstMonth, 12), true, visa.id);
  bill('Cloud storage', 399, cat('subscriptions'), 'monthly', dayIn(firstMonth, 25), true, visa.id);
  bill('Gym membership', 4500, cat('health'), 'monthly', dayIn(firstMonth, 5), true, visa.id);
  bill('PRESTO monthly pass', 15600, cat('transportation'), 'monthly', dayIn(firstMonth, 2), false, chequing.id);
  const insuranceDue = addMonthsClamped(today, 2);
  recurring.push({
    id: newId(), name: 'Tenant insurance', amountMinor: 24000, categoryId: cat('bills'), accountId: chequing.id, interval: 'yearly',
    anchorDate: insuranceDue, nextDueDate: insuranceDue, status: 'active', isSubscription: false, notes: 'Annual renewal', isDemo: true, createdAt: now, updatedAt: now,
  });

  // ── Goals ────────────────────────────────────────────────────────────────────────────
  const goal = (name: string, targetMinor: number, targetDate: ISODate | null, color: string): Goal => ({
    id: newId(), name, targetMinor, targetDate, color, archived: false, notes: '', isDemo: true, createdAt: now, updatedAt: now,
  });
  const emergency = goal('Emergency fund', 600000, addMonthsClamped(today, 14), '#2F7A55');
  const laptop = goal('New laptop', 180000, addMonthsClamped(today, 4), '#4E86A8');
  const trip = goal('Summer trip', 200000, addMonthsClamped(today, 9), '#C2703D');
  const goals = [emergency, laptop, trip];
  const goalEntries: GoalEntry[] = [];
  const entry = (g: Goal, date: ISODate, amountMinor: number, note = '', withTransfer = false) => {
    const e: GoalEntry = { id: newId(), goalId: g.id, date, type: 'contribution', amountMinor, note, transactionId: null, isDemo: true, createdAt: now };
    if (withTransfer) {
      const t = tx({ type: 'transfer', amountMinor, date, description: `Saving for ${g.name}`, accountId: chequing.id, toAccountId: savings.id, source: 'demo', goalEntryId: e.id });
      e.transactionId = t.id;
    }
    goalEntries.push(e);
  };
  entry(emergency, startDate, 150000, 'Starting amount');
  entry(laptop, startDate, 40000, 'Starting amount');
  entry(trip, addDays(today, -40), 15000);

  // ── Day-by-day activity ──────────────────────────────────────────────────────────────
  const grocers = ['FreshCo', 'No Frills', 'Loblaws', 'Farmers market', 'Metro'];
  const restaurants = ['Pho Linh', 'Burrito Boyz', 'Café Olympia', 'Sushi Kaji', 'Pizzeria Libretto', 'Thai Basil'];
  const shops = ['Uniqlo', 'Indigo', 'Canadian Tire', 'Amazon.ca', 'IKEA'];
  const fun = ['Cineplex', 'Steam', 'Bowlerama', 'Concert tickets'];
  let lastPayday: ISODate | null = null;
  let monthIndex = 0;
  let monthVisaSpend = 0;

  for (let date = startDate; date <= today; date = addDays(date, 1)) {
    const p = parseISODate(date)!;
    const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
    const month = monthKeyOf(date);
    monthIndex = (p.year * 12 + p.month) - (parseISODate(startDate)!.year * 12 + parseISODate(startDate)!.month);
    const isCurrent = month === currentMonth;

    // Biweekly paycheque on Fridays.
    if (weekday === 5 && (!lastPayday || addDays(lastPayday, 14) <= date)) {
      tx({ type: 'income', amountMinor: 185000, date, description: 'Payroll — Northwind Logistics', categoryId: cat('employment') });
      if (!lastPayday || monthKeyOf(lastPayday) !== month) {
        entry(emergency, date, 25000, '', true);
        entry(laptop, date, 10000);
      }
      lastPayday = date;
    }
    // Groceries ~twice a week.
    if ((weekday === 2 || weekday === 6) && rand() < 0.9) {
      tx({ type: 'expense', amountMinor: between(3500, 9500), date, description: pick(grocers), categoryId: cat('groceries'), accountId: rand() < 0.6 ? visa.id : chequing.id });
    }
    // Dining out: more often on weekends, and running hot in the current month.
    const diningChance = (weekday >= 5 || weekday === 0 ? 0.42 : 0.12) + (isCurrent ? 0.07 : 0);
    if (rand() < diningChance) {
      tx({ type: 'expense', amountMinor: between(1200, 5400), date, description: pick(restaurants), categoryId: cat('dining'), accountId: visa.id });
    }
    // Rideshares grow month over month on top of the transit pass (a real trend to notice).
    if (rand() < 0.05 + monthIndex * 0.03) {
      tx({ type: 'expense', amountMinor: between(1400, 3200), date, description: 'Uber trip', categoryId: cat('transportation'), accountId: visa.id });
    }
    if (p.day === 18) tx({ type: 'expense', amountMinor: between(5800, 9400), date, description: 'Toronto Hydro', categoryId: cat('bills') });
    if (rand() < 0.07) tx({ type: 'expense', amountMinor: between(1900, 16000), date, description: pick(shops), categoryId: cat('shopping'), accountId: visa.id });
    if (rand() < 0.06) tx({ type: 'expense', amountMinor: between(1500, 6000), date, description: pick(fun), categoryId: cat('entertainment'), accountId: visa.id });
    if (rand() < 0.03) tx({ type: 'expense', amountMinor: between(1200, 4200), date, description: 'Shoppers Drug Mart', categoryId: cat('health'), accountId: visa.id });

    // Pay the Visa from chequing on the 22nd — a transfer, never extra spending.
    if (p.day === 22 && monthVisaSpend > 0) {
      tx({ type: 'transfer', amountMinor: monthVisaSpend, date, description: 'Visa payment', accountId: chequing.id, toAccountId: visa.id });
      monthVisaSpend = 0;
    }
    monthVisaSpend = transactions.filter((t) => t.accountId === visa.id && t.type === 'expense' && t.date <= date && t.date > addDays(date, -30)).reduce((s, t) => s + t.amountMinor, 0);
  }

  // Occasional freelance work, a textbook and one larger purchase for the insights to notice.
  tx({ type: 'income', amountMinor: 45000, date: dayIn(shiftMonth(currentMonth, -2), 9), description: 'Logo design — freelance client', categoryId: cat('freelance') });
  tx({ type: 'income', amountMinor: 30000, date: dayIn(shiftMonth(currentMonth, -4), 21), description: 'Website fixes — freelance', categoryId: cat('freelance') });
  tx({ type: 'expense', amountMinor: 12450, date: dayIn(shiftMonth(currentMonth, -3), 6), description: 'Course textbook', categoryId: cat('education'), accountId: visa.id });
  // A returned purchase: refunds lower Shopping spending rather than counting as income.
  tx({ type: 'expense', amountMinor: 6990, date: dayIn(shiftMonth(currentMonth, -1), 9), description: 'Uniqlo', categoryId: cat('shopping'), accountId: visa.id });
  tx({ type: 'refund', amountMinor: 6990, date: dayIn(shiftMonth(currentMonth, -1), 16), description: 'Uniqlo — returned item', categoryId: cat('shopping'), accountId: visa.id });
  const today_ = parseISODate(today)!;
  if (today_.day >= 4) {
    tx({ type: 'expense', amountMinor: 28900, date: dayIn(currentMonth, 3), description: 'Winter jacket — Arc’teryx outlet', categoryId: cat('shopping'), accountId: visa.id });
  }
  // Two recent transactions without a category, to show how uncategorized spending is flagged.
  tx({ type: 'expense', amountMinor: 4000, date: addDays(today, -1) >= monthRange(currentMonth).start ? addDays(today, -1) : today, description: 'E-TRANSFER 48213', categoryId: null });
  tx({ type: 'expense', amountMinor: 1875, date: today, description: 'SQ *CORNER STORE', categoryId: null, accountId: visa.id });

  // ── Budgets for the last three months and this one ───────────────────────────────────
  const limits: Array<[string, number]> = [
    ['housing', 145000], ['groceries', 60000], ['dining', 26000], ['transportation', 30000], ['bills', 23000],
    ['shopping', 20000], ['entertainment', 12000], ['subscriptions', 5000], ['health', 8000],
  ];
  const budgets: Budget[] = [];
  for (let i = -3; i <= 0; i++) {
    const month = shiftMonth(currentMonth, i);
    for (const [key, limitMinor] of limits) {
      budgets.push({ id: newId(), month, categoryId: cat(key), limitMinor, isDemo: true, createdAt: now, updatedAt: now });
    }
  }

  return { accounts, transactions, budgets, recurring, goals, goalEntries };
}

/** Add sample data. Refuses to add a second copy. */
export async function loadDemoData(): Promise<DemoDataset> {
  await ensureDefaults();
  const data = generateDemoData();
  await db.transaction('rw', [db.accounts, db.transactions, db.budgets, db.recurring, db.goals, db.goalEntries], async () => {
    if ((await db.accounts.filter((a) => a.isDemo).count()) > 0 || (await db.transactions.filter((t) => t.isDemo).count()) > 0) {
      throw new DataError('Sample data is already loaded.');
    }
    const takenBudgets = new Set((await db.budgets.toArray()).map((b) => `${b.month}|${b.categoryId}`));
    await db.accounts.bulkAdd(data.accounts);
    await db.transactions.bulkAdd(data.transactions);
    await db.budgets.bulkAdd(data.budgets.filter((b) => !takenBudgets.has(`${b.month}|${b.categoryId}`)));
    await db.recurring.bulkAdd(data.recurring);
    await db.goals.bulkAdd(data.goals);
    await db.goalEntries.bulkAdd(data.goalEntries);
  });
  return data;
}

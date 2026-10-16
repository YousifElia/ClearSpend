// @vitest-environment jsdom
/**
 * UI integration tests: the real app (router, data provider, forms) running against an
 * in-memory IndexedDB. They check that the main controls actually change stored data and
 * that the figures on screen are recalculated from it.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { createAccount } from './data/accounts';
import { db } from './data/db';
import { updateSettings } from './data/settings';
import { ensureDefaults } from './data/setup';

/** The router is created once per module, so navigate the way the browser's Back button does. */
function goTo(path: string) {
  act(() => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

beforeEach(async () => {
  goTo('/');
  db.close();
  await db.delete();
  await db.open();
  await ensureDefaults();
});

// The rendered app is unmounted after every test by src/test/setup.ts.
afterEach(() => {
  document.body.innerHTML = '';
});

async function renderApp() {
  const user = userEvent.setup();
  render(<App />);
  return user;
}

describe('first run', () => {
  it('shows the welcome screen and starts a clean account', async () => {
    const user = await renderApp();
    expect(await screen.findByRole('heading', { name: /track your money/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start fresh' }));
    expect(await screen.findByText('Your dashboard fills in as you record transactions')).toBeInTheDocument();
    expect(await db.accounts.count()).toBe(1);
    expect((await db.settings.get('settings'))?.onboarded).toBe(true);
  });
});

describe('recording transactions', () => {
  beforeEach(async () => {
    await updateSettings({ onboarded: true });
    await createAccount({ name: 'Chequing', type: 'checking', openingBalanceMinor: 0 });
  });

  it('adds an expense typed with a decimal comma and updates the dashboard', async () => {
    const user = await renderApp();
    await screen.findByText('Your dashboard fills in as you record transactions');
    await user.click(screen.getAllByRole('button', { name: 'Add transaction' })[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Amount'), '24,50');
    await user.type(within(dialog).getByLabelText(/Description or merchant/), 'Pho Linh');
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Dining Out');
    await user.click(within(dialog).getByRole('button', { name: 'Add transaction' }));

    const summary = await screen.findByRole('region', { name: 'Month summary' });
    await waitFor(() => expect(within(summary).getByText('$24.50')).toBeInTheDocument());
    const stored = await db.transactions.toArray();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ amountMinor: 2450, description: 'Pho Linh', categoryId: 'cat-dining', type: 'expense' });
  });

  it('shows validation errors instead of saving an incomplete transaction', async () => {
    const user = await renderApp();
    await screen.findByText('Your dashboard fills in as you record transactions');
    await user.click(screen.getAllByRole('button', { name: 'Add transaction' })[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Add transaction' }));
    expect(await within(dialog).findByText('Enter an amount.')).toBeInTheDocument();
    expect(within(dialog).getByText('Add a description or merchant.')).toBeInTheDocument();
    expect(await db.transactions.count()).toBe(0);
  });

  it('records a refund that lowers spending instead of adding income', async () => {
    const user = await renderApp();
    await screen.findByText('Your dashboard fills in as you record transactions');
    const add = async (type: 'Expense' | 'Refund', amount: string, description: string) => {
      await user.click(screen.getAllByRole('button', { name: 'Add transaction' })[0]!);
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('radio', { name: type }));
      await user.type(within(dialog).getByLabelText('Amount'), amount);
      await user.type(within(dialog).getByLabelText(/Description/), description);
      await user.selectOptions(within(dialog).getByLabelText('Category'), 'Shopping');
      await user.click(within(dialog).getByRole('button', { name: 'Add transaction' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };
    await add('Expense', '89.00', 'Jacket');
    await add('Refund', '40.00', 'Jacket return');
    const summary = await screen.findByRole('region', { name: 'Month summary' });
    await waitFor(() => expect(within(summary).getByText('$49.00')).toBeInTheDocument());
    expect(within(summary).getAllByText('$0.00').length).toBeGreaterThan(0); // income untouched
  });
});

describe('navigation', () => {
  it('opens every section from the main navigation', async () => {
    await updateSettings({ onboarded: true });
    const user = await renderApp();
    await screen.findByText('Your dashboard fills in as you record transactions');
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]!;
    const expectations: Array<[string, RegExp]> = [
      ['Transactions', /^Transactions$/],
      ['Budgets', /^Budgets$/],
      ['Recurring Bills', /^Recurring Bills$/],
      ['Savings Goals', /^Savings Goals$/],
      ['Insights', /^Insights$/],
      ['Learn', /^Learn$/],
      ['Settings', /^Settings$/],
    ];
    for (const [link, heading] of expectations) {
      await act(async () => {
        await user.click(within(nav).getByRole('link', { name: link }));
      });
      expect(await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 3000 })).toBeInTheDocument();
    }
  });
});

describe('budgets, bills and deletion through the UI', () => {
  beforeEach(async () => {
    await updateSettings({ onboarded: true });
  });

  it('creates a budget and shows the spec example: $200 budget, $145 spent, 72.5% used', async () => {
    const { createTransaction } = await import('./data/transactions');
    const { todayISO } = await import('./domain/dates');
    await createTransaction({ type: 'expense', amountMinor: 14500, date: todayISO(), description: 'Dinner', categoryId: 'cat-dining', accountId: null, toAccountId: null, notes: '', excluded: false });
    const user = await renderApp();
    goTo('/budgets');
    await user.click(await screen.findByRole('button', { name: 'Create a budget' }, { timeout: 3000 }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Dining Out');
    await user.type(within(dialog).getByLabelText('Monthly limit'), '200');
    await user.click(within(dialog).getByRole('button', { name: 'Save budget' }));
    const list = await screen.findByRole('list', { name: 'Category budgets' });
    await waitFor(() => expect(within(list).getByText('72.5%')).toBeInTheDocument());
    expect(within(list).getByText('$55.00')).toBeInTheDocument();
  });

  it('marks a bill paid exactly once and records one expense', async () => {
    const { createBill } = await import('./data/recurring');
    const { todayISO } = await import('./domain/dates');
    await createBill({ name: 'Phone plan', amountMinor: 6500, categoryId: 'cat-bills', accountId: null, interval: 'monthly', nextDueDate: todayISO(), isSubscription: false, notes: '' });
    const user = await renderApp();
    goTo('/recurring');
    await user.click(await screen.findByRole('button', { name: 'Mark paid' }, { timeout: 3000 }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const payments = await db.transactions.toArray();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ amountMinor: 6500, type: 'expense', source: 'recurring' });
    expect(await screen.findByText(/payments?$/)).toBeInTheDocument();
  });

  it('deletes a transaction after confirmation and restores it with Undo', async () => {
    const { createTransaction } = await import('./data/transactions');
    const { todayISO } = await import('./domain/dates');
    await createTransaction({ type: 'expense', amountMinor: 1200, date: todayISO(), description: 'Lunch', categoryId: 'cat-dining', accountId: null, toAccountId: null, notes: '', excluded: false });
    const user = await renderApp();
    goTo('/transactions');
    await user.click(await screen.findByRole('button', { name: /Lunch/ }, { timeout: 3000 }));
    const editor = await screen.findByRole('dialog');
    await user.click(within(editor).getByRole('button', { name: 'Delete' }));
    const confirm = (await screen.findAllByRole('dialog')).find((d) => within(d).queryByText('Delete this transaction?'))!;
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await db.transactions.count()).toBe(0));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await db.transactions.count()).toBe(1));
  });
});

describe('learning', () => {
  it('completes a lesson, keeps it after a restart, and the lesson stays readable', async () => {
    await updateSettings({ onboarded: true });
    const user = await renderApp();
    goTo('/learn');
    expect(await screen.findByText('Suggested for you', {}, { timeout: 3000 })).toBeInTheDocument();
    await user.click(screen.getAllByRole('link', { name: /Building a realistic monthly budget/ })[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Building a realistic monthly budget' }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('From your records')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark lesson complete' }));
    await waitFor(async () => expect(await db.lessonProgress.get('realistic-budget')).toBeDefined());

    // "Restart": unmount everything and render the app again from storage.
    document.body.innerHTML = '';
    const again = await renderApp();
    goTo('/learn');
    const card = await screen.findByRole('link', { name: /Building a realistic monthly budget/ }, { timeout: 3000 });
    expect(within(card).getByText('Completed')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Your progress' }).textContent).toContain('1 of 12');
    await again.click(card);
    expect(await screen.findByRole('button', { name: 'Mark as not completed' }, { timeout: 3000 })).toBeInTheDocument();
  });
});

describe('home overview', () => {
  it('shows the cash-flow slip with a true minus sign and labels expected bills as an estimate', async () => {
    await updateSettings({ onboarded: true });
    const { createTransaction } = await import('./data/transactions');
    const { setBudget } = await import('./data/budgets');
    const { createBill } = await import('./data/recurring');
    const { addDays, monthKeyOf, monthRange, todayISO } = await import('./domain/dates');
    const today = todayISO();
    const month = monthKeyOf(today);
    await createTransaction({ type: 'expense', amountMinor: 6000, date: today, description: 'Dinner', categoryId: 'cat-dining', accountId: null, toAccountId: null, notes: '', excluded: false });
    await setBudget(month, 'cat-dining', 20000);
    // A bill still to come this month in the budgeted category (impossible on the month's last day).
    const due = today < monthRange(month).end ? addDays(today, 1) : null;
    if (due) await createBill({ name: 'Meal kit', amountMinor: 3000, categoryId: 'cat-dining', accountId: null, interval: 'monthly', nextDueDate: due, isSubscription: false, notes: '' });

    await renderApp();
    const summary = await screen.findByRole('region', { name: 'Month summary' }, { timeout: 3000 });
    expect(within(summary).getByText('Net cash flow').nextElementSibling).toHaveTextContent('−$60.00');
    expect(within(summary).getByText('Spent in budgeted categories').parentElement).toHaveTextContent('$60.00 of $200.00');
    // The expected bill is shown as an estimate and never added to the spending figure.
    expect(within(summary).getByText('$60.00', { selector: 'p' })).toBeInTheDocument();
    if (due) expect(within(summary).getByText('Bills still expected').parentElement).toHaveTextContent('≈ $30.00 estimate');
  });
});

describe('transactions filters on small screens', () => {
  it('folds the filters behind a button that counts the ones applied', async () => {
    await updateSettings({ onboarded: true });
    const user = await renderApp();
    goTo('/transactions?type=expense&sort=amount-desc');
    const toggle = await screen.findByRole('button', { name: 'Filters · 2' }, { timeout: 3000 });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // The selects it controls keep the applied values.
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(within(panel).getByLabelText('Type')).toHaveValue('expense');
    expect(within(panel).getByLabelText('Sort')).toHaveValue('amount-desc');
  });
});

// @vitest-environment jsdom
/**
 * Regression test for the intermittent "ReferenceError: window is not defined" reported after
 * passing runs. A React tree left mounted keeps its live database queries; a change that lands
 * as a test file finishes makes React commit, and React's scheduled passive-effect flush reads
 * `window.event` after Vitest has removed the jsdom globals. src/test/setup.ts now unmounts every
 * rendered tree after each test; this checks that an unmounted app really does no further React
 * work when its data changes.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { App } from '../App';
import { db } from '../data/db';
import { updateSettings } from '../data/settings';
import { ensureDefaults } from '../data/setup';
import { createTransaction } from '../data/transactions';
import { todayISO } from '../domain/dates';
import { unmountAll } from './unmount';

beforeEach(async () => {
  db.close();
  await db.delete();
  await db.open();
  await ensureDefaults();
  await updateSettings({ onboarded: true });
});

const addExpense = (description: string) =>
  createTransaction({ type: 'expense', amountMinor: 1000, date: todayISO(), description, categoryId: null, accountId: null, toAccountId: null, notes: '', excluded: false });

it('an unmounted app does no more React work when its data changes', async () => {
  render(<App />);
  await screen.findByRole('heading', { level: 1 }, { timeout: 3000 });

  // React reads window.event whenever it schedules or commits work outside a DOM event: the
  // exact read that throws once the jsdom globals are gone. Count those reads.
  let reads = 0;
  const stacks: string[] = []; // where each read came from, shown if the assertion fails
  Object.defineProperty(window, 'event', {
    configurable: true,
    get: () => {
      reads += 1;
      stacks.push(new Error('window.event read').stack ?? '');
      return undefined;
    },
  });
  try {
    // Control: while mounted, a database change does make React work.
    await addExpense('While mounted');
    await waitFor(() => expect(reads).toBeGreaterThan(0));

    await unmountAll(); // what src/test/setup.ts does after every test
    reads = 0;
    stacks.length = 0;
    // Nothing is left pending, and a later change to the data does no React work at all.
    await new Promise((resolve) => setTimeout(resolve, 100));
    await addExpense('After unmount');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(reads, stacks.join(' | ')).toBe(0);
  } finally {
    delete (window as { event?: unknown }).event;
  }
});

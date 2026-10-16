// @vitest-environment jsdom
/**
 * Behaviour of the redesigned visual components: figures are always final and written out,
 * estimates are labelled as estimates, charts stay operable without a pointer, and dialogs
 * close correctly with and without reduced motion.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MonthPoint } from '../domain/summary';
import { fmtCAD } from '../test/factories';
import { MonthRunway } from './charts/MonthRunway';
import { TrendChart } from './charts/TrendChart';
import { Dialog } from './ui/Dialog';

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  // @ts-expect-error -- jsdom has no matchMedia; individual tests add one.
  delete window.matchMedia;
});

describe('MonthRunway', () => {
  it('writes out every figure and marks expected bills as an estimate', () => {
    render(<MonthRunway limitMinor={329000} spentMinor={242588} expectedBillsMinor={13899} paceMinor={235456} unbudgetedMinor={5875} money={fmtCAD} />);
    expect(screen.getByText('Spent in budgeted categories').parentElement).toHaveTextContent('$2,425.88 of $3,290.00');
    const bills = screen.getByText('Bills still expected').parentElement!;
    expect(bills).toHaveTextContent('≈ $138.99 estimate');
    const left = screen.getByText('Left').parentElement!;
    expect(left).toHaveTextContent('$864.12');
    expect(left).toHaveTextContent('≈ $725.13 after bills');
    expect(screen.getByText('Even pace for today: $2,354.56')).toBeInTheDocument();
    expect(screen.getByText(/\$58\.75 spent in categories without a budget/)).toBeInTheDocument();
  });

  it('switches to "Over budget" and leaves out the estimate and pace when they don’t apply', () => {
    render(<MonthRunway limitMinor={20000} spentMinor={28900} expectedBillsMinor={0} paceMinor={null} unbudgetedMinor={0} money={fmtCAD} />);
    expect(screen.getByText('Over budget').parentElement).toHaveTextContent('$89.00');
    expect(screen.queryByText('Bills still expected')).not.toBeInTheDocument();
    expect(screen.queryByText(/Even pace/)).not.toBeInTheDocument();
  });
});

describe('TrendChart', () => {
  const months = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
  const points: MonthPoint[] = months.map((month, i) => ({
    month,
    spendingMinor: i === 1 ? 0 : 100000 + i * 10000,
    incomeMinor: i === 1 ? 0 : 200000,
    netMinor: i === 1 ? 0 : 100000 - i * 10000,
    transactionCount: i === 1 ? 0 : 10,
  }));
  const props = { money: fmtCAD, moneyShort: (m: number) => `$${Math.round(m / 100)}`, monthLabel: (m: string) => `Month ${m}`, monthShort: (m: string) => m.slice(5) };

  it('labels every column with final figures and marks the selected month', () => {
    render(<TrendChart points={points} selected="2026-10" {...props} />);
    const selected = screen.getByRole('button', { name: 'Month 2026-10: spent $1,500.00, income $2,000.00' });
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Month 2026-06: spent $0.00, income $0.00, no transactions recorded' })).toHaveAttribute('aria-pressed', 'false');
    // The table alternative carries the same data for screen readers.
    const table = screen.getByRole('table', { name: 'Spending and income by month' });
    expect(within(table).getAllByRole('row')).toHaveLength(points.length + 1);
    expect(within(table).getByRole('rowheader', { name: 'Month 2026-10' }).parentElement).toHaveTextContent('$1,500.00');
  });

  it('selects a month from the keyboard', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<TrendChart points={points} selected="2026-10" onSelect={onSelect} {...props} />);
    screen.getByRole('button', { name: /^Month 2026-08/ }).focus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('2026-08');
  });
});

function DialogHarness() {
  const [item, setItem] = useState<string | null>('Groceries');
  return (
    <>
      <Dialog open={item !== null} onClose={() => setItem(null)} title="Edit item">
        {item ? <p>Editing {item}</p> : null}
      </Dialog>
      <button type="button" onClick={() => setItem('Rent')}>
        Open again
      </button>
    </>
  );
}

function allowMotion(allowed: boolean) {
  window.matchMedia = ((query: string) => ({ matches: allowed && query.includes('no-preference'), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
}

describe('Dialog closing', () => {
  it('closes at once when reduced motion is preferred', async () => {
    allowMotion(false);
    const user = userEvent.setup();
    render(<DialogHarness />);
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the last content on screen during the exit, then closes', async () => {
    allowMotion(true);
    vi.useFakeTimers();
    render(<DialogHarness />);
    act(() => screen.getByRole('button', { name: 'Close dialog' }).click());
    // The parent already cleared its data, but the panel still shows what it showed, so it can't collapse mid-fade.
    const dialog = document.querySelector('dialog')!;
    expect(dialog).toHaveAttribute('data-closing');
    expect(within(dialog).getByText('Editing Groceries')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(dialog).not.toHaveAttribute('open');
    expect(dialog).not.toHaveAttribute('data-closing');
    expect(within(dialog).queryByText('Editing Groceries')).not.toBeInTheDocument();
  });

  it('reopening during the exit cancels it and shows the new content', () => {
    allowMotion(true);
    vi.useFakeTimers();
    render(<DialogHarness />);
    act(() => screen.getByRole('button', { name: 'Close dialog' }).click());
    act(() => screen.getByRole('button', { name: 'Open again', hidden: true }).click());
    act(() => vi.advanceTimersByTime(400));
    const dialog = document.querySelector('dialog')!;
    expect(dialog).toHaveAttribute('open');
    expect(dialog).not.toHaveAttribute('data-closing');
    expect(within(dialog).getByText('Editing Rent')).toBeInTheDocument();
  });
});

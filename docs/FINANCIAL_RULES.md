# ClearSpend financial rules

These rules are implemented in `src/domain/` and covered by the tests next to each module. Every figure in the app is recalculated from stored records using them; nothing is cached or hardcoded.

## Conventions

- Money is stored as **integer minor units** (cents). Amounts on records are always positive; the transaction type sets the direction.
- Dates are calendar dates (`YYYY-MM-DD`) with no time zone, so a purchase on the 31st stays on the 31st. Record timestamps (`createdAt`, `importedAt`, …) are UTC and are converted to the local date for display.
- All supported currencies use two decimal places. Changing the display currency relabels amounts; it never converts them.
- Typed amounts accept both `1,234.56` and `1 234,56`/`24,50`. A single comma followed by one or two digits is a decimal comma. Ambiguous input such as `1,2,3` is rejected rather than guessed.

## §1 Income, spending and net cash flow (`summary.ts`)

For a period (calendar month, week, or any date range, inclusive):

| Type | Effect |
|---|---|
| `income` | adds to income |
| `expense` | adds to spending in its category |
| `refund` | money back from a purchase: **subtracts** from spending in its (expense) category; never income |
| `transfer` | moves money between your own accounts: **neither income nor spending** (credit-card payments, moves to savings) |

- **Excluded** transactions never count in income, spending, budgets or insights. They still move money, so they still affect tracked account balances.
- **Net cash flow** = income − spending.
- Transactions without a category are reported as "Uncategorized".

## §2 Budgets (`budgets.ts`)

- A budget is a limit for one expense category in one month. Each month is independent; editing one never changes another. Copying only fills categories that have no budget in the target month.
- **Spent** = that category's net spending (expenses − refunds) in that month, per §1.
- **Remaining** = limit − spent (negative means over budget). **Budget used** = spent ÷ limit, one decimal place.
- **Utilization** = spent in budgeted categories ÷ total of limits. **Unbudgeted spending** (categories without a budget, plus uncategorized) counts toward total spending but not toward utilization or remaining.
- Status: *over* when spent > limit; *fully used* when equal; *approaching* at or above the warning threshold (default 80%, configurable).
- **Pacing** (current month only): recorded recurring-bill payments are *committed* and excluded from pace, because rent paid on the 1st says nothing about spending speed. Expected-by-today = committed + (limit − committed) × fraction of the month elapsed. A line is *ahead of pace* when flexible spending exceeds its even share by more than 15% and at least 50% of the budget is used. The month-end projection is committed + flexible ÷ elapsed fraction, shown only after 20% of the month has passed, and always labelled an estimate.
- Expected recurring bills are shown as estimates beside budgets and never count as spent.

## §3 Tracked account balances (`accounts.ts`)

Tracked balance = opening balance + income + refunds − expenses + transfers in − transfers out, computed only from recorded transactions. It is **not** the bank's balance and is always labelled that way. Credit cards store money owed as a negative balance and display it as "Owed".

## §4 Recurring bills (`recurring.ts`)

- A bill is a schedule (weekly, every 2 weeks, monthly, every 3 months, yearly) with a next due date. Expected occurrences are not spending.
- Monthly, quarterly and yearly bills keep the day of the month of their first due date, clamped to shorter months: Jan 31 → Feb 28 (29 in leap years) → Mar 31. A Feb 29 yearly bill falls on Feb 28 in common years.
- **Mark paid** records one expense for the current due date (or links an existing expense instead of creating a duplicate), then advances the schedule. Suggested existing expenses must be within 10% of the amount, within 7 days of the due date, and in the bill's category or uncategorized. The database enforces at most one payment per bill and due date.
- Only the most recent payment can be undone, which makes that occurrence due again. A payment created by "Mark paid" is deleted; a linked pre-existing transaction is only unlinked. Deleting that transaction, or undoing the import it came from, has the same effect.
- Skipping advances the schedule without a payment. Paused and cancelled bills produce no upcoming occurrences. Deleting a bill keeps its past payments as ordinary expenses.
- Monthly equivalent: weekly × 52 ÷ 12, every 2 weeks × 26 ÷ 12, quarterly ÷ 3, yearly ÷ 12. "Subscriptions" totals only active bills marked as subscriptions.

## §5 Savings goals (`goals.ts`)

- Saved = contributions − withdrawals. A goal's total can never go below zero.
- Goal entries are allocations of money you already have: never income or spending. An optional linked **transfer** records the matching move between accounts; transfers are excluded from spending (§1), so nothing is counted twice. Editing that transfer's amount or date updates the goal entry too.
- Needed per month = remaining ÷ whole calendar months until the target date (at least 1), rounded up to the cent. A partial month isn't counted, so the figure errs on the side of saving slightly more.
- **Projection** (an estimate): the average net monthly contribution over the last 90 days, shown only when there are at least two contributions spanning 30+ days. The assumption is stated wherever the projection appears.

## §6 CSV import (`csvImport.ts`)

- Rows are validated individually; rows with errors are never imported. Empty descriptions become "No description" with a warning. Future dates are flagged.
- **Amount conventions:** negative = expense; positive = expense (credit cards); separate debit/credit columns; a type column; all expenses; all income. On a credit-card account, money coming in is treated as a **refund**, except rows that look like card payments, which are unticked because they are transfers.
- **Duplicates.** Each existing transaction can match at most one file row. A row matches when the stored import fingerprint matches (so an imported transaction edited later is still recognized), or when date, type, amount and normalized description match. Accounts must be compatible: the same account, or either side without an account. Two identical rows in one file are both kept (they are separate purchases). The same date and amount with a different description, or on another account, is flagged as a *possible* duplicate but kept. Importing the same file twice skips every row and shows a warning about the earlier import.
- Commit runs in one database transaction and re-checks duplicates. Every import can be undone; undo has the same side effects as deleting the transactions by hand.

## §7 Insights (`insights/`)

**Month at a glance** (`monthSummary.ts`) answers four questions in one line each — how spending compares with a fair previous period, how it compares with budgets, which categories rose and fell most (changes under $5 aren't called out), and progress on up to two goals (by nearest target date) — followed by exactly one suggested next step chosen in this order: categorize uncategorized transactions → a category over budget → a category ahead of pace → (for a past month) plan around last month's overspend → set a first budget → a goal behind its target → create a first goal → record this month → nothing needs attention. Goal progress is always as of today, and is labelled that way when viewing an earlier month. The detailed insight list shows the top four by priority, with the rest one click away.

Insights are produced by deterministic rules, never by an AI service. Each one states what happened, why it might matter, and what you could do. They describe what changed in the records; they never guess why someone spent money. Each is labelled *Observed*, *Estimate* or *Observed + estimate*, and estimates list their assumptions. Rules stay silent without enough data:

- Month-over-month comparisons need at least 3 transactions in the previous month. A month in progress is compared with the same days of the previous month. Future months are never compared.
- "Increased for three consecutive months" needs four complete months, each with recorded activity.
- Net cash flow is reported only for completed months or the last 4 days of the current one, because mid-month figures mostly reflect pay timing.
- Unusual purchases ignore bill payments and merchants seen in the previous six months.
- When a budget insight already covers a category, a separate "spent more than last month" insight for it is suppressed.

## §8 Weekly check-in (`checkin.ts`)

The week (configurable start day) is compared with the previous week. A week in progress is compared with the same days of the previous week. Each budget's weekly share = (monthly limit − monthly equivalent of active recurring bills in that category) ÷ days in that month × days compared. Bill payments are left out on both sides, and categories that are almost entirely fixed bills have no weekly share.

/**
 * One account, two browser profiles, against the local Supabase stack. The account is created through
 * the app's own sign-up screen and confirmed with the link from the local mailbox. All records are
 * synthetic.
 */
import { expect, test } from '@playwright/test';
import { addTransaction, deleteUsers, emailLink, expectSynced, live, newProfile, nudgeSync, serverRows, signIn, startFresh, uniqueEmail, userIdOf } from './support';

const PASSWORD = 'two profiles e2e 1';
const cleanup: string[] = [];
test.afterAll(async () => {
  await deleteUsers(cleanup);
});

test('every record type made on one profile reaches the other, and edits and deletions follow', async ({ browser }) => {
  const email = uniqueEmail('e2e-profiles');
  const one = await newProfile(browser);
  const p1 = one.page;

  // Sign up in the app and confirm through the emailed link.
  await p1.goto('/');
  await p1.getByRole('button', { name: 'Create an account' }).click();
  await p1.getByLabel('Email').fill(email);
  await p1.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await p1.getByRole('button', { name: 'Create account' }).click();
  await expect(p1.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await p1.goto(await emailLink(email, /confirm/i));
  const userId = await userIdOf(email);
  cleanup.push(userId);
  await startFresh(p1);

  // Profile 1 records an expense, a refund, a budget, a goal with a contribution, and a paid bill.
  await addTransaction(p1, 'Expense', '42.10', 'E2E groceries', 'Groceries');
  await addTransaction(p1, 'Refund', '15.00', 'E2E jacket return', 'Shopping');

  await p1.goto('/budgets');
  await p1.getByRole('button', { name: 'Create a budget' }).click();
  const budget = p1.getByRole('dialog', { name: 'Add budget' });
  await budget.getByLabel('Category').selectOption({ label: 'Dining Out' });
  await budget.getByLabel('Monthly limit').fill('200');
  await budget.getByRole('button', { name: 'Save budget' }).click();
  await expect(budget).toBeHidden();

  await p1.goto('/goals');
  await p1.getByRole('button', { name: 'New goal' }).first().click();
  const goal = p1.getByRole('dialog', { name: 'New savings goal' });
  await goal.getByLabel('Goal name').fill('E2E emergency fund');
  await goal.getByLabel('Target amount').fill('1000');
  await goal.getByRole('button', { name: 'Create goal' }).click();
  await expect(goal).toBeHidden();
  await p1.getByRole('button', { name: 'Add contribution' }).first().click();
  const contribution = p1.getByRole('dialog', { name: 'Add to E2E emergency fund' });
  await contribution.getByLabel('Amount').fill('50');
  await contribution.getByRole('button', { name: 'Add contribution' }).click();
  await expect(contribution).toBeHidden();

  await p1.goto('/recurring');
  await p1.getByRole('button', { name: /^Add (a )?bill$/ }).first().click();
  const bill = p1.getByRole('dialog', { name: 'Add recurring bill' });
  await bill.getByLabel('Name').fill('E2E phone plan');
  await bill.getByLabel('Amount').fill('65');
  await bill.getByLabel('Category').selectOption({ label: 'Bills and Utilities' });
  await bill.getByRole('button', { name: 'Add bill' }).click();
  await expect(bill).toBeHidden();
  await p1.getByRole('button', { name: 'Mark paid' }).first().click();
  const pay = p1.getByRole('dialog', { name: 'Mark E2E phone plan paid' });
  await pay.getByRole('button', { name: 'Record payment' }).click();
  await expect(pay).toBeHidden();
  await expectSynced(p1);

  // The account now holds exactly these records, once each, and nothing marked as sample data.
  await expect
    .poll(async () => {
      const rows = await serverRows(userId);
      return {
        transactions: live(rows, 'transactions').map((r) => r.data?.description).sort(),
        budgets: live(rows, 'budgets').length,
        goals: live(rows, 'goals').map((r) => r.data?.name),
        goalEntries: live(rows, 'goalEntries').map((r) => r.data?.amountMinor),
        recurring: live(rows, 'recurring').map((r) => r.data?.name),
        sample: rows.filter((r) => r.data?.isDemo === true).length,
      };
    })
    .toEqual({
      transactions: ['E2E groceries', 'E2E jacket return', 'E2E phone plan'],
      budgets: 1,
      goals: ['E2E emergency fund'],
      goalEntries: [5000],
      recurring: ['E2E phone plan'],
      sample: 0,
    });

  // Profile 2 signs in to the same account and sees all of it.
  const two = await newProfile(browser);
  const p2 = two.page;
  await signIn(p2, email, PASSWORD);
  await expect(p2.getByRole('link', { name: 'Synced', exact: true })).toBeVisible();
  await p2.goto('/transactions');
  for (const description of ['E2E groceries', 'E2E jacket return', 'E2E phone plan']) await expect(p2.getByRole('button', { name: new RegExp(description) })).toBeVisible();
  await p2.goto('/budgets');
  await expect(p2.getByRole('list', { name: 'Category budgets' }).getByText('Dining Out')).toBeVisible();
  await p2.goto('/goals');
  await expect(p2.getByText('E2E emergency fund').first()).toBeVisible();
  await expect(p2.getByText('$50.00').first()).toBeVisible();
  await p2.goto('/recurring');
  await expect(p2.getByText('E2E phone plan').first()).toBeVisible();

  // Profile 2 edits the expense; profile 1 picks it up.
  await p2.goto('/transactions');
  await p2.getByRole('button', { name: /E2E groceries/ }).click();
  const edit = p2.getByRole('dialog', { name: 'Edit transaction' });
  await edit.getByLabel(/Description/).fill('E2E groceries, edited on profile 2');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  await expectSynced(p2);

  await p1.goto('/transactions');
  await nudgeSync(p1);
  await expect(p1.getByRole('button', { name: /E2E groceries, edited on profile 2/ })).toBeVisible();

  // Profile 1 deletes the refund; it disappears on profile 2 and doesn't come back.
  await p1.getByRole('button', { name: /E2E jacket return/ }).click();
  await p1.getByRole('dialog', { name: 'Edit transaction' }).getByRole('button', { name: 'Delete' }).click();
  await p1.getByRole('dialog', { name: 'Delete this transaction?' }).getByRole('button', { name: 'Delete' }).click();
  await expectSynced(p1);
  await nudgeSync(p2);
  await expect(p2.getByRole('button', { name: /E2E jacket return/ })).toBeHidden();
  await p2.reload();
  await nudgeSync(p2);
  await expect(p2.getByRole('button', { name: /E2E groceries, edited on profile 2/ })).toBeVisible();
  await expect(p2.getByRole('button', { name: /E2E jacket return/ })).toBeHidden();

  // A restart (closing the page and opening a new one) keeps the session and the records.
  await p1.close();
  const reopened = await one.context.newPage();
  await reopened.goto('/transactions');
  await expect(reopened.getByRole('button', { name: /E2E groceries, edited on profile 2/ })).toBeVisible();
  await expect(reopened.getByRole('button', { name: /E2E jacket return/ })).toBeHidden();
  const finalRows = await serverRows(userId);
  expect(live(finalRows, 'transactions').map((r) => r.data?.description).sort()).toEqual(['E2E groceries, edited on profile 2', 'E2E phone plan']);
  expect(finalRows.filter((r) => r.table_name === 'transactions' && r.deleted).map((r) => r.record_id)).toHaveLength(1);

  await one.context.close();
  await two.context.close();
});

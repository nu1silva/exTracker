import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createAccountInputSchema, createBudgetInputSchema } from '@extracker/shared';
import { listBudgets } from '../src/budgets.ts';
import { accounts, budgets, categories, records, users } from '../src/db/schema.ts';
import { DEMO_EMAIL, addDays, buildDemoData, monthStart, type DemoPlan } from '../scripts/demo-data.ts';
import { DemoSeedError, removeDemoUser, seedDemo } from '../scripts/demo-seed.ts';
import { buildTestApp } from './support.ts';

const TODAY = '2026-12-16';

/** Balance of every account after each record, oldest first, computed from the plan alone. */
function runningBalances(plan: DemoPlan) {
  const balance = new Map(plan.accounts.map((account) => [account.key, account.openingBalanceMinor]));
  const lowest = new Map(balance);
  const move = (key: string, change: number) => {
    const now = (balance.get(key) ?? 0) + change;
    balance.set(key, now);
    lowest.set(key, Math.min(lowest.get(key) ?? 0, now));
  };
  for (const record of plan.records) {
    if (record.kind === 'transfer') {
      move(record.account, -record.amountMinor);
      move(record.toAccount, record.toAmountMinor ?? record.amountMinor);
    } else {
      move(record.account, record.kind === 'expense' ? -record.amountMinor : record.amountMinor);
    }
  }
  return { balance, lowest };
}

describe('the demo plan', () => {
  it('is the same every time for one date', () => {
    expect(buildDemoData(TODAY)).toEqual(buildDemoData(TODAY));
  });

  it('covers the first of the month two months back up to today, after the accounts open', () => {
    const plan = buildDemoData(TODAY);
    expect(plan.start).toBe('2026-10-01');
    const dates = plan.records.map((record) => record.date);
    expect(dates).toEqual([...dates].sort());
    // Strings, so compare them as text. Records start on the first day and stop at today.
    expect(dates[0] && dates[0] >= plan.start).toBe(true);
    expect(dates.at(-1) && dates.at(-1)! <= TODAY).toBe(true);
    for (const account of plan.accounts) expect(account.openingDate).toBe(addDays(plan.start, -1));
    // Every month has records, and so a month of history in the Records tab and the Budgets tab.
    for (const offset of [-2, -1, 0]) {
      const month = monthStart(TODAY, offset).slice(0, 7);
      expect(dates.some((date) => date.startsWith(month))).toBe(true);
    }
  });

  it('has valid accounts and budgets, and uses every kind of record', () => {
    const plan = buildDemoData(TODAY);
    for (const { key, archive, ...account } of plan.accounts) {
      expect(createAccountInputSchema.safeParse(account).success, key).toBe(true);
    }
    for (const { categories: names, ...budget } of plan.budgets) {
      // The ids are the seeder's to find, so give valid ones here.
      const categoryIds = names.map(() => crypto.randomUUID());
      expect(createBudgetInputSchema.safeParse({ ...budget, categoryIds }).success, budget.name).toBe(true);
    }
    expect(new Set(plan.records.map((record) => record.kind))).toEqual(new Set(['expense', 'income', 'refund', 'transfer']));
  });

  it('never overdraws an account, whichever month it is run in, and empties the archived one', () => {
    for (const today of ['2026-03-31', '2026-07-02', TODAY, '2027-01-05', '2027-02-28']) {
      const plan = buildDemoData(today);
      const { balance, lowest } = runningBalances(plan);
      for (const account of plan.accounts) expect(lowest.get(account.key), `${account.key} on ${today}`).toBeGreaterThanOrEqual(0);
      for (const account of plan.accounts.filter((a) => a.archive)) expect(balance.get(account.key)).toBe(0);
    }
  });

  it('has a budget over its limit in one full month and under it in another', () => {
    const plan = buildDemoData(TODAY);
    const currencyOf = new Map(plan.accounts.map((account) => [account.key, account.currency]));
    const spent = (budget: DemoPlan['budgets'][number], month: string) =>
      plan.records.reduce((sum, record) => {
        if (record.kind === 'transfer' || record.kind === 'income' || !record.date.startsWith(month)) return sum;
        if (currencyOf.get(record.account) !== 'EUR' || !budget.categories.includes(record.category.parent ?? record.category.name)) return sum;
        return sum + (record.kind === 'expense' ? record.amountMinor : -record.amountMinor);
      }, 0);

    const fullMonths = ['2026-10', '2026-11'];
    const over = plan.budgets.filter((budget) => fullMonths.some((month) => spent(budget, month) > budget.limitMinor));
    const under = plan.budgets.filter((budget) => fullMonths.some((month) => spent(budget, month) < budget.limitMinor));
    expect(over.length).toBeGreaterThan(0);
    expect(under.length).toBeGreaterThan(0);
  });
});

describe('seeding the demo user', () => {
  it('adds the plan through the app functions, and the balances match', async () => {
    const { db, auth } = await buildTestApp();
    const plan = buildDemoData(TODAY);

    const summary = await seedDemo({ db, auth, plan, password: 'a demo password' });

    expect(summary.records).toBe(plan.records.length);
    expect(await db.$count(records, eq(records.userId, summary.userId))).toBe(plan.records.length);
    expect(summary.accounts).toHaveLength(plan.accounts.length);
    const { balance } = runningBalances(plan);
    for (const planned of plan.accounts) {
      const account = summary.accounts.find((a) => a.name === planned.name);
      expect(account?.balanceMinor, planned.name).toBe(balance.get(planned.key));
      expect(account?.archived, planned.name).toBe(planned.archive === true);
      expect(account?.currency).toBe(planned.currency);
    }

    const made = await listBudgets(db, summary.userId);
    expect(made.map((budget) => budget.name).sort()).toEqual(plan.budgets.map((budget) => budget.name).sort());
    for (const budget of made) expect(budget.currency).toBe('EUR');
    // "Fun money" holds two categories.
    expect(made.find((budget) => budget.name === 'Fun money')?.categoryIds).toHaveLength(2);
  });

  it('refuses a second run, and removing the user takes everything they own with them', async () => {
    const { db, auth } = await buildTestApp();
    const plan = buildDemoData(TODAY);
    const { userId } = await seedDemo({ db, auth, plan, password: 'a demo password' });

    await expect(seedDemo({ db, auth, plan, password: 'a demo password' })).rejects.toBeInstanceOf(DemoSeedError);

    expect(await removeDemoUser(db)).toBe(true);
    expect(await db.$count(users, eq(users.email, DEMO_EMAIL))).toBe(0);
    for (const table of [accounts, categories, records, budgets]) {
      expect(await db.$count(table, eq(table.userId, userId))).toBe(0);
    }
    expect(await removeDemoUser(db)).toBe(false);

    // And the demo can be added again.
    await seedDemo({ db, auth, plan, password: 'a demo password' });
  });
});

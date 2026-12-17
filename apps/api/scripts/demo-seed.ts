import { eq } from 'drizzle-orm';
import type { Account, CreateBudgetInput, RecordInput } from '@extracker/shared';
import { createAccount, listAccounts, archiveAccount } from '../src/accounts.ts';
import type { Auth } from '../src/auth.ts';
import { createBudget } from '../src/budgets.ts';
import { listCategories } from '../src/categories.ts';
import type { DrizzleDb } from '../src/db/client.ts';
import { users } from '../src/db/schema.ts';
import { createRecord } from '../src/records.ts';
import { DEMO_EMAIL, DEMO_NAME, type CategoryRef, type DemoPlan } from './demo-data.ts';

/** A problem the person running the command can fix, so the command prints it without a stack. */
export class DemoSeedError extends Error {}

export interface SeedSummary {
  userId: string;
  accounts: Account[];
  records: number;
  budgets: number;
}

/** Whether the demo user exists. Their email is the only thing this module ever looks a user up by. */
async function demoUserId(db: DrizzleDb): Promise<string | undefined> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, DEMO_EMAIL));
  return row?.id;
}

/**
 * Deletes the demo user, and with them their accounts, categories, records and budgets: every one of
 * those tables cascades from the user. Nobody else is touched.
 */
export async function removeDemoUser(db: DrizzleDb): Promise<boolean> {
  const deleted = await db.delete(users).where(eq(users.email, DEMO_EMAIL)).returning({ id: users.id });
  return deleted.length > 0;
}

/**
 * Signs the demo user up and fills their data in through the functions the routes use, so every
 * rule holds (opening dates, kinds, currencies, archiving). `auth` must have sign-up enabled and the
 * hook that adds the suggested categories. Not one transaction: on an error the caller removes the
 * user, which removes what was added.
 */
export async function seedDemo({
  db,
  auth,
  plan,
  password,
}: {
  db: DrizzleDb;
  auth: Auth;
  plan: DemoPlan;
  password: string;
}): Promise<SeedSummary> {
  if (await demoUserId(db)) {
    throw new DemoSeedError(`${DEMO_EMAIL} already exists. Run "pnpm demo:seed reset" to replace them.`);
  }

  const { user } = await auth.api.signUpEmail({ body: { name: DEMO_NAME, email: DEMO_EMAIL, password } });
  const userId = user.id;

  // The categories of the suggested set, found by their names. A subcategory's name is only unique
  // inside its parent, so the key has both.
  const categories = await listCategories(db, userId);
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const categoryIds = new Map(
    categories.map((category) => [`${category.parentId ? names.get(category.parentId) : ''}/${category.name}`, category.id]),
  );
  const categoryId = ({ name, parent }: CategoryRef) => {
    const id = categoryIds.get(`${parent ?? ''}/${name}`);
    if (!id) throw new DemoSeedError(`The suggested categories have no "${parent ? `${parent} › ` : ''}${name}".`);
    return id;
  };

  const accountIds = new Map<string, string>();
  for (const { key, archive, ...input } of plan.accounts) {
    const account = await createAccount(db, userId, input);
    accountIds.set(key, account.id);
  }
  const accountId = (key: string) => {
    const id = accountIds.get(key);
    if (!id) throw new DemoSeedError(`The plan has no account "${key}".`);
    return id;
  };

  for (const record of plan.records) {
    const shared = { date: record.date, accountId: accountId(record.account), amountMinor: record.amountMinor, description: record.description };
    const input: RecordInput =
      record.kind === 'transfer'
        ? {
            kind: 'transfer',
            ...shared,
            toAccountId: accountId(record.toAccount),
            ...(record.toAmountMinor === undefined ? {} : { toAmountMinor: record.toAmountMinor }),
          }
        : { kind: record.kind, ...shared, categoryId: categoryId(record.category) };
    await createRecord(db, userId, input);
  }

  // Only now: an archived account takes no new record, and needs a zero balance.
  for (const account of plan.accounts) {
    if (account.archive) await archiveAccount(db, userId, accountId(account.key));
  }

  for (const budget of plan.budgets) {
    const input: CreateBudgetInput = {
      name: budget.name,
      type: budget.type,
      limitMinor: budget.limitMinor,
      categoryIds: budget.categories.map((name) => categoryId({ name })),
    };
    await createBudget(db, userId, input);
  }

  return { userId, accounts: await listAccounts(db, userId), records: plan.records.length, budgets: plan.budgets.length };
}

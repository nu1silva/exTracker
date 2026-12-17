import { randomBytes } from 'node:crypto';
import { createDatabaseAuth } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import { createDatabase } from '../src/db/client.ts';
import { DEMO_CURRENCY, DEMO_EMAIL, DEMO_LOCALE, buildDemoData } from './demo-data.ts';
import { DemoSeedError, removeDemoUser, seedDemo } from './demo-seed.ts';

// Fills a database with three months of made-up money for one demo user, to try the app with.
//
//   pnpm demo:seed           add the demo user, with accounts, records and budgets
//   pnpm demo:seed reset     delete the demo user first, so the dates move to today
//   pnpm demo:seed remove    delete the demo user and everything they own
//
// It only ever touches the user demo@example.com, and only on a database on this machine. The
// password is made up on each run and shown once. Sign-up stays closed on the server: this command
// has its own Better Auth with sign-up on.
//
// The Compose database is not published on the host. Publish it with a docker-compose.override.yml
// (see the README), then give the command the address it would build from .env:
//
//   DATABASE_URL="postgres://$USER:$PASSWORD@127.0.0.1:5432/$DB" APP_URL=http://localhost:8080 pnpm demo:seed

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const [command = 'seed', ...extra] = process.argv.slice(2);
if (!['seed', 'reset', 'remove'].includes(command) || extra.length > 0) {
  console.error('Usage: pnpm demo:seed [reset|remove]');
  process.exit(2);
}

const config = {
  ...loadConfig(),
  // The command's own Better Auth, so the server's setting is not touched. The demo data is in euros.
  AUTH_SIGNUP_ENABLED: true,
  DEFAULT_CURRENCY: DEMO_CURRENCY,
  DEFAULT_LOCALE: DEMO_LOCALE,
};

const host = new URL(config.DATABASE_URL).hostname;
if (!LOCAL_HOSTS.has(host)) {
  console.error(`Refusing to write demo data to ${host}. This command only runs against a database on this machine.`);
  process.exit(2);
}

const database = createDatabase(config.DATABASE_URL);
const { db } = database;

try {
  if (command !== 'seed') {
    console.log((await removeDemoUser(db)) ? `Deleted ${DEMO_EMAIL} and their data.` : `${DEMO_EMAIL} did not exist.`);
  }
  if (command !== 'remove') {
    const auth = createDatabaseAuth(database, config);
    await auth.$context;
    const password = randomBytes(18).toString('base64url');
    const plan = buildDemoData(new Date().toISOString().slice(0, 10));
    try {
      const summary = await seedDemo({ db, auth, plan, password });
      console.log(`Added ${summary.accounts.length} accounts, ${summary.records} records and ${summary.budgets} budgets, from ${plan.start} to ${plan.today}.`);
      for (const account of summary.accounts) {
        console.log(`  ${account.name.padEnd(14)} ${account.currency} ${(account.balanceMinor / 100).toFixed(2)}${account.archived ? '  (archived)' : ''}`);
      }
      console.log(`\nSign in as ${DEMO_EMAIL} with the password ${password}\nIt is not shown again. Remove the user with: pnpm demo:seed remove`);
    } catch (error) {
      // A half-filled demo user helps nobody.
      await removeDemoUser(db).catch(() => {});
      throw error;
    }
  }
} catch (error) {
  console.error(error instanceof DemoSeedError ? error.message : error);
  process.exitCode = 1;
} finally {
  await database.close();
}

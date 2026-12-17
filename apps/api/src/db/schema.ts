// Every table, for drizzle-kit and the Drizzle client.

// Users, sessions and sign-in methods, owned by Better Auth. `pnpm auth:generate` rewrites
// auth-schema.ts from the options in src/auth.ts, so never edit that file by hand.
export * from './auth-schema.ts';

// The money accounts of each user.
export * from './accounts-schema.ts';

// What the user calls the places their money goes: categories and their subcategories.
export * from './categories-schema.ts';

// What happens to that money: expenses, incomes, refunds and transfers between a user's accounts.
export * from './records-schema.ts';

// What a person allows themselves to spend each month: budgets and the categories they hold.
export * from './budgets-schema.ts';

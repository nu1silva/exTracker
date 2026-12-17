import type { AccountType, BudgetType } from '@extracker/shared';

// The demo data for a person who has used exTracker for about three months: what happened, as plain
// values with no ids, so a test can read it without a database. `seed-demo.ts` turns it into rows
// through the same functions the routes use.
//
// Nothing here reads the clock or a global random generator. Every day has its own random stream,
// seeded by its date, so the same date always gets the same records, however far today has moved.

export const DEMO_EMAIL = 'demo@example.com';
export const DEMO_NAME = 'Demo User';
export const DEMO_CURRENCY = 'EUR';
export const DEMO_LOCALE = 'en-IE';

/** A category by name; `parent` names its top-level category when it is a subcategory. */
export interface CategoryRef {
  name: string;
  parent?: string;
}

export interface DemoAccount {
  key: string;
  name: string;
  institution: string | null;
  type: AccountType;
  currency: string;
  openingBalanceMinor: number;
  openingDate: string;
  /** Put away once the records exist. Only possible at a zero balance. */
  archive?: true;
}

export type DemoRecord =
  | { kind: 'expense' | 'income' | 'refund'; date: string; account: string; amountMinor: number; category: CategoryRef; description: string }
  | { kind: 'transfer'; date: string; account: string; toAccount: string; amountMinor: number; toAmountMinor?: number; description: string };

export interface DemoBudget {
  name: string;
  type: BudgetType;
  limitMinor: number;
  /** Top-level expense categories, by name. */
  categories: string[];
}

export interface DemoPlan {
  /** First day with records, the first of the month two months back. */
  start: string;
  today: string;
  accounts: DemoAccount[];
  records: DemoRecord[];
  budgets: DemoBudget[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The first day of the month `months` away from the one `date` is in. */
export function monthStart(date: string, months: number): string {
  const index = Number(date.slice(0, 4)) * 12 + (Number(date.slice(5, 7)) - 1) + months;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

/** 0 for Sunday. `Date.parse` reads a `YYYY-MM-DD` date as UTC, so no time zone moves the day. */
function weekday(date: string): number {
  return new Date(Date.parse(date)).getUTCDay();
}

/** A small seeded generator (mulberry32), started from a hash of the text. Gives numbers in [0, 1). */
function random(seed: string): () => number {
  let hash = 2166136261;
  for (const character of seed) hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16777619);
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole number from `min` to `max`, in steps of 5 minor units, so amounts look like prices. */
function between(next: () => number, min: number, max: number): number {
  const steps = Math.floor((max - min) / 5);
  return min + Math.floor(next() * (steps + 1)) * 5;
}

function pick<T>(next: () => number, list: readonly T[]): T {
  return list[Math.floor(next() * list.length)] as T;
}

const checking = 'checking';
const savings = 'savings';
const cash = 'cash';
const usd = 'usd';
const oldSavings = 'old-savings';

/** What happens most days, by chance: the weekday gives the odds. Amounts are in minor units. */
interface Habit {
  stream: string;
  account: string;
  category: CategoryRef;
  chance: (day: number) => number;
  min: number;
  max: number;
  descriptions: readonly string[];
}

const weekend = (day: number) => day === 5 || day === 6;

const HABITS: readonly Habit[] = [
  {
    stream: 'groceries',
    account: checking,
    category: { name: 'Groceries', parent: 'Food' },
    chance: (day) => (day === 6 ? 0.55 : day === 0 ? 0.15 : 0.3),
    min: 1500,
    max: 6000,
    descriptions: ['Supermarket', 'Weekly shop', 'Greengrocer', 'Bakery and deli'],
  },
  {
    stream: 'restaurants',
    account: checking,
    category: { name: 'Restaurants', parent: 'Food' },
    chance: (day) => (weekend(day) ? 0.22 : 0.1),
    min: 1400,
    max: 4800,
    descriptions: ['Lunch', 'Dinner out', 'Takeaway', 'Coffee and cake'],
  },
  {
    stream: 'going-out',
    account: checking,
    category: { name: 'Going out', parent: 'Leisure' },
    chance: (day) => (weekend(day) ? 0.3 : 0.03),
    min: 1500,
    max: 5500,
    descriptions: ['Drinks with friends', 'Cinema', 'Bowling', 'Pub quiz'],
  },
  {
    stream: 'car-share',
    account: checking,
    category: { name: 'Car share', parent: 'Transport' },
    chance: () => 0.04,
    min: 1200,
    max: 3600,
    descriptions: ['Car share trip'],
  },
  {
    stream: 'single-ticket',
    account: checking,
    category: { name: 'Public transport', parent: 'Transport' },
    chance: () => 0.03,
    min: 280,
    max: 1200,
    descriptions: ['Single ticket'],
  },
  {
    stream: 'clothing',
    account: checking,
    category: { name: 'Clothing', parent: 'Shopping' },
    chance: () => 0.02,
    min: 2500,
    max: 8500,
    descriptions: ['Clothes', 'Shoes'],
  },
  {
    stream: 'online-orders',
    account: checking,
    category: { name: 'Online orders', parent: 'Shopping' },
    chance: () => 0.04,
    min: 1500,
    max: 7000,
    descriptions: ['Online order', 'Gadget', 'Gift'],
  },
  {
    stream: 'home',
    account: checking,
    category: { name: 'Home', parent: 'Shopping' },
    chance: () => 0.02,
    min: 1200,
    max: 6000,
    descriptions: ['Hardware store', 'Plants', 'Kitchen supplies'],
  },
  {
    stream: 'books',
    account: checking,
    category: { name: 'Books', parent: 'Leisure' },
    chance: () => 0.02,
    min: 1200,
    max: 2800,
    descriptions: ['Bookshop'],
  },
  {
    // On the category itself: Health has only the Insurance subcategory.
    stream: 'pharmacy',
    account: checking,
    category: { name: 'Health' },
    chance: () => 0.025,
    min: 800,
    max: 3500,
    descriptions: ['Pharmacy'],
  },
  {
    stream: 'market-cash',
    account: cash,
    category: { name: 'Groceries', parent: 'Food' },
    chance: () => 0.08,
    min: 500,
    max: 1800,
    descriptions: ['Market stall'],
  },
  {
    stream: 'coffee-cash',
    account: cash,
    category: { name: 'Restaurants', parent: 'Food' },
    chance: () => 0.06,
    min: 300,
    max: 700,
    descriptions: ['Coffee'],
  },
];

/** What happens on the same day of every month. A pair is a range, picked per month. */
interface Monthly {
  day: number;
  account: string;
  kind: 'expense' | 'income';
  category: CategoryRef;
  amountMinor: number | readonly [number, number];
  description: string;
}

const MONTHLY: readonly Monthly[] = [
  { day: 1, account: checking, kind: 'expense', category: { name: 'Rent', parent: 'Housing' }, amountMinor: 110000, description: 'Rent' },
  { day: 2, account: checking, kind: 'expense', category: { name: 'Public transport', parent: 'Transport' }, amountMinor: 4900, description: 'Monthly pass' },
  { day: 3, account: checking, kind: 'expense', category: { name: 'Insurance', parent: 'Health' }, amountMinor: 14500, description: 'Health insurance' },
  { day: 5, account: checking, kind: 'expense', category: { name: 'Internet', parent: 'Housing' }, amountMinor: 3999, description: 'Internet' },
  { day: 8, account: checking, kind: 'expense', category: { name: 'Subscriptions', parent: 'Leisure' }, amountMinor: 1299, description: 'Streaming' },
  { day: 12, account: checking, kind: 'expense', category: { name: 'Energy', parent: 'Housing' }, amountMinor: [8200, 9800], description: 'Electricity and gas' },
  { day: 15, account: checking, kind: 'expense', category: { name: 'Subscriptions', parent: 'Leisure' }, amountMinor: 1099, description: 'Music' },
  { day: 25, account: checking, kind: 'income', category: { name: 'Salary', parent: 'Income' }, amountMinor: 320000, description: 'Salary' },
];

export function buildDemoData(today: string): DemoPlan {
  const start = monthStart(today, -2);
  const openingDate = addDays(start, -1);
  const months = [monthStart(today, -2), monthStart(today, -1), monthStart(today, 0)];
  const middle = months[1] as string;
  const last = months[2] as string;

  // Records are always after the opening date and never in the future.
  const within = (date: string) => date >= start && date <= today;
  const records: DemoRecord[] = [];
  const add = (record: DemoRecord) => {
    if (within(record.date)) records.push(record);
  };
  const on = (month: string, day: number) => addDays(month, day - 1);

  const accounts: DemoAccount[] = [
    { key: checking, name: 'Main checking', institution: 'Demo Bank', type: 'checking', currency: 'EUR', openingBalanceMinor: 350000, openingDate },
    { key: savings, name: 'Savings', institution: 'Demo Bank', type: 'savings', currency: 'EUR', openingBalanceMinor: 800000, openingDate },
    { key: cash, name: 'Cash wallet', institution: null, type: 'cash', currency: 'EUR', openingBalanceMinor: 10000, openingDate },
    { key: usd, name: 'Travel USD', institution: 'Demo Bank', type: 'wallet', currency: 'USD', openingBalanceMinor: 0, openingDate },
    { key: oldSavings, name: 'Old savings', institution: 'Old Bank', type: 'savings', currency: 'EUR', openingBalanceMinor: 45000, openingDate, archive: true },
  ];

  // The old account is emptied into Savings, so it can be put away.
  add({ kind: 'transfer', date: on(start, 2), account: oldSavings, toAccount: savings, amountMinor: 45000, description: 'Closing the old account' });

  for (const month of months) {
    for (const item of MONTHLY) {
      const date = on(month, item.day);
      const next = random(`${date}:monthly:${item.description}`);
      const amountMinor = typeof item.amountMinor === 'number' ? item.amountMinor : between(next, item.amountMinor[0], item.amountMinor[1]);
      add({ kind: item.kind, date, account: item.account, amountMinor, category: item.category, description: item.description });
    }
    add({ kind: 'transfer', date: on(month, 6), account: checking, toAccount: cash, amountMinor: 10000, description: 'Cash withdrawal' });
    add({ kind: 'transfer', date: on(month, 20), account: checking, toAccount: cash, amountMinor: 10000, description: 'Cash withdrawal' });
    add({ kind: 'transfer', date: on(month, 26), account: checking, toAccount: savings, amountMinor: 30000, description: 'Monthly savings' });
  }

  // Day to day: each habit rolls its own dice for every day.
  for (let date = start; date <= today; date = addDays(date, 1)) {
    for (const habit of HABITS) {
      const next = random(`${date}:${habit.stream}`);
      if (next() >= habit.chance(weekday(date))) continue;
      add({
        kind: 'expense',
        date,
        account: habit.account,
        amountMinor: between(next, habit.min, habit.max),
        category: habit.category,
        description: pick(next, habit.descriptions),
      });
    }
  }

  // Things that happen once, so every screen has something unusual to show.
  add({ kind: 'expense', date: on(middle, 14), account: checking, amountMinor: 9600, category: { name: 'Restaurants', parent: 'Food' }, description: 'Birthday dinner' });
  add({ kind: 'expense', date: on(middle, 18), account: checking, amountMinor: 8500, category: { name: 'Going out', parent: 'Leisure' }, description: 'Concert tickets' });
  add({ kind: 'income', date: on(middle, 18), account: checking, amountMinor: 45000, category: { name: 'Other income', parent: 'Income' }, description: 'Freelance project' });
  add({ kind: 'refund', date: on(middle, 21), account: checking, amountMinor: 5990, category: { name: 'Clothing', parent: 'Shopping' }, description: 'Returned jacket' });
  add({ kind: 'refund', date: on(last, 4), account: checking, amountMinor: 2450, category: { name: 'Online orders', parent: 'Shopping' }, description: 'Returned order' });

  // A trip: euros become dollars, and the dollars are spent. Budgets are in euros, so these show as
  // "not counted" there.
  add({ kind: 'transfer', date: on(middle, 10), account: checking, toAccount: usd, amountMinor: 30000, toAmountMinor: 32500, description: 'Travel money' });
  add({ kind: 'expense', date: on(middle, 12), account: usd, amountMinor: 2400, category: { name: 'Going out', parent: 'Leisure' }, description: 'Museum tickets' });
  add({ kind: 'expense', date: on(middle, 13), account: usd, amountMinor: 4350, category: { name: 'Restaurants', parent: 'Food' }, description: 'Dinner' });
  add({ kind: 'expense', date: on(middle, 14), account: usd, amountMinor: 1800, category: { name: 'Public transport', parent: 'Transport' }, description: 'Metro pass' });
  add({ kind: 'expense', date: on(middle, 15), account: usd, amountMinor: 3100, category: { name: 'Clothing', parent: 'Shopping' }, description: 'Souvenirs' });

  // Oldest first, and the same order on every run.
  records.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const budgets: DemoBudget[] = [
    { name: 'Food', type: 'day_to_day', limitMinor: 65000, categories: ['Food'] },
    { name: 'Fun money', type: 'day_to_day', limitMinor: 30000, categories: ['Leisure', 'Shopping'] },
    { name: 'Housing', type: 'fixed', limitMinor: 130000, categories: ['Housing'] },
    { name: 'Transport', type: 'day_to_day', limitMinor: 10000, categories: ['Transport'] },
  ];

  return { start, today, accounts, records, budgets };
}

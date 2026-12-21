import { RECORD_KINDS, type Account, type Category, type MoneyRecord, type RecordKind } from '@extracker/shared';
import { categoryLabel, colorClass, fullCategoryTree, isArchivedInEffect } from './category-tree.ts';
import { MONTH_PATTERN, addDays, formatFullDay, monthOf } from './dates.ts';
import { formatMoney, formatTotals } from './money.ts';
import { KIND_LABELS, formatRate, personalRate, withoutDrawer } from './record-form.ts';

// What the Records tab, the Accounts tab and the dashboard show of a record. A record holds ids and
// amounts only, so these read the accounts and the categories, which each page has loaded.

export interface RecordLookups {
  accounts: ReadonlyMap<string, Account>;
  categories: ReadonlyMap<string, Category>;
}

export function recordLookups(accounts: Account[], categories: Category[]): RecordLookups {
  return {
    accounts: new Map(accounts.map((account) => [account.id, account])),
    categories: new Map(categories.map((category) => [category.id, category])),
  };
}

const UNKNOWN_ACCOUNT = 'Unknown account';

function categoryOf(record: MoneyRecord, lookups: RecordLookups): { category: Category; parent?: Category } | undefined {
  const category = record.categoryId === null ? undefined : lookups.categories.get(record.categoryId);
  if (!category) return undefined;
  const parent = category.parentId === null ? undefined : lookups.categories.get(category.parentId);
  return parent ? { category, parent } : { category };
}

/** "Food › Groceries" or "Credit card bill", and "Transfer" for a transfer, which has no category. */
export function recordCategoryText(record: MoneyRecord, lookups: RecordLookups): string {
  if (record.kind === 'transfer') return 'Transfer';
  const found = categoryOf(record, lookups);
  return found ? categoryLabel(found.category, found.parent) : 'Unknown category';
}

/**
 * The class that colors a record's swatch (`category-swatch` draws it): the category's own, its
 * parent's for a subcategory, and `record-transfer` for a transfer. A swatch always has the word
 * beside it, from `recordCategoryText`.
 */
export function recordSwatchClass(record: MoneyRecord, lookups: RecordLookups): string {
  const found = record.kind === 'transfer' ? undefined : categoryOf(record, lookups);
  return found ? colorClass(found.category, found.parent) : 'record-transfer';
}

/**
 * What a record is called in a list: its description, else for a transfer "Transfer to Wise USD",
 * or "Transfer from ING Checking" from the side of the account being looked at, else its category.
 */
export function recordTitle(record: MoneyRecord, lookups: RecordLookups, accountId?: string): string {
  if (record.description) return record.description;
  if (record.kind === 'transfer') {
    const from = lookups.accounts.get(record.accountId);
    const to = record.toAccountId === null ? undefined : lookups.accounts.get(record.toAccountId);
    if (accountId !== undefined && accountId === record.toAccountId) {
      return `Transfer from ${from?.name ?? UNKNOWN_ACCOUNT}`;
    }
    return `Transfer to ${to?.name ?? UNKNOWN_ACCOUNT}`;
  }
  return recordCategoryText(record, lookups);
}

/** "ING Checking", and for a transfer "ING Checking → Wise USD". */
export function recordAccountText(record: MoneyRecord, lookups: RecordLookups): string {
  const from = lookups.accounts.get(record.accountId)?.name ?? UNKNOWN_ACCOUNT;
  if (record.kind !== 'transfer') return from;
  const to = record.toAccountId === null ? undefined : lookups.accounts.get(record.toAccountId);
  return `${from} → ${to?.name ?? UNKNOWN_ACCOUNT}`;
}

export interface RecordAmount {
  /** Negative for money that left. */
  minor: number;
  currency: string;
  /** Whether a plus sign is shown for money that came in. A transfer between all accounts has no direction. */
  showSign: boolean;
}

/**
 * The record's amount with its direction (D5): an expense leaves, an income and a refund arrive. A
 * transfer is neither between all accounts, so it has no sign. From the side of an account it is
 * one or the other: out of the account it left, in the currency of that account, and into the
 * account it arrived, as much as arrived. Without the account's currency there is no amount.
 */
export function recordAmount(record: MoneyRecord, lookups: RecordLookups, accountId?: string): RecordAmount | undefined {
  const from = lookups.accounts.get(record.accountId);
  if (record.kind === 'transfer') {
    if (accountId !== undefined && accountId === record.toAccountId) {
      const to = lookups.accounts.get(record.toAccountId);
      return to && record.toAmountMinor !== null
        ? { minor: record.toAmountMinor, currency: to.currency, showSign: true }
        : undefined;
    }
    if (!from) return undefined;
    return accountId === undefined
      ? { minor: record.amountMinor, currency: from.currency, showSign: false }
      : { minor: -record.amountMinor, currency: from.currency, showSign: true };
  }
  if (!from) return undefined;
  return { minor: record.kind === 'expense' ? -record.amountMinor : record.amountMinor, currency: from.currency, showSign: true };
}

/** "−€34.25", "+€19.95", "€400.00" for a transfer without a side, and a dash when the currency is not known. */
export function formatRecordAmount(amount: RecordAmount | undefined, locale: string): string {
  if (!amount) return '—';
  return `${amount.showSign && amount.minor > 0 ? '+' : ''}${formatMoney(amount.minor, amount.currency, locale)}`;
}

export interface RecordFilters {
  accountId?: string | undefined;
  /** A category matches its own records and its subcategories'; a subcategory only its own (D9). */
  categoryId?: string | undefined;
  kind?: RecordKind | undefined;
  /** Typed text. Matches the title, the category and the account names, ignoring case. */
  search?: string | undefined;
}

/** Whether a record is in the category, or in one of its subcategories. A transfer is in none. */
function inCategory(record: MoneyRecord, categoryId: string, lookups: RecordLookups): boolean {
  if (record.categoryId === null) return false;
  return record.categoryId === categoryId || lookups.categories.get(record.categoryId)?.parentId === categoryId;
}

/** The records that pass the filters, in the order given. An account matches both sides of a transfer. */
export function filterRecords(
  records: MoneyRecord[],
  filters: RecordFilters,
  lookups: RecordLookups,
  locale: string,
): MoneyRecord[] {
  const query = (filters.search ?? '').trim().toLocaleLowerCase(locale);
  return records.filter((record) => {
    if (filters.kind !== undefined && record.kind !== filters.kind) return false;
    if (filters.accountId !== undefined && record.accountId !== filters.accountId && record.toAccountId !== filters.accountId) {
      return false;
    }
    if (filters.categoryId !== undefined && !inCategory(record, filters.categoryId, lookups)) return false;
    if (query === '') return true;
    const text = [
      recordTitle(record, lookups, filters.accountId),
      recordCategoryText(record, lookups),
      lookups.accounts.get(record.accountId)?.name,
      record.toAccountId === null ? undefined : lookups.accounts.get(record.toAccountId)?.name,
    ]
      .filter((part) => part !== undefined)
      .join('\n')
      .toLocaleLowerCase(locale);
    return text.includes(query);
  });
}

export interface CategoryFilterOption {
  id: string;
  /** "Food", or "Food › Groceries" for a subcategory, which is never shown by its name alone. */
  label: string;
}

/**
 * The Category select (D9): every category followed by its subcategories, expense then income, by
 * name. What is archived in effect has its own group, as archived accounts do in the Account select,
 * because its records are still in the list.
 */
export function categoryFilterOptions(
  categories: Category[],
  locale: string,
): { active: CategoryFilterOption[]; archived: CategoryFilterOption[] } {
  const active: CategoryFilterOption[] = [];
  const archived: CategoryFilterOption[] = [];
  for (const node of fullCategoryTree(categories, locale)) {
    for (const { category, parent } of [
      { category: node.category, parent: undefined },
      ...node.subcategories.map((subcategory) => ({ category: subcategory, parent: node.category })),
    ]) {
      (isArchivedInEffect(category, categories) ? archived : active).push({
        id: category.id,
        label: categoryLabel(category, parent),
      });
    }
  }
  return { active, archived };
}

export interface DayGroup {
  date: string;
  records: MoneyRecord[];
}

/** One group per day, the latest day first. Within a day the order given is kept (the API's: newest first). */
export function groupByDay(records: MoneyRecord[]): DayGroup[] {
  const days = new Map<string, MoneyRecord[]>();
  for (const record of records) {
    const day = days.get(record.date);
    if (day) day.push(record);
    else days.set(record.date, [record]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, group]) => ({ date, records: group }));
}

export interface CurrencyTotals {
  currency: string;
  inMinor: number;
  /** Expenses less refunds, so it is negative when refunds are larger. */
  outMinor: number;
}

/**
 * What came in and what went out, per currency, by code. An income is in; an expense is out and a
 * refund lowers out; a transfer is neither, because the money only moved. Currencies are never added together.
 */
export function inAndOut(records: MoneyRecord[], lookups: RecordLookups): CurrencyTotals[] {
  const totals = new Map<string, CurrencyTotals>();
  for (const record of records) {
    if (record.kind === 'transfer') continue;
    const currency = lookups.accounts.get(record.accountId)?.currency;
    if (currency === undefined) continue;
    const total = totals.get(currency) ?? { currency, inMinor: 0, outMinor: 0 };
    if (record.kind === 'income') total.inMinor += record.amountMinor;
    else if (record.kind === 'expense') total.outMinor += record.amountMinor;
    else total.outMinor -= record.amountMinor;
    totals.set(currency, total);
  }
  return [...totals.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

/** "€3,280.00 and $50.00": the currencies that have an amount, or the first one at zero when none has. */
function amountList(totals: CurrencyTotals[], pick: (total: CurrencyTotals) => number, locale: string, keepZero: boolean) {
  const present = totals.filter((total) => pick(total) !== 0);
  const shown = present.length > 0 || !keepZero ? present : totals.slice(0, 1);
  return formatTotals(
    shown.map((total) => ({ currency: total.currency, balanceMinor: pick(total) })),
    locale,
  );
}

/** "16 records. In €3,280.00, out €428.31. Transfers are not counted." */
export function summaryText(count: number, totals: CurrencyTotals[], locale: string): string {
  if (count === 0) return 'No records';
  const head = `${count} ${count === 1 ? 'record' : 'records'}.`;
  if (totals.length === 0) return `${head} Transfers are not counted.`;
  const incoming = amountList(totals, (total) => total.inMinor, locale, true);
  const outgoing = amountList(totals, (total) => total.outMinor, locale, true);
  return `${head} In ${incoming}, out ${outgoing}. Transfers are not counted.`;
}

/** "In €3,280.00, Out €34.25", leaving out what is zero, for a day's heading. Empty for a day of transfers. */
export function dayTotalText(totals: CurrencyTotals[], locale: string): string {
  const parts: string[] = [];
  const incoming = amountList(totals, (total) => total.inMinor, locale, false);
  const outgoing = amountList(totals, (total) => total.outMinor, locale, false);
  if (incoming) parts.push(`In ${incoming}`);
  if (outgoing) parts.push(`Out ${outgoing}`);
  return parts.join(', ');
}

export interface RecordFact {
  label: string;
  value: string;
  /** A category's class, drawn as a swatch beside the value. */
  swatchClass?: string;
}

/** The kind written out, above a record's title. */
export const kindLabel = (kind: RecordKind): string => KIND_LABELS[kind];

/** The rows of a record's details: the date, the accounts and the category; for a transfer between currencies, what arrived and the person's rate. */
export function recordFacts(record: MoneyRecord, lookups: RecordLookups, locale: string): RecordFact[] {
  const facts: RecordFact[] = [{ label: 'Date', value: formatFullDay(record.date, locale) }];
  const from = lookups.accounts.get(record.accountId);
  if (record.kind === 'transfer') {
    const to = record.toAccountId === null ? undefined : lookups.accounts.get(record.toAccountId);
    facts.push(
      { label: 'From', value: from?.name ?? UNKNOWN_ACCOUNT },
      { label: 'To', value: to?.name ?? UNKNOWN_ACCOUNT },
    );
    if (from && to && record.toAmountMinor !== null && from.currency !== to.currency) {
      facts.push({ label: 'Received', value: formatMoney(record.toAmountMinor, to.currency, locale) });
      const rate = personalRate(record.amountMinor, from.currency, record.toAmountMinor, to.currency);
      if (rate) {
        facts.push({ label: 'Your rate', value: `1 ${from.currency} = ${formatRate(rate, locale)} ${to.currency}` });
      }
    }
    return facts;
  }
  facts.push(
    { label: 'Account', value: from?.name ?? UNKNOWN_ACCOUNT },
    { label: 'Category', value: recordCategoryText(record, lookups), swatchClass: recordSwatchClass(record, lookups) },
  );
  return facts;
}

/** What the Records tab keeps in its address: the month, and the three filters. The search text is not. */
export interface RecordsAddress {
  month: string;
  accountId: string | undefined;
  categoryId: string | undefined;
  kind: RecordKind | undefined;
}

/** Reads the address. No month, or a malformed one, is the current month; an unknown kind is all kinds. */
export function readRecordsAddress(params: URLSearchParams, today: string): RecordsAddress {
  const month = params.get('month');
  const kind = RECORD_KINDS.find((candidate) => candidate === params.get('kind'));
  return {
    month: month !== null && MONTH_PATTERN.test(month) ? month : monthOf(today),
    accountId: params.get('account') || undefined,
    categoryId: params.get('category') || undefined,
    kind,
  };
}

/**
 * The address with the month and the filters changed: `null` removes one, and anything left out stays.
 * Other parameters, such as the record drawer's, are kept.
 */
export function changeRecordsAddress(
  params: URLSearchParams,
  changes: { month?: string; accountId?: string | null; categoryId?: string | null; kind?: RecordKind | null },
): URLSearchParams {
  const next = new URLSearchParams(params);
  const apply = (name: string, value: string | null | undefined) => {
    if (value === undefined) return;
    if (value === null) next.delete(name);
    else next.set(name, value);
  };
  apply('month', changes.month);
  apply('account', changes.accountId);
  apply('category', changes.categoryId);
  apply('kind', changes.kind);
  return next;
}

/**
 * Where the Records tab goes without a selected record: the list, with the month and the filters
 * changed as asked and the rest kept, but not the record drawer's. Moving to another month goes
 * here, because a record belongs to one month, and so does a record that does not exist.
 */
export function recordsListTarget(
  params: URLSearchParams,
  changes: Parameters<typeof changeRecordsAddress>[1] = {},
): { pathname: string; search: string } {
  const search = withoutDrawer(changeRecordsAddress(params, changes)).toString();
  return { pathname: '/records', search: search ? `?${search}` : '' };
}

/**
 * The dashboard's period: today and the 29 days before it, 30 days. It ends today, not at the end
 * of the month, so a record dated ahead (D11) waits for its day with no filter in the browser, and
 * it starts 29 days back, not on the first of the month, so the card is not empty on the 1st.
 */
export function latestRecordsRange(today: string): { from: string; to: string } {
  return { from: addDays(today, -29), to: today };
}

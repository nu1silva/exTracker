import {
  RECORD_KINDS,
  currencyMinorUnits,
  latestRecordDate,
  recordInputSchema,
  type Account,
  type Category,
  type MoneyRecord,
  type RecordInput,
  type RecordKind,
} from '@extracker/shared';
import { categoryLabel, fullCategoryTree, isArchivedInEffect } from './category-tree.ts';
import { formatDate } from './dates.ts';
import { formatMoney, formatPlainAmount, parseAmount, type ParsedAmount } from './money.ts';

/** What the record form holds. Every value is text, as typed or chosen, except the kind. */
export interface RecordFormValues {
  kind: RecordKind;
  amount: string;
  /** Where the money left (expense, transfer) or arrived (income, refund). The "From" of a transfer. */
  accountId: string;
  /** The "To" of a transfer. */
  toAccountId: string;
  /** What arrived in the second account, typed only when its currency differs. */
  toAmount: string;
  categoryId: string;
  date: string;
  description: string;
}

/** The fields that can have an error. The kind is a choice between four buttons, so it has none. */
export type RecordFormField = Exclude<keyof RecordFormValues, 'kind'>;
export type RecordFormErrors = Partial<Record<RecordFormField, string>>;

/**
 * The order of the fields on the form, for finding the first one with an error. A category comes
 * before the account and a transfer has no category, so one list serves every kind.
 */
export const RECORD_FORM_FIELDS: RecordFormField[] = [
  'amount',
  'categoryId',
  'accountId',
  'toAccountId',
  'toAmount',
  'date',
  'description',
];

export const KIND_LABELS: Record<RecordKind, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  refund: 'Refund',
};

export const KIND_OPTIONS: { kind: RecordKind; label: string }[] = RECORD_KINDS.map((kind) => ({
  kind,
  label: KIND_LABELS[kind],
}));

/** The accounts in the order the form lists them: by name, in the person's language. */
export function sortedAccounts(accounts: Account[], locale: string): Account[] {
  const collator = new Intl.Collator(locale);
  return [...accounts].sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

/**
 * What a new record starts with: today, the kind asked for (an expense unless the address says
 * otherwise), and the account from the address, else the first by name (D20). Only active accounts
 * take records, so an archived account in the address gives the first active one. The second account
 * of a transfer and the category start empty: choosing them is the point of the form.
 */
export function emptyRecordForm(options: {
  accounts: Account[];
  locale: string;
  today: string;
  kind?: RecordKind | undefined;
  accountId?: string | null | undefined;
}): RecordFormValues {
  const sorted = sortedAccounts(
    options.accounts.filter((account) => !account.archived),
    options.locale,
  );
  const account = sorted.find((candidate) => candidate.id === options.accountId) ?? sorted[0];
  return {
    kind: options.kind ?? 'expense',
    amount: '',
    accountId: account?.id ?? '',
    toAccountId: '',
    toAmount: '',
    categoryId: '',
    date: options.today,
    description: '',
  };
}

/**
 * The archived account a record is on, on either side of a transfer, if it is on one. Such a record
 * is frozen: it cannot be changed or deleted until the account is restored (D5).
 */
export function archivedAccountOf(record: MoneyRecord, accounts: Account[]): Account | undefined {
  return accounts.find(
    (account) => account.archived && (account.id === record.accountId || account.id === record.toAccountId),
  );
}

export function isFrozen(record: MoneyRecord, accounts: Account[]): boolean {
  return archivedAccountOf(record, accounts) !== undefined;
}

/** The record's own values, each amount as it would be typed in its account's currency. */
export function formFromRecord(record: MoneyRecord, accounts: Account[], locale: string): RecordFormValues {
  const plain = (minor: number, accountId: string) => {
    const account = accounts.find((candidate) => candidate.id === accountId);
    return account ? formatPlainAmount(minor, account.currency, locale) : String(minor);
  };
  return {
    kind: record.kind,
    amount: plain(record.amountMinor, record.accountId),
    accountId: record.accountId,
    toAccountId: record.toAccountId ?? '',
    toAmount:
      record.toAmountMinor !== null && record.toAccountId !== null ? plain(record.toAmountMinor, record.toAccountId) : '',
    categoryId: record.categoryId ?? '',
    date: record.date,
    description: record.description ?? '',
  };
}

/** Expenses and refunds use the same categories, so the choice survives a switch between them. */
function sharesCategories(a: RecordKind, b: RecordKind): boolean {
  const spending = (kind: RecordKind) => kind === 'expense' || kind === 'refund';
  return a === b || (spending(a) && spending(b));
}

/** Changes the kind and keeps what still applies: the amount, the date and the description always. */
export function changeKind(values: RecordFormValues, kind: RecordKind): RecordFormValues {
  return { ...values, kind, categoryId: sharesCategories(values.kind, kind) ? values.categoryId : '' };
}

/** Changes one field. Choosing a first account that is also the second leaves the second to choose again. */
export function changeField(values: RecordFormValues, field: RecordFormField, value: string): RecordFormValues {
  const next = { ...values, [field]: value };
  if (field === 'accountId' && value === values.toAccountId) next.toAccountId = '';
  return next;
}

export interface CategoryOption {
  id: string;
  label: string;
}

/**
 * The categories a record of this kind may use, in tree order: "Food", "Food › Groceries", "Food ›
 * Restaurants" (D16). A category with subcategories is a choice of its own (D10). Income takes the
 * income categories, expenses and refunds the expense ones, and a transfer none. What is archived
 * in effect is left out (D9), except `keep`, the category the record already has, which the API
 * lets it keep: it stays in its place, labelled "(archived)".
 */
export function categoryOptions(categories: Category[], kind: RecordKind, locale: string, keep?: string | null): CategoryOption[] {
  if (kind === 'transfer') return [];
  const categoryKind = kind === 'income' ? 'income' : 'expense';
  return fullCategoryTree(categories, locale)
    .filter((node) => node.category.kind === categoryKind)
    .flatMap((node) => [
      { category: node.category, parent: undefined },
      ...node.subcategories.map((subcategory) => ({ category: subcategory, parent: node.category })),
    ])
    .flatMap(({ category, parent }) => {
      const archived = isArchivedInEffect(category, categories);
      if (archived && category.id !== keep) return [];
      const label = categoryLabel(category, parent);
      return [{ id: category.id, label: archived ? `${label} (archived)` : label }];
    });
}

/** "ING Checking, €3,486.15": the name, and the balance, so the choice tells where the money is. */
export function accountOptionLabel(account: Account, locale: string): string {
  return `${account.name}, ${formatMoney(account.balanceMinor, account.currency, locale)}`;
}

/** Whether a transfer between these accounts needs an amount received: only between currencies. */
export function needsAmountReceived(from: Account | undefined, to: Account | undefined): boolean {
  return from !== undefined && to !== undefined && from.currency !== to.currency;
}

export function saveLabel(kind: RecordKind): string {
  return `Save ${kind}`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The first account whose opening balance is from this day or a later one (D2): a record must be
 * after it, or the money would count twice. For a transfer, the account it leaves is looked at first.
 */
export function openingDateConflict(date: string, accounts: (Account | undefined)[]): Account | undefined {
  if (!ISO_DATE.test(date)) return undefined;
  return accounts.find((account) => account !== undefined && date <= account.openingDate);
}

function amountFrom(text: string, account: Account | undefined, locale: string, emptyMessage: string): ParsedAmount | undefined {
  // Without the account there is no currency to read the text in. Its own field shows the error.
  if (!account) return undefined;
  // parseAmount's own message for an empty field is about an opening balance.
  if (text.trim() === '') return { ok: false, error: emptyMessage };
  return parseAmount(text, account.currency, locale);
}

// The API's field names, in the form's.
const formField: Record<string, RecordFormField> = {
  amountMinor: 'amount',
  accountId: 'accountId',
  toAccountId: 'toAccountId',
  toAmountMinor: 'toAmount',
  categoryId: 'categoryId',
  date: 'date',
  description: 'description',
};

/**
 * Checks the form the way the API will: the amounts are read in each account's currency, the shared
 * schema (the one the API uses) checks the rest with the same messages, and then the two rules that
 * need more than the form's values: a date after each account's opening date (D2) and no later than
 * a year from `today` (D21). `today` is the browser's date, as `latestRecordDate` wants.
 */
export function validateRecordForm(
  values: RecordFormValues,
  accounts: Account[],
  locale: string,
  today: string,
): { input: RecordInput } | { errors: RecordFormErrors } {
  const errors: RecordFormErrors = {};
  const from = accounts.find((account) => account.id === values.accountId);
  const to = values.kind === 'transfer' ? accounts.find((account) => account.id === values.toAccountId) : undefined;

  const amount = amountFrom(values.amount, from, locale, 'Enter an amount above zero');
  if (amount && !amount.ok) errors.amount = amount.error;

  const common = {
    date: values.date,
    accountId: values.accountId,
    // A stand-in that passes, when the text could not be read: its own error is already set.
    amountMinor: amount?.ok ? amount.minor : 1,
    description: values.description,
  };

  let candidate: unknown;
  if (values.kind === 'transfer') {
    let toAmountMinor: number | undefined;
    if (needsAmountReceived(from, to)) {
      const received = amountFrom(values.toAmount, to, locale, `Enter the amount received in ${to?.currency}`);
      if (received && !received.ok) errors.toAmount = received.error;
      toAmountMinor = received?.ok ? received.minor : 1;
    }
    candidate = {
      kind: 'transfer',
      ...common,
      toAccountId: values.toAccountId,
      ...(toAmountMinor === undefined ? {} : { toAmountMinor }),
    };
  } else {
    candidate = { kind: values.kind, ...common, categoryId: values.categoryId };
  }

  const result = recordInputSchema.safeParse(candidate);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = formField[String(issue.path[0])];
      if (field && errors[field] === undefined) errors[field] = issue.message;
    }
  }

  // Only a date that is a date: the schema's message is the better one for a half-typed year.
  if (errors.date === undefined && ISO_DATE.test(values.date)) {
    const conflict = openingDateConflict(values.date, [from, to]);
    if (conflict) {
      errors.date = `${conflict.name}'s opening balance is from ${formatDate(conflict.openingDate, locale)}. Choose a later date, or set an earlier opening date and that day's balance.`;
    } else if (values.date > latestRecordDate(today)) {
      errors.date = 'Choose a date within a year from today';
    }
  }

  if (Object.keys(errors).length > 0 || !result.success) {
    // An issue the form has no field for, which means the form and the schema disagree.
    return { errors: Object.keys(errors).length > 0 ? errors : { amount: 'Check the details and try again.' } };
  }
  return { input: result.data };
}

export interface RecordPreview {
  /** "Saved as €61.00", shown while typing so a separator read the other way round is seen early. */
  amount: string;
  /** The same for the amount received, between currencies. */
  toAmount: string;
  /** The person's own rate, as a decimal with four digits ("1.0764"), between currencies. */
  rate: string | null;
}

/** What the form shows under its amounts while someone types. Empty where the text is not an amount yet. */
export function previewRecordForm(values: RecordFormValues, accounts: Account[], locale: string): RecordPreview {
  const from = accounts.find((account) => account.id === values.accountId);
  const to = values.kind === 'transfer' ? accounts.find((account) => account.id === values.toAccountId) : undefined;
  const sent = from && values.amount.trim() !== '' ? parseAmount(values.amount, from.currency, locale) : undefined;
  const received =
    needsAmountReceived(from, to) && to && values.toAmount.trim() !== ''
      ? parseAmount(values.toAmount, to.currency, locale)
      : undefined;
  return {
    amount: from && sent?.ok ? `Saved as ${formatMoney(sent.minor, from.currency, locale)}` : '',
    toAmount: to && received?.ok ? `Saved as ${formatMoney(received.minor, to.currency, locale)}` : '',
    rate:
      from && to && sent?.ok && received?.ok
        ? personalRate(sent.minor, from.currency, received.minor, to.currency)
        : null,
  };
}

/**
 * What one unit of the first currency bought, in the second, from what actually left and arrived:
 * "1.0764" for €100.00 that became $107.64. Four decimals, rounded half up, from the integers with
 * BigInt, so no float is in it. For display only: nothing is saved from it. `null` when an amount
 * is not above zero, or the rate is too small for four decimals.
 */
export function personalRate(
  sentMinor: number,
  fromCurrency: string,
  receivedMinor: number,
  toCurrency: string,
): string | null {
  if (!(sentMinor > 0) || !(receivedMinor > 0)) return null;
  const numerator = BigInt(receivedMinor) * 10n ** BigInt(currencyMinorUnits(fromCurrency)) * 10_000n;
  const denominator = BigInt(sentMinor) * 10n ** BigInt(currencyMinorUnits(toCurrency));
  const scaled = (2n * numerator + denominator) / (2n * denominator);
  if (scaled === 0n) return null;
  const digits = scaled.toString().padStart(5, '0');
  return `${digits.slice(0, -4)}.${digits.slice(-4)}`;
}

/** The rate in the person's language: "1.0764" in English, "1,0764" in Dutch. */
export function formatRate(rate: string, locale: string): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(
    rate as `${number}`,
  );
}

// The record drawer is a set of search parameters on whatever page is open (D15). All of them start
// with `record`, so they never meet a page's own (`month`, `account`, `kind`).
const DRAWER_PARAMS = ['record', 'record-kind', 'record-account'] as const;

export type DrawerTarget =
  | { mode: 'new'; kind: RecordKind; accountId: string | null }
  | { mode: 'edit'; id: string };

/** The drawer the address asks for, or null when it asks for none. */
export function readDrawer(params: URLSearchParams): DrawerTarget | null {
  const record = params.get('record');
  if (!record) return null;
  if (record !== 'new') return { mode: 'edit', id: record };
  const kind = RECORD_KINDS.find((candidate) => candidate === params.get('record-kind')) ?? 'expense';
  return { mode: 'new', kind, accountId: params.get('record-account') || null };
}

/** The page's own parameters with the drawer's removed. They stay in the address. */
export function withoutDrawer(params: URLSearchParams): URLSearchParams {
  const rest = new URLSearchParams(params);
  for (const name of DRAWER_PARAMS) rest.delete(name);
  return rest;
}

/** The search string that opens the drawer over the current page: the page's own parameters, then the drawer's. */
export function drawerSearch(params: URLSearchParams, target: DrawerTarget): string {
  const next = withoutDrawer(params);
  if (target.mode === 'edit') {
    next.set('record', target.id);
  } else {
    next.set('record', 'new');
    if (target.kind !== 'expense') next.set('record-kind', target.kind);
    if (target.accountId) next.set('record-account', target.accountId);
  }
  return `?${next}`;
}

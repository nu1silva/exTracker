import {
  CURRENCY_MINOR_UNITS,
  createAccountInputSchema,
  type Account,
  type AccountType,
  type CreateAccountInput,
} from '@extracker/shared';
import { yesterdayIsoDate } from './dates.ts';
import { formatPlainAmount, parseAmount } from './money.ts';

/** What the add and edit form holds. Every value is text, as typed, except the type. */
export interface AccountFormValues {
  name: string;
  institution: string;
  type: AccountType;
  currency: string;
  amount: string;
  date: string;
}

export type AccountFormField = keyof AccountFormValues;
export type AccountFormErrors = Partial<Record<AccountFormField, string>>;

/** The order of the fields on the form, for finding the first one with an error. */
export const ACCOUNT_FORM_FIELDS: AccountFormField[] = ['name', 'institution', 'type', 'currency', 'amount', 'date'];

export function emptyAccountForm(baseCurrency: string, today: string): AccountFormValues {
  return { name: '', institution: '', type: 'checking', currency: baseCurrency, amount: '', date: today };
}

/**
 * What the drawer starts with: the account's own values when editing, and for a new account
 * yesterday as the opening date (D19), so today's records can be added at once.
 */
export function initialAccountForm(
  account: Account | undefined,
  user: { baseCurrency: string; locale: string },
  now: Date = new Date(),
): AccountFormValues {
  return account ? formFromAccount(account, user.locale) : emptyAccountForm(user.baseCurrency, yesterdayIsoDate(now));
}

export function formFromAccount(account: Account, locale: string): AccountFormValues {
  return {
    name: account.name,
    institution: account.institution ?? '',
    type: account.type,
    currency: account.currency,
    amount: formatPlainAmount(account.openingBalanceMinor, account.currency, locale),
    date: account.openingDate,
  };
}

// The API's field names, in the form's.
const formField: Record<string, AccountFormField> = {
  name: 'name',
  institution: 'institution',
  type: 'type',
  currency: 'currency',
  openingBalanceMinor: 'amount',
  openingDate: 'date',
};

/**
 * Checks the form with the shared schema, the one the API uses, so the form refuses what the API
 * would, with the same messages. The amount is read first: its text is not a number yet.
 */
export function validateAccountForm(
  values: AccountFormValues,
  locale: string,
): { input: CreateAccountInput } | { errors: AccountFormErrors } {
  const errors: AccountFormErrors = {};
  const amount = parseAmount(values.amount, values.currency, locale);
  if (!amount.ok) errors.amount = amount.error;

  const result = createAccountInputSchema.safeParse({
    name: values.name,
    institution: values.institution,
    type: values.type,
    currency: values.currency,
    openingBalanceMinor: amount.ok ? amount.minor : 0,
    openingDate: values.date,
  });
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = formField[String(issue.path[0])];
      if (field && errors[field] === undefined) errors[field] = issue.message;
    }
  }

  if (Object.keys(errors).length > 0 || !result.success) {
    // An issue the form has no field for, which means the form and the schema disagree.
    return { errors: Object.keys(errors).length > 0 ? errors : { name: 'Check the details and try again.' } };
  }
  return { input: result.data };
}

export interface CurrencyOption {
  code: string;
  label: string;
}

/**
 * Every currency in the shared table, labelled with its name in the user's language ("EUR · Euro").
 * The base currency comes first, because most accounts are in it. The code leads, so a person who
 * types "USD" on the list finds it.
 */
export function currencyOptions(baseCurrency: string, locale: string): CurrencyOption[] {
  const names = new Intl.DisplayNames([locale], { type: 'currency' });
  const nameOf = (code: string) => names.of(code) ?? code;
  const collator = new Intl.Collator(locale);
  const codes = Object.keys(CURRENCY_MINOR_UNITS)
    .filter((code) => code !== baseCurrency)
    .sort((a, b) => collator.compare(nameOf(a), nameOf(b)) || (a < b ? -1 : 1));
  if (baseCurrency in CURRENCY_MINOR_UNITS) codes.unshift(baseCurrency);
  return codes.map((code) => ({ code, label: `${code} · ${nameOf(code)}` }));
}

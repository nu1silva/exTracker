import { describe, expect, it } from 'vitest';
import { ACCOUNT_TYPES, CURRENCY_MINOR_UNITS, MAX_AMOUNT_MINOR, type Account } from '@extracker/shared';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { isAccountInUse, isNameTaken, isRecordsBeforeOpeningDate, messageForAccountError } from '../src/account-errors.ts';
import {
  currencyOptions,
  emptyAccountForm,
  formFromAccount,
  initialAccountForm,
  validateAccountForm,
  type AccountFormValues,
} from '../src/account-form.ts';
import { activeAccounts, archivedAccounts, groupAccounts, institutionNames, shareOfTotal } from '../src/account-groups.ts';
import { accountTypeLabel } from '../src/account-types.ts';

let nextId = 0;
function account(overrides: Partial<Account> = {}): Account {
  nextId += 1;
  return {
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    name: 'Account',
    institution: null,
    type: 'checking',
    currency: 'EUR',
    openingBalanceMinor: 0,
    openingDate: '2026-11-01',
    balanceMinor: 0,
    archived: false,
    ...overrides,
  };
}
const withBalance = (balanceMinor: number, overrides: Partial<Account> = {}) =>
  account({ openingBalanceMinor: balanceMinor, balanceMinor, ...overrides });

describe('groupAccounts', () => {
  it('puts "bunq", "Bunq" and " bunq " in one group, named after the first account’s spelling', () => {
    const groups = groupAccounts(
      [
        account({ name: 'Savings', institution: 'bunq' }),
        account({ name: 'Travel', institution: 'Bunq' }),
        account({ name: 'Joint', institution: ' bunq ' }),
      ],
      'en-IE',
    );

    expect(groups).toHaveLength(1);
    expect(groups[0]?.name).toBe('bunq');
    expect(groups[0]?.accounts.map((a) => a.name)).toEqual(['Joint', 'Savings', 'Travel']);
  });

  it('sorts the groups and the accounts by name, ignoring case', () => {
    const groups = groupAccounts(
      [
        account({ name: 'b', institution: 'Wise' }),
        account({ name: 'A', institution: 'wise' }),
        account({ name: 'x', institution: 'ING' }),
        account({ name: 'y', institution: 'bunq' }),
      ],
      'en-IE',
    );

    expect(groups.map((g) => g.name)).toEqual(['bunq', 'ING', 'Wise']);
    expect(groups[2]?.accounts.map((a) => a.name)).toEqual(['A', 'b']);
  });

  it('puts accounts with no institution last, under "Other", even when other names sort after it', () => {
    const groups = groupAccounts(
      [
        account({ name: 'Cash', institution: null }),
        account({ name: 'Wallet', institution: '   ' }),
        account({ name: 'Zed', institution: 'Zed Bank' }),
      ],
      'en-IE',
    );

    expect(groups.map((g) => g.name)).toEqual(['Zed Bank', 'Other']);
    expect(groups[1]?.institution).toBeNull();
    expect(groups[1]?.accounts.map((a) => a.name)).toEqual(['Cash', 'Wallet']);
  });

  it('keeps an institution called "Other" apart from accounts with none', () => {
    const groups = groupAccounts([account({ institution: 'Other' }), account({ institution: null })], 'en-IE');

    expect(groups.map((g) => g.institution)).toEqual(['Other', null]);
  });

  it('adds up a group only when it has several accounts in one currency', () => {
    const groups = groupAccounts(
      [
        withBalance(100000, { name: 'a', institution: 'ING' }),
        withBalance(50000, { name: 'b', institution: 'ING' }),
        withBalance(100, { name: 'c', institution: 'Mixed' }),
        withBalance(200, { name: 'd', institution: 'Mixed', currency: 'USD' }),
        withBalance(300, { name: 'e', institution: 'Single' }),
      ],
      'en-IE',
    );
    const byName = Object.fromEntries(groups.map((g) => [g.name, g.total]));

    expect(byName.ING).toEqual({ currency: 'EUR', balanceMinor: 150000 });
    expect(byName.Mixed).toBeUndefined();
    expect(byName.Single).toBeUndefined();
  });

  it('is empty without accounts', () => {
    expect(groupAccounts([], 'en-IE')).toEqual([]);
  });

  it('does not change the list it is given', () => {
    const list = [account({ name: 'b' }), account({ name: 'a' })];
    groupAccounts(list, 'en-IE');
    expect(list.map((a) => a.name)).toEqual(['b', 'a']);
  });
});

describe('activeAccounts and archivedAccounts', () => {
  it('split the list, the archived ones by name in the locale', () => {
    const ing = account({ name: 'ING' });
    const zeta = account({ name: 'Zeta', archived: true });
    const oslo = account({ name: 'Östen', archived: true });
    const old = account({ name: 'Oscar', archived: true });

    expect(activeAccounts([zeta, ing, oslo])).toEqual([ing]);
    expect(archivedAccounts([zeta, ing, oslo, old], 'sv-SE').map((a) => a.name)).toEqual(['Oscar', 'Zeta', 'Östen']);
    expect(archivedAccounts([zeta, ing, oslo, old], 'en-IE').map((a) => a.name)).toEqual(['Oscar', 'Östen', 'Zeta']);
  });

  it('give empty lists when there is nothing to split', () => {
    expect(activeAccounts([])).toEqual([]);
    expect(archivedAccounts([account()], 'en-IE')).toEqual([]);
  });
});

describe('institutionNames', () => {
  it('lists each institution once, as the first account spells it, and never "Other"', () => {
    const names = institutionNames(
      [account({ institution: 'bunq' }), account({ institution: 'Bunq' }), account({ institution: 'ING' }), account()],
      'en-IE',
    );

    expect(names).toEqual(['bunq', 'ING']);
  });
});

describe('shareOfTotal', () => {
  const totals = [{ currency: 'EUR', balanceMinor: 222550 }];

  it('gives a whole percent of the one total', () => {
    expect(shareOfTotal(withBalance(214000), totals)).toBe(96);
    expect(shareOfTotal(withBalance(8550), totals)).toBe(4);
    expect(shareOfTotal(withBalance(0), totals)).toBe(0);
  });

  it('gives nothing when there are several currencies, since the shares would mean nothing', () => {
    expect(shareOfTotal(withBalance(214000), [...totals, { currency: 'USD', balanceMinor: 31000 }])).toBeUndefined();
  });

  it('gives nothing without totals, or when the total is not above zero', () => {
    expect(shareOfTotal(withBalance(1), [])).toBeUndefined();
    expect(shareOfTotal(withBalance(0), [{ currency: 'EUR', balanceMinor: 0 }])).toBeUndefined();
    expect(shareOfTotal(withBalance(1), [{ currency: 'EUR', balanceMinor: -5 }])).toBeUndefined();
  });

  it('gives an overdrawn account no share', () => {
    expect(shareOfTotal(withBalance(-500), totals)).toBeUndefined();
  });
});

describe('accountTypeLabel', () => {
  it('has a label for every type', () => {
    expect(ACCOUNT_TYPES.map(accountTypeLabel)).toEqual(['Checking', 'Savings', 'Wallet', 'Cash', 'Other']);
  });
});

describe('messageForAccountError', () => {
  const apiError = (status: number, code: string) => new ApiRequestError(status, { code, message: 'machine words' });

  it.each([
    [
      'ACCOUNT_NAME_TAKEN',
      409,
      'You already have an account with that name. An archived account may have it: rename that one, or restore it.',
    ],
    ['NOT_FOUND', 404, 'This account no longer exists.'],
    ['INVALID_INPUT', 400, 'Some of the details are not valid. Check them and try again.'],
    ['RECORDS_BEFORE_OPENING_DATE', 409, 'This account has records on or before that date. Choose an earlier date.'],
    [
      'ACCOUNT_HAS_RECORDS',
      409,
      'This account has records, so it cannot be deleted. Archive it instead: it keeps its records and leaves the record form.',
    ],
    [
      'ACCOUNT_NOT_EMPTY',
      409,
      "This account's balance is not zero. Transfer what is left to another account, or record how it was spent, then archive it.",
    ],
    ['ACCOUNT_ARCHIVED', 409, 'This account is archived. Restore it to change its opening balance or date.'],
  ])('says what %s means', (code, status, message) => {
    expect(messageForAccountError(apiError(status, code))).toBe(message);
  });

  it('uses the sign-in message for a wrong origin', () => {
    expect(messageForAccountError(apiError(403, 'INVALID_ORIGIN'))).toMatch(/only accepts sign-ins from the address/);
  });

  it('falls back to a plain sentence for an unknown code, or none, and never shows the API’s words', () => {
    expect(messageForAccountError(apiError(500, 'INTERNAL_SERVER_ERROR'))).toBe('Something went wrong. Try again.');
    expect(messageForAccountError(new ApiRequestError(502, undefined))).toBe('Something went wrong. Try again.');
    expect(messageForAccountError(new Error('boom'))).toBe('Something went wrong. Try again.');
  });

  it('says so when the session ended, and when the network is down', () => {
    expect(messageForAccountError(new UnauthorizedError())).toBe('Your session has ended. Sign in again.');
    expect(messageForAccountError(new TypeError('Failed to fetch'))).toMatch(/Cannot reach exTracker/);
  });

  it('knows a taken name', () => {
    expect(isNameTaken(apiError(409, 'ACCOUNT_NAME_TAKEN'))).toBe(true);
    expect(isNameTaken(apiError(409, 'OTHER'))).toBe(false);
    expect(isNameTaken(new Error('x'))).toBe(false);
  });

  it('knows an opening date that records forbid, and an account that records use', () => {
    expect(isRecordsBeforeOpeningDate(apiError(409, 'RECORDS_BEFORE_OPENING_DATE'))).toBe(true);
    expect(isRecordsBeforeOpeningDate(apiError(409, 'ACCOUNT_HAS_RECORDS'))).toBe(false);
    expect(isAccountInUse(apiError(409, 'ACCOUNT_HAS_RECORDS'))).toBe(true);
    expect(isAccountInUse(apiError(409, 'ACCOUNT_NAME_TAKEN'))).toBe(false);
    expect(isAccountInUse(new Error('x'))).toBe(false);
  });
});

describe('initialAccountForm', () => {
  const user = { baseCurrency: 'EUR', locale: 'en-IE' };

  it('offers yesterday as the opening date of a new account, so records can start today', () => {
    expect(initialAccountForm(undefined, user, new Date(2026, 11, 15, 12)).date).toBe('2026-12-14');
    expect(initialAccountForm(undefined, user, new Date(2026, 11, 1, 12)).date).toBe('2026-11-30');
  });

  it('starts a new account in the base currency, with nothing typed', () => {
    expect(initialAccountForm(undefined, user, new Date(2026, 11, 15))).toMatchObject({ name: '', currency: 'EUR', amount: '' });
  });

  it('keeps the account’s own date when editing, whatever today is', () => {
    const saved = account({ openingDate: '2026-11-01', openingBalanceMinor: 214000 });

    expect(initialAccountForm(saved, user, new Date(2026, 11, 15))).toEqual(formFromAccount(saved, 'en-IE'));
    expect(initialAccountForm(saved, user, new Date(2026, 11, 15)).date).toBe('2026-11-01');
  });
});

describe('validateAccountForm', () => {
  const values: AccountFormValues = {
    name: '  ING Checking ',
    institution: 'ING',
    type: 'checking',
    currency: 'EUR',
    amount: '2.140,00',
    date: '2026-11-01',
  };

  it('gives what the API takes, with the name trimmed and the amount in minor units', () => {
    expect(validateAccountForm(values, 'en-IE')).toEqual({
      input: {
        name: 'ING Checking',
        institution: 'ING',
        type: 'checking',
        currency: 'EUR',
        openingBalanceMinor: 214000,
        openingDate: '2026-11-01',
      },
    });
  });

  it('turns an empty institution into null, and reads a negative balance', () => {
    expect(validateAccountForm({ ...values, institution: '  ', amount: '-12,5' }, 'en-IE')).toMatchObject({
      input: { institution: null, openingBalanceMinor: -1250 },
    });
  });

  it('reads the amount in the currency’s minor units and the locale', () => {
    expect(validateAccountForm({ ...values, currency: 'JPY', amount: '1,234' }, 'en-IE')).toMatchObject({
      input: { openingBalanceMinor: 1234 },
    });
    expect(validateAccountForm({ ...values, amount: '12.345' }, 'nl-NL')).toMatchObject({
      input: { openingBalanceMinor: 1234500 },
    });
  });

  it.each([
    ['an empty name', { name: '' }, 'name', 'Enter a name'],
    ['a name of spaces', { name: '   ' }, 'name', 'Enter a name'],
    ['a name of 101 characters', { name: 'x'.repeat(101) }, 'name', 'Use at most 100 characters'],
    ['a name with a NUL character', { name: 'a\u0000b' }, 'name', 'Remove the null character'],
    ['an institution of 101 characters', { institution: 'x'.repeat(101) }, 'institution', 'Use at most 100 characters'],
    ['text for an amount', { amount: 'abc' }, 'amount', 'Enter an amount, such as 2140.50'],
    ['an empty amount', { amount: '' }, 'amount', 'Enter an amount. Use 0 for an account with nothing in it.'],
    ['too many decimals', { amount: '1.234' }, 'amount', 'Use at most 2 decimals for EUR'],
    ['an amount above the limit', { amount: `${MAX_AMOUNT_MINOR}` }, 'amount', 'That amount is too large'],
    ['no date', { date: '' }, 'date', 'Enter a valid date'],
    ['a date that does not exist', { date: '2026-02-30' }, 'date', 'Enter a valid date'],
    ['the year 0', { date: '0000-01-01' }, 'date', 'Enter a valid date'],
  ] as const)('refuses %s, with the shared message under its own field', (_label, change, field, message) => {
    const result = validateAccountForm({ ...values, ...change }, 'en-IE');

    expect(result).toEqual({ errors: { [field]: message } });
  });

  it('shows one message per field, the first the schema gives, when a field breaks two rules', () => {
    // Too long, and with a NUL character: the schema reports both, in this order.
    const result = validateAccountForm({ ...values, name: `${'x'.repeat(100)}\u0000` }, 'en-IE');

    expect(result).toEqual({ errors: { name: 'Use at most 100 characters' } });
  });

  it('reports every field that is wrong at once', () => {
    const result = validateAccountForm({ ...values, name: '', amount: 'x', date: '' }, 'en-IE');

    expect(result).toEqual({
      errors: {
        name: 'Enter a name',
        amount: 'Enter an amount, such as 2140.50',
        date: 'Enter a valid date',
      },
    });
  });

  it('shows a year that is still being typed, which the date field passes through, as valid', () => {
    // The form shows "27 Nov 0026" before it saves, so a typo is seen.
    expect(validateAccountForm({ ...values, date: '0026-11-27' }, 'en-IE')).toMatchObject({
      input: { openingDate: '0026-11-27' },
    });
  });
});

describe('the form for an account', () => {
  it('starts empty with the base currency, checking and today', () => {
    expect(emptyAccountForm('USD', '2026-11-25')).toEqual({
      name: '',
      institution: '',
      type: 'checking',
      currency: 'USD',
      amount: '',
      date: '2026-11-25',
    });
  });

  it.each(['en-IE', 'nl-NL', 'de-DE', 'fr-FR'])(
    'gives back the same account when it is saved without a change, in %s',
    (locale) => {
      const saved = withBalance(-214050, {
        name: 'ING Checking',
        institution: 'ING',
        type: 'savings',
        currency: 'EUR',
        openingDate: '2024-02-29',
      });

      const result = validateAccountForm(formFromAccount(saved, locale), locale);

      expect(result).toEqual({
        input: {
          name: 'ING Checking',
          institution: 'ING',
          type: 'savings',
          currency: 'EUR',
          openingBalanceMinor: -214050,
          openingDate: '2024-02-29',
        },
      });
    },
  );

  it('shows no institution as an empty field', () => {
    expect(formFromAccount(account({ institution: null }), 'en-IE').institution).toBe('');
  });
});

describe('currencyOptions', () => {
  it('lists every currency in the shared table, once', () => {
    const options = currencyOptions('EUR', 'en-IE');

    expect(options).toHaveLength(Object.keys(CURRENCY_MINOR_UNITS).length);
    expect(new Set(options.map((o) => o.code)).size).toBe(options.length);
  });

  it('puts the base currency first, and labels each with its name, the code leading', () => {
    expect(currencyOptions('EUR', 'en-IE')[0]).toEqual({ code: 'EUR', label: 'EUR · Euro' });
    expect(currencyOptions('USD', 'en-IE')[0]?.code).toBe('USD');
    expect(currencyOptions('EUR', 'en-IE').find((o) => o.code === 'JPY')?.label).toBe('JPY · Japanese Yen');
  });

  it('sorts the rest by name in the user’s language', () => {
    const names = currencyOptions('EUR', 'en-IE')
      .slice(1)
      .map((o) => o.label.split(' · ')[1] ?? '');
    const sorted = [...names].sort(new Intl.Collator('en-IE').compare);

    expect(names).toEqual(sorted);
  });

  it('names the currencies in the locale', () => {
    expect(currencyOptions('EUR', 'nl-NL')[0]?.label).toBe('EUR · Euro');
    expect(currencyOptions('EUR', 'nl-NL').find((o) => o.code === 'USD')?.label).toBe('USD · Amerikaanse dollar');
  });
});

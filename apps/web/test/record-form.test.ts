import { describe, expect, it } from 'vitest';
import { latestRecordDate, type Account, type Category, type MoneyRecord } from '@extracker/shared';
import {
  accountOptionLabel,
  archivedAccountOf,
  categoryOptions,
  changeField,
  changeKind,
  drawerSearch,
  emptyRecordForm,
  formFromRecord,
  formatRate,
  isFrozen,
  needsAmountReceived,
  openingDateConflict,
  personalRate,
  previewRecordForm,
  readDrawer,
  saveLabel,
  sortedAccounts,
  validateRecordForm,
  withoutDrawer,
  type RecordFormValues,
} from '../src/record-form.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function account(n: number, overrides: Partial<Account>): Account {
  return {
    id: id(n),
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

const ing = account(1, { name: 'ING Checking', balanceMinor: 348615 });
const cash = account(2, { name: 'Cash', type: 'cash', balanceMinor: 9500 });
const wise = account(3, { name: 'Wise USD', type: 'wallet', currency: 'USD', balanceMinor: 84240, openingDate: '2026-11-10' });
const yen = account(4, { name: 'Tokyo JPY', currency: 'JPY', balanceMinor: 200000 });
const dinar = account(5, { name: 'Bahrain BHD', currency: 'BHD', balanceMinor: 50000 });
const accounts = [ing, cash, wise, yen, dinar];

function category(n: number, overrides: Partial<Category>): Category {
  return { id: id(100 + n), parentId: null, name: 'Category', kind: 'expense', color: 'orange', archived: false, ...overrides };
}
const food = category(1, { name: 'Food' });
const groceries = category(2, { name: 'Groceries', parentId: food.id, color: null });
const restaurants = category(3, { name: 'Restaurants', parentId: food.id, color: null });
const bill = category(4, { name: 'Credit card bill', color: 'slate' });
const shopping = category(5, { name: 'Shopping', color: 'green' });
const otherShopping = category(6, { name: 'Other', parentId: shopping.id, color: null });
const otherFood = category(7, { name: 'Other', parentId: food.id, color: null });
const salary = category(8, { name: 'Salary', kind: 'income', color: null });
const categories = [otherShopping, groceries, salary, bill, food, shopping, restaurants, otherFood];

const today = '2026-11-25';
const base: RecordFormValues = {
  kind: 'expense',
  amount: '61.00',
  accountId: ing.id,
  toAccountId: '',
  toAmount: '',
  categoryId: groceries.id,
  date: '2026-11-24',
  description: '',
};
const check = (values: Partial<RecordFormValues>, locale = 'en-IE') =>
  validateRecordForm({ ...base, ...values }, accounts, locale, today);
const errorsOf = (values: Partial<RecordFormValues>, locale = 'en-IE') => {
  const result = check(values, locale);
  if (!('errors' in result)) throw new Error('expected errors');
  return result.errors;
};
const inputOf = (values: Partial<RecordFormValues>, locale = 'en-IE') => {
  const result = check(values, locale);
  if (!('input' in result)) throw new Error(`expected an input, got ${JSON.stringify(result.errors)}`);
  return result.input;
};

describe('emptyRecordForm', () => {
  const options = { accounts, locale: 'en-IE', today };

  it('is an expense dated today, on the first account by name', () => {
    expect(emptyRecordForm(options)).toEqual({
      kind: 'expense',
      amount: '',
      accountId: dinar.id, // "Bahrain BHD" sorts first
      toAccountId: '',
      toAmount: '',
      categoryId: '',
      date: today,
      description: '',
    });
  });

  it('takes the kind and the account from the address (D20)', () => {
    const values = emptyRecordForm({ ...options, kind: 'transfer', accountId: wise.id });
    expect(values.kind).toBe('transfer');
    expect(values.accountId).toBe(wise.id);
  });

  it('falls back to the first account for one that is not in the list', () => {
    expect(emptyRecordForm({ ...options, accountId: id(999) }).accountId).toBe(dinar.id);
  });

  it('has no account when there are none', () => {
    expect(emptyRecordForm({ ...options, accounts: [] }).accountId).toBe('');
  });

  it('chooses among active accounts only, so an archived one in the address gives the first active one', () => {
    const closed = { ...dinar, archived: true };
    const withClosed = [ing, cash, wise, yen, closed];

    expect(emptyRecordForm({ ...options, accounts: withClosed }).accountId).toBe(cash.id);
    expect(emptyRecordForm({ ...options, accounts: withClosed, accountId: closed.id }).accountId).toBe(cash.id);
    expect(emptyRecordForm({ ...options, accounts: [closed] }).accountId).toBe('');
  });
});

describe('isFrozen (D5)', () => {
  const closed = { ...cash, archived: true };
  const list = [ing, closed, wise];
  const record = (overrides: Partial<MoneyRecord>): MoneyRecord => ({
    id: id(500),
    kind: 'expense',
    date: '2026-11-24',
    description: null,
    accountId: ing.id,
    amountMinor: 100,
    categoryId: groceries.id,
    toAccountId: null,
    toAmountMinor: null,
    ...overrides,
  });

  it('is true for a record on an archived account, on either side of a transfer', () => {
    expect(isFrozen(record({ accountId: closed.id }), list)).toBe(true);
    expect(isFrozen(record({ kind: 'transfer', categoryId: null, toAccountId: closed.id, toAmountMinor: 100 }), list)).toBe(true);
    expect(isFrozen(record({ kind: 'transfer', accountId: closed.id, categoryId: null, toAccountId: ing.id, toAmountMinor: 100 }), list)).toBe(true);
    expect(archivedAccountOf(record({ accountId: closed.id }), list)).toBe(closed);
  });

  it('is false for a record on active accounts, and for an account that is not in the list', () => {
    expect(isFrozen(record({}), list)).toBe(false);
    expect(isFrozen(record({ kind: 'transfer', categoryId: null, toAccountId: wise.id, toAmountMinor: 100 }), list)).toBe(false);
    expect(isFrozen(record({ accountId: id(999) }), list)).toBe(false);
    expect(archivedAccountOf(record({}), list)).toBeUndefined();
  });
});

describe('sortedAccounts', () => {
  it('sorts by name in the language, without changing the list it was given', () => {
    const list = [ing, cash];
    expect(sortedAccounts(list, 'en-IE').map((a) => a.name)).toEqual(['Cash', 'ING Checking']);
    expect(list).toEqual([ing, cash]);
  });
});

describe('changing the kind', () => {
  const filled: RecordFormValues = { ...base, description: 'Albert Heijn' };

  it('keeps the amount, the date and the description', () => {
    for (const kind of ['income', 'transfer', 'refund'] as const) {
      expect(changeKind(filled, kind)).toMatchObject({ amount: '61.00', date: '2026-11-24', description: 'Albert Heijn' });
    }
  });

  it('keeps the category between an expense and a refund, which use the same ones', () => {
    expect(changeKind(filled, 'refund').categoryId).toBe(groceries.id);
    expect(changeKind(changeKind(filled, 'refund'), 'expense').categoryId).toBe(groceries.id);
  });

  it('clears the category on a switch to income or to a transfer', () => {
    expect(changeKind(filled, 'income').categoryId).toBe('');
    expect(changeKind(filled, 'transfer').categoryId).toBe('');
    expect(changeKind({ ...filled, kind: 'income', categoryId: salary.id }, 'expense').categoryId).toBe('');
  });
});

describe('changing a field', () => {
  it('sets it', () => {
    expect(changeField(base, 'amount', '12').amount).toBe('12');
  });

  it('clears the second account when the first becomes the same account', () => {
    const transfer = { ...base, kind: 'transfer' as const, toAccountId: cash.id };
    expect(changeField(transfer, 'accountId', cash.id).toAccountId).toBe('');
    expect(changeField(transfer, 'accountId', wise.id).toAccountId).toBe(cash.id);
  });
});

describe('categoryOptions', () => {
  it('lists the expense categories in tree order, each subcategory with its parent (D16)', () => {
    expect(categoryOptions(categories, 'expense', 'en-IE').map((option) => option.label)).toEqual([
      'Credit card bill',
      'Food',
      'Food › Groceries',
      'Food › Other',
      'Food › Restaurants',
      'Shopping',
      'Shopping › Other',
    ]);
  });

  it('keeps two subcategories with one name apart by their parent', () => {
    const options = categoryOptions(categories, 'expense', 'en-IE');
    expect(options.filter((option) => option.label.endsWith('Other')).map((option) => option.id)).toEqual([
      otherFood.id,
      otherShopping.id,
    ]);
  });

  it('gives a refund the expense categories, income the income ones, and a transfer none', () => {
    expect(categoryOptions(categories, 'refund', 'en-IE')).toEqual(categoryOptions(categories, 'expense', 'en-IE'));
    expect(categoryOptions(categories, 'income', 'en-IE').map((option) => option.label)).toEqual(['Salary']);
    expect(categoryOptions(categories, 'transfer', 'en-IE')).toEqual([]);
  });

  it('is empty without categories of the kind', () => {
    expect(categoryOptions([salary], 'expense', 'en-IE')).toEqual([]);
  });

  it('leaves out what is archived in effect: an archived category with its subcategories, an archived subcategory (D9)', () => {
    const list = [...categories.filter((c) => c !== food && c !== otherShopping), { ...food, archived: true }, { ...otherShopping, archived: true }];
    expect(categoryOptions(list, 'expense', 'en-IE').map((option) => option.label)).toEqual(['Credit card bill', 'Shopping']);
  });

  it('keeps the record’s own category in its place, labelled archived, and only for its kind', () => {
    const list = [...categories.filter((c) => c !== food), { ...food, archived: true }];
    expect(categoryOptions(list, 'expense', 'en-IE', groceries.id)).toEqual([
      { id: bill.id, label: 'Credit card bill' },
      { id: groceries.id, label: 'Food › Groceries (archived)' },
      { id: shopping.id, label: 'Shopping' },
      { id: otherShopping.id, label: 'Shopping › Other' },
    ]);
    expect(categoryOptions(list, 'income', 'en-IE', groceries.id).map((option) => option.id)).toEqual([salary.id]);
    // An active category is not labelled, whatever keep says.
    expect(categoryOptions(categories, 'expense', 'en-IE', food.id)).toEqual(categoryOptions(categories, 'expense', 'en-IE'));
  });
});

describe('accountOptionLabel and saveLabel', () => {
  it('writes the name and the balance', () => {
    expect(accountOptionLabel(ing, 'en-IE')).toBe('ING Checking, €3,486.15');
    expect(accountOptionLabel(wise, 'en-US')).toBe('Wise USD, $842.40');
    expect(accountOptionLabel(wise, 'en-IE')).toBe('Wise USD, US$842.40');
  });

  it('names the kind on the Save button', () => {
    expect(saveLabel('expense')).toBe('Save expense');
    expect(saveLabel('transfer')).toBe('Save transfer');
  });
});

describe('needsAmountReceived', () => {
  it('is true only between two currencies', () => {
    expect(needsAmountReceived(ing, wise)).toBe(true);
    expect(needsAmountReceived(ing, cash)).toBe(false);
    expect(needsAmountReceived(ing, undefined)).toBe(false);
  });
});

describe('validateRecordForm: expense, income and refund', () => {
  it('turns an expense into the API body, with the description trimmed and empty as null', () => {
    expect(inputOf({})).toEqual({
      kind: 'expense',
      date: '2026-11-24',
      accountId: ing.id,
      amountMinor: 6100,
      description: null,
      categoryId: groceries.id,
    });
    expect(inputOf({ description: '  Albert Heijn  ' })).toMatchObject({ description: 'Albert Heijn' });
  });

  it('accepts income with an income category, and a refund', () => {
    expect(inputOf({ kind: 'income', categoryId: salary.id, amount: '2500' })).toMatchObject({
      kind: 'income',
      amountMinor: 250000,
      categoryId: salary.id,
    });
    expect(inputOf({ kind: 'refund', amount: '19.95' })).toMatchObject({ kind: 'refund', amountMinor: 1995 });
  });

  it('does not send the second account or the amount received', () => {
    const input = inputOf({ toAccountId: cash.id, toAmount: '5' });
    expect(input).not.toHaveProperty('toAccountId');
    expect(input).not.toHaveProperty('toAmountMinor');
  });

  it.each(['', '   ', '0', '0.00', '-5', '−5'])('refuses the amount %j, above zero is needed', (amount) => {
    expect(errorsOf({ amount })).toEqual({ amount: 'Enter an amount above zero' });
  });

  it('refuses text that is not an amount, with the amount parser’s message', () => {
    expect(errorsOf({ amount: 'abc' }).amount).toMatch(/^Enter an amount, such as /);
    expect(inputOf({ amount: '99999999999.99' })).toMatchObject({ amountMinor: 9_999_999_999_999 });
    expect(errorsOf({ amount: '100000000000.00' }).amount).toBe('That amount is too large');
  });

  it('asks for a category and for an account', () => {
    expect(errorsOf({ categoryId: '' })).toEqual({ categoryId: 'Choose a category' });
    expect(errorsOf({ accountId: '' })).toEqual({ accountId: 'Choose an account' });
  });

  it('puts every error on its own field', () => {
    expect(errorsOf({ amount: '', categoryId: '', date: '' })).toEqual({
      amount: 'Enter an amount above zero',
      categoryId: 'Choose a category',
      date: 'Enter a valid date',
    });
  });

  it('refuses a description over 200 characters', () => {
    expect(errorsOf({ description: 'x'.repeat(201) })).toEqual({ description: 'Use at most 200 characters' });
    expect(inputOf({ description: 'x'.repeat(200) })).toBeDefined();
  });

  it.each(['', '2026-02-30', '0000-01-01', '2026-1-5'])('refuses the date %j as not a date', (date) => {
    expect(errorsOf({ date })).toEqual({ date: 'Enter a valid date' });
  });
});

describe('validateRecordForm: amounts in each currency and locale', () => {
  it('reads the amount in the chosen account’s currency: JPY has no decimals', () => {
    expect(inputOf({ accountId: yen.id, amount: '1500' })).toMatchObject({ amountMinor: 1500 });
    expect(errorsOf({ accountId: yen.id, amount: '1500.5' })).toEqual({ amount: 'JPY has no decimals' });
  });

  it('reads BHD with three decimals', () => {
    expect(inputOf({ accountId: dinar.id, amount: '1.234' })).toMatchObject({ amountMinor: 1234 });
    expect(errorsOf({ accountId: dinar.id, amount: '1.2345' })).toEqual({ amount: 'Use at most 3 decimals for BHD' });
  });

  it('reads the decimal mark of a keypad of either kind', () => {
    expect(inputOf({ amount: '61,50' }, 'nl-NL')).toMatchObject({ amountMinor: 6150 });
    expect(inputOf({ amount: '1.234,50' }, 'nl-NL')).toMatchObject({ amountMinor: 123450 });
    expect(inputOf({ amount: '61.50' }, 'nl-NL')).toMatchObject({ amountMinor: 6150 });
  });

  it('follows the account when it changes: the same text can be right for one currency and not another', () => {
    expect(inputOf({ amount: '12.34' })).toMatchObject({ amountMinor: 1234 });
    expect(errorsOf({ accountId: yen.id, amount: '12.34' }).amount).toBe('JPY has no decimals');
  });
});

describe('validateRecordForm: transfers', () => {
  const transfer = { kind: 'transfer' as const, categoryId: '', toAccountId: cash.id };

  it('between accounts in one currency sends no amount received: it arrives as sent', () => {
    expect(inputOf(transfer)).toEqual({
      kind: 'transfer',
      date: '2026-11-24',
      accountId: ing.id,
      amountMinor: 6100,
      description: null,
      toAccountId: cash.id,
    });
  });

  it('ignores a leftover amount received between accounts in one currency', () => {
    expect(inputOf({ ...transfer, toAmount: 'rubbish' })).not.toHaveProperty('toAmountMinor');
  });

  it('between currencies needs the amount received, read in the second account’s currency', () => {
    expect(inputOf({ ...transfer, toAccountId: wise.id, toAmount: '65.66' })).toMatchObject({
      accountId: ing.id,
      amountMinor: 6100,
      toAccountId: wise.id,
      toAmountMinor: 6566,
    });
    expect(inputOf({ ...transfer, toAccountId: yen.id, toAmount: '9500' })).toMatchObject({ toAmountMinor: 9500 });
    expect(errorsOf({ ...transfer, toAccountId: yen.id, toAmount: '9500.5' })).toEqual({ toAmount: 'JPY has no decimals' });
  });

  it('asks for the amount received between currencies, naming the currency', () => {
    expect(errorsOf({ ...transfer, toAccountId: wise.id, toAmount: '' })).toEqual({
      toAmount: 'Enter the amount received in USD',
    });
    expect(errorsOf({ ...transfer, toAccountId: wise.id, toAmount: '0' })).toEqual({
      toAmount: 'Enter an amount above zero',
    });
  });

  it('asks for the second account', () => {
    expect(errorsOf({ ...transfer, toAccountId: '' })).toEqual({ toAccountId: 'Choose an account' });
  });

  it('refuses the same account on both sides', () => {
    expect(errorsOf({ ...transfer, toAccountId: ing.id })).toEqual({ toAccountId: 'Choose two different accounts' });
  });
});

describe('validateRecordForm: the opening date (D2)', () => {
  const conflict = (date: string, over: Partial<RecordFormValues> = {}) => errorsOf({ date, ...over }).date;

  it('refuses a date on or before the account’s, naming the account and the date', () => {
    const message =
      "ING Checking's opening balance is from 1 Nov 2026. Choose a later date, or set an earlier opening date and that day's balance.";
    expect(conflict('2026-11-01')).toBe(message);
    expect(conflict('2026-10-31')).toBe(message);
    expect(conflict('2026-01-01')).toBe(message);
  });

  it('accepts the day after', () => {
    expect(inputOf({ date: '2026-11-02' })).toMatchObject({ date: '2026-11-02' });
  });

  it('writes the date in the person’s language', () => {
    expect(conflict('2026-11-01', {})).toContain('1 Nov 2026');
    expect(errorsOf({ date: '2026-11-01' }, 'en-US').date).toContain('Nov 1, 2026');
  });

  it('checks both accounts of a transfer, the first one first', () => {
    const transfer = { kind: 'transfer' as const, categoryId: '', toAccountId: wise.id, toAmount: '5' };
    // Wise opens on 10 Nov, ING on 1 Nov: a record on 5 Nov is after ING's and not after Wise's.
    expect(conflict('2026-11-05', transfer)).toContain("Wise USD's opening balance is from 10 Nov 2026");
    expect(conflict('2026-11-10', transfer)).toContain("Wise USD's");
    expect(inputOf({ ...transfer, date: '2026-11-11' })).toMatchObject({ date: '2026-11-11' });
    // From Wise to ING, both fail on 5 Nov and the first side is named.
    expect(conflict('2026-11-05', { ...transfer, accountId: wise.id, toAccountId: ing.id })).toContain("Wise USD's");
    expect(conflict('2026-10-01', transfer)).toContain("ING Checking's");
  });

  it('finds the account to link to', () => {
    expect(openingDateConflict('2026-11-05', [ing, wise])).toBe(wise);
    expect(openingDateConflict('2026-11-11', [ing, wise])).toBeUndefined();
    expect(openingDateConflict('2026-1', [ing, wise])).toBeUndefined();
    expect(openingDateConflict('2026-11-05', [undefined, undefined])).toBeUndefined();
  });
});

describe('validateRecordForm: the latest date (D21)', () => {
  it('accepts a date a year from today and refuses the day after', () => {
    const latest = latestRecordDate(today);
    expect(latest).toBe('2027-11-25');
    expect(inputOf({ date: latest })).toMatchObject({ date: latest });
    expect(errorsOf({ date: '2027-11-26' })).toEqual({ date: 'Choose a date within a year from today' });
  });

  it('refuses a year typed wrong', () => {
    expect(errorsOf({ date: '2062-11-24' }).date).toBe('Choose a date within a year from today');
  });

  it('uses the date it is given, not the clock', () => {
    const result = validateRecordForm(base, accounts, 'en-IE', '2025-01-01');
    expect(result).toEqual({ errors: { date: 'Choose a date within a year from today' } });
  });
});

describe('formFromRecord', () => {
  const expense: MoneyRecord = {
    id: id(500),
    kind: 'expense',
    date: '2026-11-24',
    description: 'Albert Heijn',
    accountId: ing.id,
    amountMinor: 6150,
    categoryId: groceries.id,
    toAccountId: null,
    toAmountMinor: null,
  };
  const crossCurrency: MoneyRecord = {
    id: id(501),
    kind: 'transfer',
    date: '2026-11-24',
    description: null,
    accountId: ing.id,
    amountMinor: 10000,
    categoryId: null,
    toAccountId: wise.id,
    toAmountMinor: 10764,
  };
  const yenExpense: MoneyRecord = { ...expense, id: id(502), accountId: yen.id, amountMinor: 1500, description: null };

  it('writes the amounts as they would be typed, in each account’s currency', () => {
    expect(formFromRecord(expense, accounts, 'en-IE')).toEqual({
      kind: 'expense',
      amount: '61.50',
      accountId: ing.id,
      toAccountId: '',
      toAmount: '',
      categoryId: groceries.id,
      date: '2026-11-24',
      description: 'Albert Heijn',
    });
    expect(formFromRecord(crossCurrency, accounts, 'nl-NL')).toMatchObject({
      amount: '100,00',
      toAccountId: wise.id,
      toAmount: '107,64',
      categoryId: '',
      description: '',
    });
    expect(formFromRecord(yenExpense, accounts, 'en-IE').amount).toBe('1500');
  });

  it.each(['en-IE', 'nl-NL', 'fr-FR', 'de-DE'])('then validating gives the record back, in %s', (locale) => {
    for (const record of [expense, crossCurrency, yenExpense]) {
      const result = validateRecordForm(formFromRecord(record, accounts, locale), accounts, locale, today);
      expect(result, record.kind).toEqual({
        input: {
          kind: record.kind,
          date: record.date,
          accountId: record.accountId,
          amountMinor: record.amountMinor,
          description: record.description,
          ...(record.categoryId === null ? {} : { categoryId: record.categoryId }),
          ...(record.toAccountId === null ? {} : { toAccountId: record.toAccountId }),
          ...(record.toAmountMinor === null ? {} : { toAmountMinor: record.toAmountMinor }),
        },
      });
    }
  });

  it('gives a transfer in one currency the amount it arrived with, which validating leaves out', () => {
    const record: MoneyRecord = { ...crossCurrency, toAccountId: cash.id, toAmountMinor: 10000 };
    const values = formFromRecord(record, accounts, 'en-IE');
    expect(values.toAmount).toBe('100.00');
    expect(validateRecordForm(values, accounts, 'en-IE', today)).toEqual({
      input: {
        kind: 'transfer',
        date: '2026-11-24',
        accountId: ing.id,
        amountMinor: 10000,
        description: null,
        toAccountId: cash.id,
      },
    });
  });
});

describe('personalRate', () => {
  it('is what one unit became, to four decimals', () => {
    expect(personalRate(10000, 'EUR', 10764, 'USD')).toBe('1.0764');
  });

  it('allows for currencies with other minor units', () => {
    // ¥10,000 became €64.00: 1 JPY = 0.0064 EUR.
    expect(personalRate(10000, 'JPY', 6400, 'EUR')).toBe('0.0064');
    // 10.000 BHD became €24.00.
    expect(personalRate(10000, 'BHD', 2400, 'EUR')).toBe('2.4000');
    // €100.00 became ¥16,000: 160 JPY for one EUR.
    expect(personalRate(10000, 'EUR', 16000, 'JPY')).toBe('160.0000');
  });

  it('rounds half up at the fourth decimal', () => {
    expect(personalRate(300, 'EUR', 100, 'USD')).toBe('0.3333');
    expect(personalRate(300, 'EUR', 200, 'USD')).toBe('0.6667');
    expect(personalRate(20000, 'EUR', 21529, 'USD')).toBe('1.0765'); // 1.07645
  });

  it('keeps every digit of a large amount, as a float would not', () => {
    expect(personalRate(9_999_999_999_999, 'EUR', 9_999_999_999_998, 'USD')).toBe('1.0000');
    expect(personalRate(1, 'EUR', 9_999_999_999_999, 'USD')).toBe('9999999999999.0000');
  });

  it('is null without two amounts above zero, or for a rate too small to show', () => {
    expect(personalRate(0, 'EUR', 100, 'USD')).toBeNull();
    expect(personalRate(100, 'EUR', 0, 'USD')).toBeNull();
    expect(personalRate(9_999_999_999_999, 'EUR', 1, 'JPY')).toBeNull();
  });

  it('is shown with the language’s decimal mark', () => {
    expect(formatRate('1.0764', 'en-IE')).toBe('1.0764');
    expect(formatRate('1.0764', 'nl-NL')).toBe('1,0764');
    expect(formatRate('0.0064', 'en-IE')).toBe('0.0064');
  });
});

describe('previewRecordForm', () => {
  it('shows each amount as it will be saved', () => {
    expect(previewRecordForm(base, accounts, 'en-IE')).toEqual({ amount: 'Saved as €61.00', toAmount: '', rate: null });
    expect(previewRecordForm({ ...base, accountId: yen.id, amount: '1500' }, accounts, 'en-US').amount).toBe('Saved as ¥1,500');
  });

  it('is empty until the text is an amount', () => {
    expect(previewRecordForm({ ...base, amount: '' }, accounts, 'en-IE').amount).toBe('');
    expect(previewRecordForm({ ...base, amount: '1.2.3.4' }, accounts, 'en-IE').amount).toBe('');
    expect(previewRecordForm({ ...base, accountId: '' }, accounts, 'en-IE').amount).toBe('');
  });

  it('gives the rate of a transfer between currencies, when both amounts read', () => {
    const transfer = { ...base, kind: 'transfer' as const, amount: '100', toAccountId: wise.id, toAmount: '107.64' };
    expect(previewRecordForm(transfer, accounts, 'en-US')).toEqual({
      amount: 'Saved as €100.00',
      toAmount: 'Saved as $107.64',
      rate: '1.0764',
    });
    expect(previewRecordForm({ ...transfer, toAmount: '' }, accounts, 'en-IE').rate).toBeNull();
  });

  it('has no received amount or rate within one currency', () => {
    const transfer = { ...base, kind: 'transfer' as const, toAccountId: cash.id, toAmount: '61' };
    expect(previewRecordForm(transfer, accounts, 'en-IE')).toMatchObject({ toAmount: '', rate: null });
  });
});

describe('the drawer in the address (D15)', () => {
  it('is closed without a record parameter', () => {
    expect(readDrawer(new URLSearchParams('month=2026-10'))).toBeNull();
    expect(readDrawer(new URLSearchParams('record='))).toBeNull();
  });

  it('reads a new record, with its kind and account', () => {
    expect(readDrawer(new URLSearchParams('record=new'))).toEqual({ mode: 'new', kind: 'expense', accountId: null });
    expect(readDrawer(new URLSearchParams(`record=new&record-kind=transfer&record-account=${wise.id}`))).toEqual({
      mode: 'new',
      kind: 'transfer',
      accountId: wise.id,
    });
  });

  it('reads an unknown kind as an expense', () => {
    expect(readDrawer(new URLSearchParams('record=new&record-kind=adjustment'))).toMatchObject({ kind: 'expense' });
  });

  it('reads an edit by id, and ignores the kind and account', () => {
    expect(readDrawer(new URLSearchParams(`record=${id(7)}&record-kind=income`))).toEqual({ mode: 'edit', id: id(7) });
  });

  it('adds its parameters after the page’s own, replacing earlier ones', () => {
    const page = new URLSearchParams('month=2026-10&account=abc');
    expect(drawerSearch(page, { mode: 'new', kind: 'expense', accountId: null })).toBe(
      '?month=2026-10&account=abc&record=new',
    );
    expect(drawerSearch(page, { mode: 'new', kind: 'transfer', accountId: wise.id })).toBe(
      `?month=2026-10&account=abc&record=new&record-kind=transfer&record-account=${wise.id}`,
    );
    expect(drawerSearch(page, { mode: 'edit', id: id(7) })).toBe(`?month=2026-10&account=abc&record=${id(7)}`);
    const open = new URLSearchParams('record=old&record-kind=income&kind=refund');
    expect(drawerSearch(open, { mode: 'edit', id: id(7) })).toBe(`?kind=refund&record=${id(7)}`);
  });

  it('removes only its own parameters', () => {
    const open = new URLSearchParams(
      `month=2026-10&account=${ing.id}&kind=refund&record=new&record-kind=expense&record-account=${wise.id}`,
    );
    expect(withoutDrawer(open).toString()).toBe(`month=2026-10&account=${ing.id}&kind=refund`);
    // The address it was given is left as it was.
    expect(open.get('record')).toBe('new');
  });

  it('reads back what it wrote', () => {
    const target = { mode: 'new', kind: 'refund', accountId: cash.id } as const;
    expect(readDrawer(new URLSearchParams(drawerSearch(new URLSearchParams(), target)))).toEqual(target);
  });
});

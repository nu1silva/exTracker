import { describe, expect, it } from 'vitest';
import type { Budget, Category } from '@extracker/shared';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { budgetsSearch, budgetsSearchFor, budgetTarget, readBudgetsMonth } from '../src/budget-address.ts';
import { isBudgetMissing, isBudgetNameTaken, isCategoryRefused, messageForBudgetError } from '../src/budget-errors.ts';
import {
  BUDGET_FORM_FIELDS,
  categoryChoices,
  emptyBudgetForm,
  formFromBudget,
  initialBudgetForm,
  nameFromFirstCategory,
  toggleCategory,
  validateBudgetForm,
} from '../src/budget-form.ts';
import {
  budgetsQuery,
  createBudget,
  deleteBudget,
  fetchBudgets,
  fetchSpending,
  spendingQuery,
  updateBudget,
} from '../src/budgets.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const respond = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const apiError = (status: number, code: string) => new ApiRequestError(status, { code, message: 'machine words' });

/** A fetch that remembers what it was asked, and answers with a body or none. */
function recording(status: number, body?: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return body === undefined
      ? new Response(null, { status })
      : new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { calls, fetchImpl };
}
const headerOf = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

const eating: Budget = { id: id(1), name: 'Eating', categoryIds: [id(11)], limitMinor: 50000, currency: 'EUR', type: 'day_to_day' };
const housing: Budget = { id: id(2), name: 'Housing', categoryIds: [id(12), id(15)], limitMinor: 120000, currency: 'EUR', type: 'fixed' };

describe('the budget fetchers', () => {
  it('read the list', async () => {
    const { calls, fetchImpl } = recording(200, { budgets: [eating] });
    await expect(fetchBudgets(undefined, fetchImpl)).resolves.toEqual({ budgets: [eating] });
    expect(calls[0]?.url).toBe('/api/budgets');
  });

  it('refuse a list that does not match the shared schema, and a 401 is a UnauthorizedError', async () => {
    await expect(fetchBudgets(undefined, respond(200, { budgets: [{ ...eating, type: 'monthly' }] }))).rejects.toThrow();
    await expect(fetchBudgets(undefined, respond(200, { budgets: [{ ...eating, limitMinor: 0 }] }))).rejects.toThrow();
    await expect(fetchBudgets(undefined, respond(401, { code: 'UNAUTHORIZED', message: 'x' }))).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('ask for the months in the query string and parse the rows', async () => {
    const rows = { spending: [{ month: '2026-11', categoryId: id(11), currency: 'EUR', amountMinor: 42860 }] };
    const { calls, fetchImpl } = recording(200, rows);
    await expect(fetchSpending({ from: '2026-06', to: '2026-11' }, undefined, fetchImpl)).resolves.toEqual(rows);
    expect(calls[0]?.url).toBe('/api/spending?from=2026-06&to=2026-11');
    expect(calls[0]?.init.method).toBeUndefined();
  });

  it('refuse spending that is not a whole number of minor units', async () => {
    const body = { spending: [{ month: '2026-11', categoryId: id(11), currency: 'EUR', amountMinor: 1.5 }] };
    await expect(fetchSpending({ from: '2026-06', to: '2026-11' }, undefined, respond(200, body))).rejects.toThrow();
  });

  it('create with a JSON POST and parse the budget', async () => {
    const { calls, fetchImpl } = recording(201, eating);
    const input = { name: 'Eating', categoryIds: [id(11)], limitMinor: 50000, type: 'day_to_day' as const };
    await expect(createBudget(input, fetchImpl)).resolves.toEqual(eating);
    expect(calls[0]?.url).toBe('/api/budgets');
    expect(calls[0]?.init.method).toBe('POST');
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(input);
  });

  it('update with a PATCH at the budget’s own path, one path segment even for a strange id', async () => {
    const { calls, fetchImpl } = recording(200, eating);
    await expect(updateBudget(eating.id, { limitMinor: 60000 }, fetchImpl)).resolves.toEqual(eating);
    expect(calls[0]?.url).toBe(`/api/budgets/${eating.id}`);
    expect(calls[0]?.init.method).toBe('PATCH');
    const odd = recording(404, { code: 'NOT_FOUND', message: 'x' });
    await updateBudget('../accounts', {}, odd.fetchImpl).catch(() => undefined);
    expect(odd.calls[0]?.url).toBe('/api/budgets/..%2Faccounts');
  });

  it('delete with no body and no content-type, which the API refuses when empty and labelled JSON', async () => {
    const { calls, fetchImpl } = recording(204);
    await expect(deleteBudget(eating.id, fetchImpl)).resolves.toBeUndefined();
    expect(calls[0]?.init.method).toBe('DELETE');
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBeNull();
    await expect(deleteBudget(eating.id, recording(404, { code: 'NOT_FOUND', message: 'x' }).fetchImpl)).rejects.toBeInstanceOf(ApiRequestError);
  });
});

describe('the budget queries', () => {
  it('keep the budgets under ["budgets"], and the spending under ["records"], so a record change reloads it (D8)', () => {
    expect(budgetsQuery.queryKey).toEqual(['budgets']);
    expect(spendingQuery({ from: '2026-06', to: '2026-11' }).queryKey).toEqual(['records', 'spending', '2026-06', '2026-11']);
  });

  it('never retry a 401, and retry another error once', () => {
    for (const options of [budgetsQuery, spendingQuery({ from: '2026-06', to: '2026-11' })]) {
      const retry = options.retry as (failureCount: number, error: Error) => boolean;
      expect(retry(0, new UnauthorizedError())).toBe(false);
      expect(retry(0, new Error('down'))).toBe(true);
      expect(retry(1, new Error('down'))).toBe(false);
    }
  });
});

describe('messageForBudgetError', () => {
  it.each([
    ['BUDGET_NAME_TAKEN', 409, 'You already have a budget with that name.'],
    ['CATEGORY_IN_BUDGET', 409, 'One of these categories is in another budget. Take it out of that one first.'],
    ['CATEGORY_NOT_FOUND', 404, 'One of these categories no longer exists. Choose again.'],
    ['CATEGORY_ARCHIVED', 409, 'One of these categories is archived. Restore it in Settings to add it to a budget.'],
    ['NOT_FOUND', 404, 'This budget no longer exists.'],
    ['INVALID_INPUT', 400, 'Some of the details are not valid. Check them and try again.'],
  ])('says what %s means', (code, status, message) => {
    expect(messageForBudgetError(apiError(status, code))).toBe(message);
  });

  it('uses the sign-in message for a wrong origin', () => {
    expect(messageForBudgetError(apiError(403, 'INVALID_ORIGIN'))).toMatch(/only accepts sign-ins from the address/);
  });

  it('falls back to a plain sentence for an unknown code, and never shows the API’s words', () => {
    expect(messageForBudgetError(apiError(500, 'INTERNAL_SERVER_ERROR'))).toBe('Something went wrong. Try again.');
    expect(messageForBudgetError(new Error('boom'))).toBe('Something went wrong. Try again.');
    expect(messageForBudgetError(apiError(409, 'BUDGET_NAME_TAKEN'))).not.toContain('machine words');
  });

  it('says so when the session ended, and when the network is down', () => {
    expect(messageForBudgetError(new UnauthorizedError())).toBe('Your session has ended. Sign in again.');
    expect(messageForBudgetError(new TypeError('Failed to fetch'))).toMatch(/Cannot reach exTracker/);
  });

  it('tells the three kinds of refusal apart', () => {
    expect(isBudgetNameTaken(apiError(409, 'BUDGET_NAME_TAKEN'))).toBe(true);
    expect(isBudgetNameTaken(apiError(409, 'CATEGORY_IN_BUDGET'))).toBe(false);
    for (const code of ['CATEGORY_IN_BUDGET', 'CATEGORY_NOT_FOUND', 'CATEGORY_ARCHIVED']) expect(isCategoryRefused(apiError(409, code)), code).toBe(true);
    expect(isCategoryRefused(apiError(409, 'BUDGET_NAME_TAKEN'))).toBe(false);
    expect(isCategoryRefused(new Error('x'))).toBe(false);
    expect(isBudgetMissing(apiError(404, 'NOT_FOUND'))).toBe(true);
    expect(isBudgetMissing(apiError(404, 'CATEGORY_NOT_FOUND'))).toBe(false);
  });
});

describe('the Budgets tab’s address', () => {
  const params = (text: string) => new URLSearchParams(text);

  it('reads the month, and takes the current one for none or a bad one', () => {
    expect(readBudgetsMonth(params('month=2026-10'), '2026-11-25')).toBe('2026-10');
    expect(readBudgetsMonth(params(''), '2026-11-25')).toBe('2026-11');
    for (const bad of ['2026-13', '2026-1', 'november', '2026-11-01', '']) {
      expect(readBudgetsMonth(params(`month=${bad}`), '2026-11-25'), bad).toBe('2026-11');
    }
  });

  it('keeps the month and nothing else for links', () => {
    expect(budgetsSearch(params('month=2026-10&record=new&kind=expense'))).toBe('?month=2026-10');
    expect(budgetsSearch(params('record=new'))).toBe('');
    expect(budgetsSearch(params('month=nope'))).toBe('');
    expect(budgetsSearchFor('2026-09')).toBe('?month=2026-09');
  });

  it('names the tab, a budget, and the two drawers, with the month kept', () => {
    expect(budgetTarget('')).toEqual({ pathname: '/budgets', search: '' });
    expect(budgetTarget('?month=2026-10', { id: eating.id })).toEqual({ pathname: `/budgets/${eating.id}`, search: '?month=2026-10' });
    expect(budgetTarget('?month=2026-10', { drawer: 'new' })).toEqual({ pathname: '/budgets/new', search: '?month=2026-10' });
    expect(budgetTarget('', { id: eating.id, drawer: 'edit' })).toEqual({ pathname: `/budgets/${eating.id}/edit`, search: '' });
  });
});

describe('the budget form', () => {
  it('starts empty and day-to-day for a new budget, and with the budget’s own values to edit', () => {
    expect(emptyBudgetForm()).toEqual({ name: '', limit: '', type: 'day_to_day', categoryIds: [] });
    expect(initialBudgetForm(undefined, 'en-IE')).toEqual(emptyBudgetForm());
    expect(initialBudgetForm(housing, 'en-IE')).toEqual({ name: 'Housing', limit: '1200.00', type: 'fixed', categoryIds: [id(12), id(15)] });
    expect(formFromBudget(housing, 'nl-NL').limit).toBe('1200,00');
  });

  it('does not share the budget’s array with the form', () => {
    const values = formFromBudget(housing, 'en-IE');
    values.categoryIds.push(id(99));
    expect(housing.categoryIds).toEqual([id(12), id(15)]);
  });

  it('lists the fields in the order of the form', () => {
    expect(BUDGET_FORM_FIELDS).toEqual(['name', 'limit', 'type', 'categories']);
  });

  it('turns good values into the input the API takes, the name trimmed and the limit in minor units', () => {
    const result = validateBudgetForm({ name: '  Eating out ', limit: '1.250,50', type: 'fixed', categoryIds: [id(11)] }, 'EUR', 'nl-NL');
    expect(result).toEqual({ input: { name: 'Eating out', categoryIds: [id(11)], limitMinor: 125050, type: 'fixed' } });
  });

  it('reads the limit in the budget’s currency, so a yen budget has no decimals', () => {
    const result = validateBudgetForm({ name: 'Food', limit: '50000', type: 'day_to_day', categoryIds: [id(11)] }, 'JPY', 'en-IE');
    expect(result).toEqual({ input: { name: 'Food', categoryIds: [id(11)], limitMinor: 50000, type: 'day_to_day' } });
  });

  it('says what is wrong with each field, with the messages the API has', () => {
    const result = validateBudgetForm({ name: ' ', limit: '', type: 'day_to_day', categoryIds: [] }, 'EUR', 'en-IE');
    expect(result).toMatchObject({ errors: { name: 'Enter a name', categories: 'Choose at least one category' } });
    expect('errors' in result && result.errors.limit).toBeTruthy();
  });

  it('refuses a limit of zero, a negative one, and one that is not a number', () => {
    for (const limit of ['0', '0,00', '-5', 'abc', '1e3']) {
      const result = validateBudgetForm({ name: 'A', limit, type: 'day_to_day', categoryIds: [id(11)] }, 'EUR', 'en-IE');
      expect(result, limit).toHaveProperty('errors.limit');
    }
  });

  it('refuses a name that is too long, and more categories than the API takes', () => {
    const long = validateBudgetForm({ name: 'x'.repeat(51), limit: '10', type: 'fixed', categoryIds: [id(11)] }, 'EUR', 'en-IE');
    expect(long).toHaveProperty('errors.name', 'Use at most 50 characters');
    const many = Array.from({ length: 51 }, (_, n) => id(100 + n));
    expect(validateBudgetForm({ name: 'A', limit: '10', type: 'fixed', categoryIds: many }, 'EUR', 'en-IE')).toHaveProperty('errors.categories', 'Choose at most 50 categories');
    expect(validateBudgetForm({ name: 'A', limit: '10', type: 'fixed', categoryIds: [id(11), id(11)] }, 'EUR', 'en-IE')).toHaveProperty('errors.categories', 'Choose each category once');
  });

  it('takes the first message for a field with two', () => {
    const result = validateBudgetForm({ name: 'A', limit: 'abc', type: 'day_to_day', categoryIds: [id(11)] }, 'EUR', 'en-IE');
    expect(result).toHaveProperty('errors.limit');
    expect('errors' in result && Object.keys(result.errors)).toEqual(['limit']);
  });

  it('toggles a category on and off, once, in the order chosen', () => {
    expect(toggleCategory([], id(1), true)).toEqual([id(1)]);
    expect(toggleCategory([id(1)], id(2), true)).toEqual([id(1), id(2)]);
    expect(toggleCategory([id(1), id(2)], id(1), true)).toEqual([id(2), id(1)]);
    expect(toggleCategory([id(1), id(2)], id(1), false)).toEqual([id(2)]);
    expect(toggleCategory([id(2)], id(1), false)).toEqual([id(2)]);
  });
});

describe('nameFromFirstCategory', () => {
  const choices = [
    { id: id(1), name: 'Food', className: 'category-orange', archived: false, takenBy: undefined },
    { id: id(2), name: 'Transport', className: 'category-amber', archived: false, takenBy: undefined },
  ];

  it('is the name of the first category chosen, in the order they were chosen', () => {
    expect(nameFromFirstCategory([id(2), id(1)], choices)).toBe('Transport');
    expect(nameFromFirstCategory([id(1)], choices)).toBe('Food');
  });

  it('is empty with none chosen, and for one the list does not have', () => {
    expect(nameFromFirstCategory([], choices)).toBe('');
    expect(nameFromFirstCategory([id(9)], choices)).toBe('');
  });
});

describe('categoryChoices', () => {
  const category = (n: number, name: string, extra: Partial<Category> = {}): Category => ({
    id: id(n),
    parentId: null,
    name,
    kind: 'expense',
    color: 'orange',
    archived: false,
    ...extra,
  });
  const food = category(11, 'Food');
  const rent = category(12, 'Rent', { color: 'purple' });
  const transport = category(13, 'Transport', { color: 'amber' });
  const old = category(14, 'Old hobby', { archived: true, color: 'pink' });
  const utilities = category(15, 'Utilities', { color: 'slate' });
  const salary = category(16, 'Salary', { kind: 'income', color: null });
  const groceries = category(17, 'Groceries', { parentId: food.id, color: null });
  const all = [groceries, salary, utilities, old, transport, rent, food];

  it('lists the top-level expense categories by name, with no income category and no subcategory', () => {
    expect(categoryChoices(all, [], undefined, 'en-IE').map((c) => c.name)).toEqual(['Food', 'Rent', 'Transport', 'Utilities']);
  });

  it('gives each its color class', () => {
    expect(categoryChoices(all, [], undefined, 'en-IE').map((c) => c.className)).toEqual([
      'category-orange',
      'category-purple',
      'category-amber',
      'category-slate',
    ]);
  });

  it('names the other budget that holds a category, so it cannot be chosen', () => {
    const choices = categoryChoices(all, [eating, housing], undefined, 'en-IE');
    expect(choices.map((c) => [c.name, c.takenBy])).toEqual([
      ['Food', 'Eating'],
      ['Rent', 'Housing'],
      ['Transport', undefined],
      ['Utilities', 'Housing'],
    ]);
  });

  it('leaves the budget being edited its own categories', () => {
    const choices = categoryChoices(all, [eating, housing], housing.id, 'en-IE');
    expect(choices.map((c) => [c.name, c.takenBy])).toEqual([
      ['Food', 'Eating'],
      ['Rent', undefined],
      ['Transport', undefined],
      ['Utilities', undefined],
    ]);
  });

  it('offers an archived category only to the budget that has it (D7)', () => {
    expect(categoryChoices(all, [], undefined, 'en-IE').some((c) => c.name === 'Old hobby')).toBe(false);
    const withOld: Budget = { ...housing, categoryIds: [old.id] };
    expect(categoryChoices(all, [withOld], withOld.id, 'en-IE').find((c) => c.name === 'Old hobby')).toMatchObject({ archived: true, takenBy: undefined });
    // Another budget's archived category is not offered, nor named.
    expect(categoryChoices(all, [withOld], eating.id, 'en-IE').some((c) => c.name === 'Old hobby')).toBe(false);
  });

  it('sorts by the locale', () => {
    const accent = category(30, 'Éducation');
    const eat = category(31, 'Eat');
    expect(categoryChoices([accent, eat], [], undefined, 'fr-FR').map((c) => c.name)).toEqual(['Eat', 'Éducation']);
  });
});

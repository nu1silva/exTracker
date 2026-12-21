import { describe, expect, it } from 'vitest';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { sendJson } from '../src/api.ts';
import {
  accountsQuery,
  archiveAccount,
  createAccount,
  deleteAccount,
  fetchAccounts,
  restoreAccount,
  updateAccount,
} from '../src/accounts.ts';
import { fetchAuthOptions } from '../src/auth-options.ts';
import {
  addDefaultCategories,
  archiveCategory,
  categoriesQuery,
  createCategory,
  deleteCategory,
  fetchCategories,
  mergeCategory,
  restoreCategory,
  updateCategory,
} from '../src/categories.ts';
import { fetchMe, updateMe } from '../src/me.ts';
import {
  createRecord,
  deleteRecord,
  fetchRecord,
  fetchRecords,
  recordQuery,
  recordsQuery,
  replaceRecord,
} from '../src/records.ts';
import { balancesQuery, categoryTotalsQuery, dailyTotalsQuery, fetchBalances, fetchCategoryTotals, fetchDailyTotals } from '../src/totals.ts';

const respond = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const me = {
  id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10',
  name: 'Sam de Vries',
  email: 'sam@example.com',
  baseCurrency: 'EUR',
  locale: 'en-IE',
};

describe('fetchMe', () => {
  it('parses a 200', async () => {
    await expect(fetchMe(undefined, respond(200, me))).resolves.toEqual(me);
  });

  it('throws UnauthorizedError for a 401', async () => {
    await expect(
      fetchMe(undefined, respond(401, { code: 'UNAUTHORIZED', message: 'Sign in to continue.' })),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('throws ApiRequestError with the error body for other statuses', async () => {
    const error = await fetchMe(undefined, respond(500, { code: 'INTERNAL_SERVER_ERROR', message: 'Oops' })).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 500, body: { code: 'INTERNAL_SERVER_ERROR' } });
  });

  it('refuses a body that does not match the shared schema', async () => {
    await expect(fetchMe(undefined, respond(200, { ...me, baseCurrency: 'XYZ' }))).rejects.toThrow();
  });
});

describe('updateMe', () => {
  it('sends a JSON PATCH to /api/me and parses the whole user', async () => {
    const changed = { ...me, name: 'Samantha', baseCurrency: 'USD' };
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(changed), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;

    await expect(updateMe({ name: 'Samantha', baseCurrency: 'USD' }, fetchImpl)).resolves.toEqual(changed);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/me');
    expect(calls[0]?.init.method).toBe('PATCH');
    expect(new Headers(calls[0]?.init.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ name: 'Samantha', baseCurrency: 'USD' });
  });

  it('throws UnauthorizedError for a 401, so the session-ended handler sends people to sign in', async () => {
    await expect(updateMe({ name: 'x' }, respond(401, { code: 'UNAUTHORIZED', message: 'Sign in.' }))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('comes back as an ApiRequestError with the API’s code for a 400', async () => {
    const error = await updateMe({ name: 'x' }, respond(400, { code: 'INVALID_INPUT', message: 'name: Enter your name' })).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 400, body: { code: 'INVALID_INPUT' } });
  });

  it('refuses an answer that does not match the shared schema', async () => {
    await expect(updateMe({ name: 'x' }, respond(200, { ...me, locale: 'not a locale' }))).rejects.toThrow();
  });
});

describe('fetchAuthOptions', () => {
  it('parses a 200', async () => {
    await expect(fetchAuthOptions(undefined, respond(200, { signUpEnabled: true }))).resolves.toEqual({
      signUpEnabled: true,
    });
  });

  it('refuses a body that does not match the shared schema', async () => {
    await expect(fetchAuthOptions(undefined, respond(200, { signUpEnabled: 'yes' }))).rejects.toThrow();
  });
});

const account = {
  id: '5f1d2c3b-4a59-4e6f-8d7c-0a1b2c3d4e5f',
  name: 'ING Checking',
  institution: 'ING',
  type: 'checking',
  currency: 'EUR',
  openingBalanceMinor: 214000,
  openingDate: '2026-11-01',
  balanceMinor: 214000,
  archived: false,
};
const apiError = (code: string, message = 'Something') => ({ code, message });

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

describe('fetchAccounts', () => {
  it('parses the list and the totals', async () => {
    const body = { accounts: [account], totals: [{ currency: 'EUR', balanceMinor: 214000 }] };
    await expect(fetchAccounts(undefined, respond(200, body))).resolves.toEqual(body);
  });

  it('throws UnauthorizedError for a 401', async () => {
    await expect(fetchAccounts(undefined, respond(401, apiError('UNAUTHORIZED')))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('refuses a body that does not match the shared schema', async () => {
    await expect(fetchAccounts(undefined, respond(200, { accounts: [{ ...account, type: 'credit' }], totals: [] }))).rejects.toThrow();
  });
});

describe('accountsQuery retry', () => {
  const retry = accountsQuery.retry as (failureCount: number, error: Error) => boolean;

  it('never retries a 401: it is an answer, and the session has ended', () => {
    expect(retry(0, new UnauthorizedError())).toBe(false);
  });

  it('retries any other error once, so a page that cannot load shows Retry soon', () => {
    expect(retry(0, new Error('down'))).toBe(true);
    expect(retry(0, new ApiRequestError(500, { code: 'INTERNAL_SERVER_ERROR', message: 'x' }))).toBe(true);
    expect(retry(1, new Error('down'))).toBe(false);
  });
});

describe('createAccount', () => {
  const input = {
    name: 'ING Checking',
    institution: 'ING',
    type: 'checking',
    currency: 'EUR',
    openingBalanceMinor: 214000,
    openingDate: '2026-11-01',
  } as const;

  it('sends a JSON POST to /api/accounts and parses the 201', async () => {
    const { calls, fetchImpl } = recording(201, account);

    await expect(createAccount(input, fetchImpl)).resolves.toEqual(account);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/accounts');
    expect(calls[0]?.init.method).toBe('POST');
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(input);
  });

  it('comes back as an ApiRequestError with the API’s code', async () => {
    const { fetchImpl } = recording(409, apiError('ACCOUNT_NAME_TAKEN', 'You already have an account with that name.'));

    const error = await createAccount(input, fetchImpl).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 409, body: { code: 'ACCOUNT_NAME_TAKEN' } });
  });

  it('throws UnauthorizedError for a 401', async () => {
    const { fetchImpl } = recording(401, apiError('UNAUTHORIZED'));

    await expect(createAccount(input, fetchImpl)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('refuses an answer that does not match the shared schema', async () => {
    const { fetchImpl } = recording(201, { ...account, id: 'not-a-uuid' });

    await expect(createAccount(input, fetchImpl)).rejects.toThrow();
  });
});

describe('updateAccount', () => {
  it('sends a JSON PATCH to the account’s path', async () => {
    const { calls, fetchImpl } = recording(200, { ...account, name: 'Renamed' });

    await expect(updateAccount(account.id, { name: 'Renamed' }, fetchImpl)).resolves.toMatchObject({ name: 'Renamed' });

    expect(calls[0]?.url).toBe(`/api/accounts/${account.id}`);
    expect(calls[0]?.init.method).toBe('PATCH');
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ name: 'Renamed' });
  });

  it('comes back as a 404 ApiRequestError for an account that is gone', async () => {
    const { fetchImpl } = recording(404, apiError('NOT_FOUND'));

    await expect(updateAccount(account.id, { name: 'x' }, fetchImpl)).rejects.toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
  });
});

describe('deleteAccount', () => {
  it('sends a DELETE with no body and no content-type, and accepts the 204', async () => {
    const { calls, fetchImpl } = recording(204);

    await expect(deleteAccount(account.id, fetchImpl)).resolves.toBeUndefined();

    expect(calls[0]?.url).toBe(`/api/accounts/${account.id}`);
    expect(calls[0]?.init.method).toBe('DELETE');
    expect(calls[0]?.init.body).toBeUndefined();
    // The API refuses a body that is labelled JSON and empty.
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBeNull();
  });

  it('throws UnauthorizedError for a 401, and ApiRequestError for a 404', async () => {
    await expect(deleteAccount(account.id, recording(401, apiError('UNAUTHORIZED')).fetchImpl)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    await expect(deleteAccount(account.id, recording(404, apiError('NOT_FOUND')).fetchImpl)).rejects.toBeInstanceOf(
      ApiRequestError,
    );
  });
});

describe('archiveAccount and restoreAccount', () => {
  it.each([
    ['archive', archiveAccount],
    ['restore', restoreAccount],
  ] as const)('%s: send a POST to the account’s path with no body and no content-type, and parse the account', async (path, send) => {
    const answer = { ...account, archived: path === 'archive' };
    const { calls, fetchImpl } = recording(200, answer);

    await expect(send(account.id, fetchImpl)).resolves.toEqual(answer);

    expect(calls[0]?.url).toBe(`/api/accounts/${account.id}/${path}`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBeNull();
  });

  it('throws ApiRequestError for a 409, with its code', async () => {
    const refused = archiveAccount(account.id, recording(409, apiError('ACCOUNT_NOT_EMPTY')).fetchImpl);
    await expect(refused).rejects.toMatchObject({ status: 409, body: { code: 'ACCOUNT_NOT_EMPTY' } });
  });
});

describe('sendJson', () => {
  it('sends the content-type only when there is a body', async () => {
    const withBody = recording(200, { ok: true });
    const withoutBody = recording(204);
    const schema = { parse: (data: unknown) => data };

    await sendJson('POST', '/x', { a: 1 }, schema, withBody.fetchImpl);
    await sendJson('DELETE', '/x', undefined, undefined, withoutBody.fetchImpl);

    expect(headerOf(withBody.calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
    expect(headerOf(withoutBody.calls[0]?.init ?? {}, 'content-type')).toBeNull();
  });

  it('keeps the cookie and Origin to the browser: same-origin, no credentials option to change', async () => {
    const { calls, fetchImpl } = recording(204);

    await sendJson('DELETE', '/x', undefined, undefined, fetchImpl);

    expect(calls[0]?.init).not.toHaveProperty('credentials');
    expect(calls[0]?.init).not.toHaveProperty('mode');
  });
});

const category = {
  id: '7a1d2c3b-4a59-4e6f-8d7c-0a1b2c3d4e5f',
  parentId: null,
  name: 'Food',
  kind: 'expense',
  color: 'orange',
  archived: false,
};

describe('fetchCategories', () => {
  it('parses the list', async () => {
    const body = { categories: [category] };
    await expect(fetchCategories(undefined, respond(200, body))).resolves.toEqual(body);
  });

  it('throws UnauthorizedError for a 401', async () => {
    await expect(fetchCategories(undefined, respond(401, apiError('UNAUTHORIZED')))).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('refuses a body that does not match the shared schema', async () => {
    await expect(fetchCategories(undefined, respond(200, { categories: [{ ...category, color: 'red' }] }))).rejects.toThrow();
  });
});

describe('categoriesQuery retry', () => {
  const retry = categoriesQuery.retry as (failureCount: number, error: Error) => boolean;

  it('never retries a 401, and retries any other error once', () => {
    expect(retry(0, new UnauthorizedError())).toBe(false);
    expect(retry(0, new Error('down'))).toBe(true);
    expect(retry(1, new Error('down'))).toBe(false);
  });
});

describe('createCategory', () => {
  it('sends a JSON POST to /api/categories and parses the 201', async () => {
    const input = { name: 'Food', kind: 'expense', color: 'orange' } as const;
    const { calls, fetchImpl } = recording(201, category);

    await expect(createCategory(input, fetchImpl)).resolves.toEqual(category);

    expect(calls[0]?.url).toBe('/api/categories');
    expect(calls[0]?.init.method).toBe('POST');
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(input);
  });

  it('comes back as an ApiRequestError with the API’s code, and a 401 as UnauthorizedError', async () => {
    const input = { name: 'Food', kind: 'expense', color: 'orange' } as const;
    const taken = await createCategory(input, recording(409, apiError('CATEGORY_NAME_TAKEN')).fetchImpl).catch((e: unknown) => e);

    expect(taken).toBeInstanceOf(ApiRequestError);
    expect(taken).toMatchObject({ status: 409, body: { code: 'CATEGORY_NAME_TAKEN' } });
    await expect(createCategory(input, recording(401, apiError('UNAUTHORIZED')).fetchImpl)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('refuses an answer that does not match the shared schema', async () => {
    const input = { name: 'Food', kind: 'expense', color: 'orange' } as const;
    await expect(createCategory(input, recording(201, { ...category, id: 'x' }).fetchImpl)).rejects.toThrow();
  });
});

describe('updateCategory', () => {
  it('sends a JSON PATCH to the category’s path', async () => {
    const { calls, fetchImpl } = recording(200, { ...category, name: 'Meals' });

    await expect(updateCategory(category.id, { name: 'Meals' }, fetchImpl)).resolves.toMatchObject({ name: 'Meals' });

    expect(calls[0]?.url).toBe(`/api/categories/${category.id}`);
    expect(calls[0]?.init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ name: 'Meals' });
  });

  it('comes back as a 404 ApiRequestError for a category that is gone', async () => {
    await expect(updateCategory(category.id, { name: 'x' }, recording(404, apiError('NOT_FOUND')).fetchImpl)).rejects.toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
  });
});

describe('deleteCategory', () => {
  it('sends a DELETE with no body and no content-type, and accepts the 204', async () => {
    const { calls, fetchImpl } = recording(204);

    await expect(deleteCategory(category.id, fetchImpl)).resolves.toBeUndefined();

    expect(calls[0]?.url).toBe(`/api/categories/${category.id}`);
    expect(calls[0]?.init.method).toBe('DELETE');
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBeNull();
  });

  it('throws UnauthorizedError for a 401, and ApiRequestError for a 404', async () => {
    await expect(deleteCategory(category.id, recording(401, apiError('UNAUTHORIZED')).fetchImpl)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(deleteCategory(category.id, recording(404, apiError('NOT_FOUND')).fetchImpl)).rejects.toBeInstanceOf(ApiRequestError);
  });
});

describe('addDefaultCategories', () => {
  it('sends a POST with no body and no content-type, and parses the whole list', async () => {
    const body = { categories: [category] };
    const { calls, fetchImpl } = recording(201, body);

    await expect(addDefaultCategories(fetchImpl)).resolves.toEqual(body);

    expect(calls[0]?.url).toBe('/api/categories/defaults');
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBeNull();
  });

  it('comes back as a 409 ApiRequestError when a suggested name is taken', async () => {
    await expect(addDefaultCategories(recording(409, apiError('CATEGORY_NAME_TAKEN')).fetchImpl)).rejects.toMatchObject({
      status: 409,
      body: { code: 'CATEGORY_NAME_TAKEN' },
    });
  });
});

describe('archiveCategory and restoreCategory', () => {
  it.each([
    ['archive', archiveCategory],
    ['restore', restoreCategory],
  ] as const)('%s: send a POST to the category’s path with no body and no content-type, and parse the category', async (path, send) => {
    const answer = { ...category, archived: path === 'archive' };
    const { calls, fetchImpl } = recording(200, answer);

    await expect(send(category.id, fetchImpl)).resolves.toEqual(answer);

    expect(calls[0]?.url).toBe(`/api/categories/${category.id}/${path}`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBeNull();
  });
});

describe('mergeCategory', () => {
  const intoId = '00000000-0000-4000-8000-000000000999';

  it('sends a POST with the target as JSON, and resolves on 204', async () => {
    const { calls, fetchImpl } = recording(204);

    await expect(mergeCategory(category.id, intoId, fetchImpl)).resolves.toBeUndefined();

    expect(calls[0]?.url).toBe(`/api/categories/${category.id}/merge`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.body).toBe(JSON.stringify({ intoId }));
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
  });

  it('throws ApiRequestError with the code when the target is refused', async () => {
    await expect(mergeCategory(category.id, intoId, recording(409, apiError('CATEGORY_ARCHIVED')).fetchImpl)).rejects.toMatchObject({
      status: 409,
      body: { code: 'CATEGORY_ARCHIVED' },
    });
  });
});

const moneyRecord = {
  id: '9a1d2c3b-4a59-4e6f-8d7c-0a1b2c3d4e5f',
  kind: 'expense',
  date: '2026-11-24',
  description: 'Albert Heijn',
  accountId: account.id,
  amountMinor: 6100,
  categoryId: category.id,
  toAccountId: null,
  toAmountMinor: null,
};
const recordInput = {
  kind: 'expense',
  date: '2026-11-24',
  accountId: account.id,
  amountMinor: 6100,
  description: 'Albert Heijn',
  categoryId: category.id,
} as const;

describe('fetchRecords', () => {
  it('asks for the period in the query string and parses the list', async () => {
    const { calls, fetchImpl } = recording(200, { records: [moneyRecord] });

    await expect(fetchRecords({ from: '2026-11-01', to: '2026-11-30' }, undefined, fetchImpl)).resolves.toEqual({
      records: [moneyRecord],
    });

    expect(calls[0]?.url).toBe('/api/records?from=2026-11-01&to=2026-11-30');
    expect(calls[0]?.init.method).toBeUndefined();
  });

  it('throws UnauthorizedError for a 401, and an error for a body that is not a list of records', async () => {
    const range = { from: '2026-11-01', to: '2026-11-30' };
    await expect(fetchRecords(range, undefined, respond(401, apiError('UNAUTHORIZED')))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    await expect(fetchRecords(range, undefined, respond(200, { records: [{ ...moneyRecord, kind: 'adjustment' }] }))).rejects.toThrow();
    await expect(fetchRecords(range, undefined, respond(200, { records: [{ ...moneyRecord, amountMinor: 0 }] }))).rejects.toThrow();
  });
});

describe('fetchRecord', () => {
  it('reads one record by its id, and an error body becomes ApiRequestError', async () => {
    const { calls, fetchImpl } = recording(200, moneyRecord);
    await expect(fetchRecord(moneyRecord.id, undefined, fetchImpl)).resolves.toEqual(moneyRecord);
    expect(calls[0]?.url).toBe(`/api/records/${moneyRecord.id}`);

    const error = await fetchRecord(moneyRecord.id, undefined, respond(404, apiError('NOT_FOUND'))).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
  });

  it('writes a path-breaking id as one path segment', async () => {
    const { calls, fetchImpl } = recording(404, apiError('NOT_FOUND'));
    await fetchRecord('../accounts', undefined, fetchImpl).catch(() => undefined);
    expect(calls[0]?.url).toBe('/api/records/..%2Faccounts');
  });
});

describe('the record queries', () => {
  it('start with ["records"], so one invalidation reaches all of them', () => {
    expect(recordsQuery({ from: '2026-11-01', to: '2026-11-30' }).queryKey).toEqual(['records', '2026-11-01', '2026-11-30']);
    expect(recordQuery(moneyRecord.id).queryKey).toEqual(['records', 'one', moneyRecord.id]);
  });

  it('never retry a 401, and retry another error once', () => {
    for (const options of [recordsQuery({ from: '2026-11-01', to: '2026-11-30' }), recordQuery(moneyRecord.id)]) {
      const retry = options.retry as (failureCount: number, error: Error) => boolean;
      expect(retry(0, new UnauthorizedError())).toBe(false);
      expect(retry(0, new Error('down'))).toBe(true);
      expect(retry(1, new Error('down'))).toBe(false);
    }
  });

  it('does not ask again for a record that is not there', () => {
    const retry = recordQuery(moneyRecord.id).retry as (failureCount: number, error: Error) => boolean;
    expect(retry(0, new ApiRequestError(404, { code: 'NOT_FOUND', message: 'x' }))).toBe(false);
    expect(retry(0, new ApiRequestError(500, { code: 'INTERNAL_SERVER_ERROR', message: 'x' }))).toBe(true);
  });
});

describe('fetchCategoryTotals', () => {
  const total = {
    month: '2026-11',
    accountId: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e11',
    currency: 'EUR',
    categoryKind: 'expense',
    categoryId: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e12',
    amountMinor: 42860,
  };
  const range = { from: '2026-06-01', to: '2026-11-30' };

  it('asks for the dates in the query string and parses the rows', async () => {
    const { calls, fetchImpl } = recording(200, { categoryTotals: [total] });

    await expect(fetchCategoryTotals(range, undefined, fetchImpl)).resolves.toEqual({ categoryTotals: [total] });

    expect(calls[0]?.url).toBe('/api/category-totals?from=2026-06-01&to=2026-11-30');
    expect(calls[0]?.init.method).toBeUndefined();
  });

  it('throws UnauthorizedError for a 401, and an error for an amount that is not whole or an unknown kind', async () => {
    await expect(fetchCategoryTotals(range, undefined, respond(401, apiError('UNAUTHORIZED')))).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(fetchCategoryTotals(range, undefined, respond(200, { categoryTotals: [{ ...total, amountMinor: 1.5 }] }))).rejects.toThrow();
    await expect(fetchCategoryTotals(range, undefined, respond(200, { categoryTotals: [{ ...total, categoryKind: 'refund' }] }))).rejects.toThrow();
  });

  it('keeps its query under ["records"], so a record change reloads it, and never retries a 401', () => {
    const options = categoryTotalsQuery(range);
    expect(options.queryKey).toEqual(['records', 'category-totals', '2026-06-01', '2026-11-30']);
    const retry = options.retry as (failureCount: number, error: Error) => boolean;
    expect(retry(0, new UnauthorizedError())).toBe(false);
    expect(retry(0, new Error('down'))).toBe(true);
    expect(retry(1, new Error('down'))).toBe(false);
  });
});

describe('fetchDailyTotals', () => {
  const total = { date: '2026-11-03', accountId: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e11', currency: 'EUR', incomeMinor: 0, expenseMinor: -300 };
  const range = { from: '2026-10-01', to: '2026-11-25' };

  it('asks for the dates in the query string and parses the rows', async () => {
    const { calls, fetchImpl } = recording(200, { dailyTotals: [total] });

    await expect(fetchDailyTotals(range, undefined, fetchImpl)).resolves.toEqual({ dailyTotals: [total] });

    expect(calls[0]?.url).toBe('/api/daily-totals?from=2026-10-01&to=2026-11-25');
    expect(calls[0]?.init.method).toBeUndefined();
  });

  it('throws UnauthorizedError for a 401, and an error for an amount that is not whole', async () => {
    await expect(fetchDailyTotals(range, undefined, respond(401, apiError('UNAUTHORIZED')))).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(fetchDailyTotals(range, undefined, respond(200, { dailyTotals: [{ ...total, expenseMinor: 1.5 }] }))).rejects.toThrow();
    await expect(fetchDailyTotals(range, undefined, respond(200, { dailyTotals: [{ ...total, date: 'yesterday' }] }))).rejects.toThrow();
  });

  it('keeps its query under ["records"], so a record change reloads it, and never retries a 401', () => {
    const options = dailyTotalsQuery(range);
    expect(options.queryKey).toEqual(['records', 'daily-totals', '2026-10-01', '2026-11-25']);
    const retry = options.retry as (failureCount: number, error: Error) => boolean;
    expect(retry(0, new UnauthorizedError())).toBe(false);
    expect(retry(0, new Error('down'))).toBe(true);
    expect(retry(1, new Error('down'))).toBe(false);
  });
});

describe('fetchBalances', () => {
  const balance = { date: '2026-10-31', accountId: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e11', balanceMinor: -1250 };
  const dates = ['2026-09-30', '2026-10-31'];

  it('asks for the dates in one comma-separated parameter and parses the balances', async () => {
    const { calls, fetchImpl } = recording(200, { balances: [balance] });

    await expect(fetchBalances(dates, undefined, fetchImpl)).resolves.toEqual({ balances: [balance] });

    expect(calls[0]?.url).toBe('/api/balances?at=2026-09-30%2C2026-10-31');
    expect(calls[0]?.init.method).toBeUndefined();
  });

  it('throws UnauthorizedError for a 401, and an error for a balance that is not whole', async () => {
    await expect(fetchBalances(dates, undefined, respond(401, apiError('UNAUTHORIZED')))).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(fetchBalances(dates, undefined, respond(200, { balances: [{ ...balance, balanceMinor: 0.5 }] }))).rejects.toThrow();
  });

  it('keeps its query under ["accounts"], so a record or an account change reloads it, and never retries a 401', () => {
    const options = balancesQuery(dates);
    expect(options.queryKey).toEqual(['accounts', 'balances', '2026-09-30', '2026-10-31']);
    const retry = options.retry as (failureCount: number, error: Error) => boolean;
    expect(retry(0, new UnauthorizedError())).toBe(false);
    expect(retry(0, new Error('down'))).toBe(true);
    expect(retry(1, new Error('down'))).toBe(false);
  });
});

describe('createRecord', () => {
  it('sends a JSON POST and parses the record', async () => {
    const { calls, fetchImpl } = recording(201, moneyRecord);

    await expect(createRecord(recordInput, fetchImpl)).resolves.toEqual(moneyRecord);

    expect(calls[0]?.url).toBe('/api/records');
    expect(calls[0]?.init.method).toBe('POST');
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(recordInput);
  });

  it('turns an error body into ApiRequestError, and a 401 into UnauthorizedError', async () => {
    const error = await createRecord(recordInput, respond(409, apiError('BEFORE_OPENING_DATE'))).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 409, body: { code: 'BEFORE_OPENING_DATE' } });
    await expect(createRecord(recordInput, respond(401, apiError('UNAUTHORIZED')))).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

describe('replaceRecord', () => {
  it('sends the whole record with PUT', async () => {
    const { calls, fetchImpl } = recording(200, moneyRecord);

    await expect(replaceRecord(moneyRecord.id, recordInput, fetchImpl)).resolves.toEqual(moneyRecord);

    expect(calls[0]?.url).toBe(`/api/records/${moneyRecord.id}`);
    expect(calls[0]?.init.method).toBe('PUT');
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(recordInput);
  });
});

describe('deleteRecord', () => {
  it('sends a DELETE with no body and no content-type, and accepts the 204', async () => {
    const { calls, fetchImpl } = recording(204);

    await expect(deleteRecord(moneyRecord.id, fetchImpl)).resolves.toBeUndefined();

    expect(calls[0]?.url).toBe(`/api/records/${moneyRecord.id}`);
    expect(calls[0]?.init.method).toBe('DELETE');
    expect(calls[0]?.init.body).toBeUndefined();
    // The API refuses a body that is labelled JSON and empty.
    expect(headerOf(calls[0]?.init ?? {}, 'content-type')).toBeNull();
  });

  it('throws ApiRequestError for a 404', async () => {
    await expect(deleteRecord(moneyRecord.id, recording(404, apiError('NOT_FOUND')).fetchImpl)).rejects.toBeInstanceOf(
      ApiRequestError,
    );
  });
});

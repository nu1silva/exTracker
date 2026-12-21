import { describe, expect, it } from 'vitest';
import { changeAnalyticsAddress, readAnalyticsAddress, recordsLinkFor } from '../src/analytics-address.ts';

const read = (search: string) => readAnalyticsAddress(new URLSearchParams(search));

describe('readAnalyticsAddress (D14)', () => {
  it('has the last 12 months and nothing else for an empty address', () => {
    expect(read('')).toEqual({ period: '12m', from: undefined, to: undefined, month: undefined, accountId: undefined, currency: undefined });
  });

  it('reads what is there', () => {
    expect(read('period=custom&from=2026-02&to=2026-05&month=2026-04&account=abc')).toEqual({
      period: 'custom',
      from: '2026-02',
      to: '2026-05',
      month: '2026-04',
      accountId: 'abc',
      currency: undefined,
    });
    expect(read('currency=USD').currency).toBe('USD');
  });

  it.each([
    ['an unknown period', 'period=week', 'period', '12m'],
    ['a month that is not one', 'month=2026-13', 'month', undefined],
    ['a month with a day', 'month=2026-04-01', 'month', undefined],
    ['a currency in lower case', 'currency=usd', 'currency', undefined],
    ['an empty account', 'account=', 'accountId', undefined],
    ['a from that is not a month', 'from=soon', 'from', undefined],
  ])('leaves out %s', (_name, search, key, expected) => {
    expect(read(search)[key as 'period']).toBe(expected);
  });
});

describe('changeAnalyticsAddress', () => {
  const params = new URLSearchParams('period=month&month=2026-04&record=new&record-kind=income');

  it('changes some parts, keeps the rest, and the record drawer’s parameters', () => {
    const next = changeAnalyticsAddress(params, { month: '2026-05' });
    expect(next.get('month')).toBe('2026-05');
    expect(next.get('period')).toBe('month');
    expect(next.get('record')).toBe('new');
    expect(next.get('record-kind')).toBe('income');
  });

  it('removes a part with null', () => {
    expect(changeAnalyticsAddress(params, { month: null }).has('month')).toBe(false);
  });

  it('does not change the address it was given', () => {
    changeAnalyticsAddress(params, { month: '2026-05' });
    expect(params.get('month')).toBe('2026-04');
  });

  it('shows an account or a currency, never both', () => {
    const withCurrency = new URLSearchParams('currency=USD');
    expect(changeAnalyticsAddress(withCurrency, { accountId: 'abc' }).toString()).toBe('account=abc');
    const withAccount = new URLSearchParams('account=abc');
    expect(changeAnalyticsAddress(withAccount, { currency: 'EUR' }).toString()).toBe('currency=EUR');
  });

  it('can clear both', () => {
    expect(changeAnalyticsAddress(new URLSearchParams('account=abc'), { accountId: null }).toString()).toBe('');
  });

  it('sets a custom range', () => {
    expect(changeAnalyticsAddress(new URLSearchParams(''), { period: 'custom', from: '2026-01', to: '2026-03' }).toString()).toBe(
      'period=custom&from=2026-01&to=2026-03',
    );
  });
});

describe('recordsLinkFor', () => {
  it('goes to the Records tab on the month, filtered to the category', () => {
    expect(recordsLinkFor('2026-11', 'cat-1', undefined)).toEqual({ pathname: '/records', search: '?month=2026-11&category=cat-1' });
  });

  it('keeps the account when one is shown', () => {
    expect(recordsLinkFor('2026-11', 'cat-1', 'acc-1').search).toBe('?month=2026-11&category=cat-1&account=acc-1');
  });
});

import { MONTH_PATTERN } from './dates.ts';

/** The periods the Analytics tab offers (D3 of phase 1.8), in the order of its menu. */
export const PERIOD_KINDS = ['12m', 'month', 'year', 'custom'] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];

export const PERIOD_LABELS: Record<PeriodKind, string> = {
  '12m': 'Last 12 months',
  month: 'This month',
  year: 'This year',
  custom: 'Custom range',
};

/**
 * What the Analytics tab keeps in its address (D14): the period, the month selected, and what is
 * shown, one account or all the accounts in one currency. Back and a shared link then keep them.
 * Chart or Table, and the category that is open, are how something is looked at and stay in the
 * page, as the Records tab's search text does. Nothing here is read as valid: the figures check it.
 */
export interface AnalyticsAddress {
  period: PeriodKind;
  /** A custom range's first and last month, `2026-01`. Only read when `period` is `custom`. */
  from: string | undefined;
  to: string | undefined;
  /** The month selected, `2026-10`. Without one, or outside the period, the last month is. */
  month: string | undefined;
  accountId: string | undefined;
  /** All the accounts in this currency. `accountId` wins when both are there. */
  currency: string | undefined;
}

const month = (value: string | null) => (value !== null && MONTH_PATTERN.test(value) ? value : undefined);

/** Reads the address. Anything that is not valid is left out, so the page falls back to its defaults. */
export function readAnalyticsAddress(params: URLSearchParams): AnalyticsAddress {
  const currency = params.get('currency');
  return {
    period: PERIOD_KINDS.find((candidate) => candidate === params.get('period')) ?? '12m',
    from: month(params.get('from')),
    to: month(params.get('to')),
    month: month(params.get('month')),
    accountId: params.get('account') || undefined,
    currency: currency !== null && /^[A-Z]{3}$/.test(currency) ? currency : undefined,
  };
}

/**
 * The address with some parts changed: `null` removes one, and anything left out stays, the record
 * drawer's parameters included. Showing an account and showing a currency are one choice, so the
 * one is dropped when the other is set.
 */
export function changeAnalyticsAddress(
  params: URLSearchParams,
  changes: {
    period?: PeriodKind;
    from?: string | null;
    to?: string | null;
    month?: string | null;
    accountId?: string | null;
    currency?: string | null;
  },
): URLSearchParams {
  const next = new URLSearchParams(params);
  const apply = (name: string, value: string | null | undefined) => {
    if (value === undefined) return;
    if (value === null) next.delete(name);
    else next.set(name, value);
  };
  apply('period', changes.period);
  apply('from', changes.from);
  apply('to', changes.to);
  apply('month', changes.month);
  if (typeof changes.accountId === 'string') next.delete('currency');
  if (typeof changes.currency === 'string') next.delete('account');
  apply('account', changes.accountId);
  apply('currency', changes.currency);
  return next;
}

/**
 * The Records tab on a month, filtered to a category, and to the account when one is shown: where
 * "See these records" goes. A category holds its subcategories' records there too (D9).
 */
export function recordsLinkFor(month: string, categoryId: string, accountId: string | undefined): { pathname: string; search: string } {
  const query = new URLSearchParams({ month, category: categoryId });
  if (accountId !== undefined) query.set('account', accountId);
  return { pathname: '/records', search: `?${query}` };
}

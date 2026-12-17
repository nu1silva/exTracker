import { MONTH_PATTERN, monthOf } from './dates.ts';

/** The month in the address; no month, or a malformed one, is the current month (D13). */
export function readBudgetsMonth(params: URLSearchParams, today: string): string {
  const month = params.get('month');
  return month !== null && MONTH_PATTERN.test(month) ? month : monthOf(today);
}

/**
 * What the Budgets tab keeps in its address when it goes to another budget or opens a form: the
 * month, when there is one in the address. Nothing else belongs to this tab, and the record
 * drawer's parameters are not carried over.
 */
export function budgetsSearch(params: URLSearchParams): string {
  const month = params.get('month');
  return month !== null && MONTH_PATTERN.test(month) ? `?month=${month}` : '';
}

/** The address of the tab, of a budget on it, or of a drawer over it, with the month kept. */
export function budgetTarget(
  search: string,
  where: { id?: string | undefined; drawer?: 'new' | 'edit' } = {},
): { pathname: string; search: string } {
  const base = where.id !== undefined ? `/budgets/${where.id}` : '/budgets';
  const path = where.drawer === 'new' ? '/budgets/new' : where.drawer === 'edit' ? `${base}/edit` : base;
  return { pathname: path, search };
}

/** The same address with another month, which keeps nothing but the month. */
export function budgetsSearchFor(month: string): string {
  return `?month=${month}`;
}

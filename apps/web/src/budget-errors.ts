import { ApiRequestError, UnauthorizedError } from './api.ts';
import { messageForAuthError, networkErrorMessage, unknownErrorMessage } from './auth-errors.ts';

/** A plain sentence for an error from adding, changing or deleting a budget. */
export function messageForBudgetError(error: unknown): string {
  if (error instanceof UnauthorizedError) return 'Your session has ended. Sign in again.';
  if (error instanceof ApiRequestError) {
    switch (error.body?.code) {
      case 'BUDGET_NAME_TAKEN':
        return 'You already have a budget with that name.';
      case 'CATEGORY_IN_BUDGET':
        return 'One of these categories is in another budget. Take it out of that one first.';
      case 'CATEGORY_NOT_FOUND':
        return 'One of these categories no longer exists. Choose again.';
      case 'CATEGORY_ARCHIVED':
        return 'One of these categories is archived. Restore it in Settings to add it to a budget.';
      case 'NOT_FOUND':
        return 'This budget no longer exists.';
      case 'INVALID_INPUT':
        // The form checks these first, so it means the form and the API disagree.
        return 'Some of the details are not valid. Check them and try again.';
      // The phase 1.1 messages for a wrong origin, and the plain fallback.
      default:
        return messageForAuthError({ code: error.body?.code, status: error.status });
    }
  }
  // fetch rejects with a TypeError when the network is down.
  return error instanceof TypeError ? networkErrorMessage : unknownErrorMessage;
}

/** Whether the API refused the name because the user already has a budget with it. */
export function isBudgetNameTaken(error: unknown): boolean {
  return error instanceof ApiRequestError && error.body?.code === 'BUDGET_NAME_TAKEN';
}

/** Whether the API refused the categories: one is in another budget, archived or gone. The form's list may be out of date. */
export function isCategoryRefused(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.body?.code === 'CATEGORY_IN_BUDGET' ||
      error.body?.code === 'CATEGORY_NOT_FOUND' ||
      error.body?.code === 'CATEGORY_ARCHIVED')
  );
}

/** Whether the budget is gone: someone deleted it in another tab. */
export function isBudgetMissing(error: unknown): boolean {
  return error instanceof ApiRequestError && error.body?.code === 'NOT_FOUND';
}

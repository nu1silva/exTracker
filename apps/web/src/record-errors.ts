import { ApiRequestError, UnauthorizedError } from './api.ts';
import { messageForAuthError, networkErrorMessage, unknownErrorMessage } from './auth-errors.ts';
import type { RecordFormField } from './record-form.ts';

/** A plain sentence for an error from adding, changing or deleting a record. */
export function messageForRecordError(error: unknown): string {
  if (error instanceof UnauthorizedError) return 'Your session has ended. Sign in again.';
  if (error instanceof ApiRequestError) {
    switch (error.body?.code) {
      case 'NOT_FOUND':
        return 'This record no longer exists.';
      case 'ACCOUNT_NOT_FOUND':
        return 'That account no longer exists. Choose another.';
      case 'CATEGORY_NOT_FOUND':
        return 'That category no longer exists, or is not for this kind of record. Choose another.';
      case 'BEFORE_OPENING_DATE':
        return "The date is on or before the account's opening date. Choose a later date.";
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

/** The field an error belongs to, or undefined when it belongs to the whole record. */
export function fieldForRecordError(error: unknown): RecordFormField | undefined {
  if (!(error instanceof ApiRequestError)) return undefined;
  switch (error.body?.code) {
    case 'ACCOUNT_NOT_FOUND':
      return 'accountId';
    case 'CATEGORY_NOT_FOUND':
      return 'categoryId';
    case 'BEFORE_OPENING_DATE':
      return 'date';
    default:
      return undefined;
  }
}

/** Whether the lists the form chooses from are out of date: an account or a category is gone, or an opening date moved. */
export function isStaleChoice(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.body?.code === 'ACCOUNT_NOT_FOUND' ||
      error.body?.code === 'CATEGORY_NOT_FOUND' ||
      error.body?.code === 'BEFORE_OPENING_DATE')
  );
}

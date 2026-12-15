import { ApiRequestError, UnauthorizedError } from './api.ts';
import { messageForAuthError, networkErrorMessage, unknownErrorMessage } from './auth-errors.ts';

/** A plain sentence for an error from adding, changing or deleting an account. */
export function messageForAccountError(error: unknown): string {
  if (error instanceof UnauthorizedError) return 'Your session has ended. Sign in again.';
  if (error instanceof ApiRequestError) {
    switch (error.body?.code) {
      case 'ACCOUNT_NAME_TAKEN':
        // An archived account keeps its name (D3), and it is out of the main list.
        return 'You already have an account with that name. An archived account may have it: rename that one, or restore it.';
      case 'NOT_FOUND':
        return 'This account no longer exists.';
      case 'RECORDS_BEFORE_OPENING_DATE':
        return 'This account has records on or before that date. Choose an earlier date.';
      case 'ACCOUNT_HAS_RECORDS':
        return 'This account has records, so it cannot be deleted. Archive it instead: it keeps its records and leaves the record form.';
      case 'ACCOUNT_NOT_EMPTY':
        return "This account's balance is not zero. Transfer what is left to another account, or record how it was spent, then archive it.";
      case 'ACCOUNT_ARCHIVED':
        return 'This account is archived. Restore it to change its opening balance or date.';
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

/** Whether the API refused to move the opening date, because the account has a record on or before it. */
export function isRecordsBeforeOpeningDate(error: unknown): boolean {
  return error instanceof ApiRequestError && error.body?.code === 'RECORDS_BEFORE_OPENING_DATE';
}

/** Whether the API refused to delete the account, because records use it. */
export function isAccountInUse(error: unknown): boolean {
  return error instanceof ApiRequestError && error.body?.code === 'ACCOUNT_HAS_RECORDS';
}

/** Whether the API refused the name because the user already has an account with it. */
export function isNameTaken(error: unknown): boolean {
  return error instanceof ApiRequestError && error.body?.code === 'ACCOUNT_NAME_TAKEN';
}

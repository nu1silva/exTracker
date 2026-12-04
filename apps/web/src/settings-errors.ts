import { ApiRequestError, UnauthorizedError } from './api.ts';
import { messageForAuthError, networkErrorMessage, unknownErrorMessage } from './auth-errors.ts';

/** A plain sentence for an error from saving the profile. */
export function messageForProfileError(error: unknown): string {
  if (error instanceof UnauthorizedError) return 'Your session has ended. Sign in again.';
  if (error instanceof ApiRequestError) {
    // The form checks the fields first, so this means the form and the API disagree.
    if (error.body?.code === 'INVALID_INPUT') return 'Some of the details are not valid. Check them and try again.';
    // The phase 1.1 messages for a wrong origin, and the plain fallback.
    return messageForAuthError({ code: error.body?.code, status: error.status });
  }
  // fetch rejects with a TypeError when the network is down.
  return error instanceof TypeError ? networkErrorMessage : unknownErrorMessage;
}

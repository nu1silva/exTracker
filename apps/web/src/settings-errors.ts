import { ApiRequestError, UnauthorizedError } from './api.ts';
import { AuthRequestError } from './auth-actions.ts';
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

// The sign-in page says "The email or password is wrong.", which does not fit a person who is
// already signed in and typed one password.
function messageForPasswordAction(error: unknown, wrongPassword: string): string {
  if (error instanceof UnauthorizedError) return 'Your session has ended. Sign in again.';
  if (error instanceof AuthRequestError) {
    if (error.code === 'INVALID_PASSWORD') return wrongPassword;
    if (error.code === 'PASSWORD_REQUIRED') return 'Enter your password.';
    // The length messages, the phase 1.1 ones for a wrong origin, 429 and the plain fallback.
    return messageForAuthError({ code: error.code, status: error.status });
  }
  return error instanceof TypeError ? networkErrorMessage : unknownErrorMessage;
}

/** A plain sentence for an error from changing the password. */
export function messageForPasswordChangeError(error: unknown): string {
  return messageForPasswordAction(error, 'Your current password is wrong.');
}

/** A plain sentence for an error from signing out the other devices. */
export function messageForSignOutOthersError(error: unknown): string {
  return messageForPasswordAction(error, unknownErrorMessage);
}

/** A plain sentence for an error from deleting the user. */
export function messageForDeleteUserError(error: unknown): string {
  return messageForPasswordAction(error, 'That password is wrong.');
}

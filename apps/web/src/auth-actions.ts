import { UnauthorizedError } from './api.ts';
import type { AuthClient } from './auth-client.ts';
import type { AuthErrorLike } from './auth-errors.ts';

/** Better Auth answered with an error other than 401: a wrong password, a limit, a refusal. */
export class AuthRequestError extends Error {
  override name = 'AuthRequestError';
  readonly code: string | undefined;
  readonly status: number;

  constructor(error: AuthErrorLike & { message?: string | undefined }) {
    super(error.message ?? `Better Auth answered HTTP ${error.status ?? 'error'}`);
    this.code = error.code;
    this.status = error.status ?? 0;
  }
}

type ClientResult = { error: (AuthErrorLike & { message?: string | undefined }) | null };

// Better Auth's client returns `{ error }` instead of throwing. Throw the same errors as the
// fetchers in api.ts, so a 401 reaches `onSessionEnded` and the pages read errors one way. A
// network failure rejects with a TypeError, which the client does not catch.
async function succeeded(request: Promise<ClientResult>): Promise<void> {
  const { error } = await request;
  if (!error) return;
  if (error.status === 401) throw new UnauthorizedError();
  throw new AuthRequestError(error);
}

/**
 * Changes the password. Every other device is signed out, always: the usual reason to change a
 * password is that someone else may know it. This device gets a new session and stays signed in.
 */
export function changePassword(
  client: AuthClient,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  return succeeded(client.changePassword({ ...input, revokeOtherSessions: true }));
}

/** For a lost phone, without changing the password. This device stays signed in. */
export function signOutOtherDevices(client: AuthClient): Promise<void> {
  return succeeded(client.revokeOtherSessions());
}

/**
 * Deletes the signed-in user: the sign-in, the sessions and every money account. The API refuses
 * it without the password. The cookies are cleared, so the person is signed out.
 */
export function deleteUser(client: AuthClient, password: string): Promise<void> {
  return succeeded(client.deleteUser({ password }));
}

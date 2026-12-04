import { describe, expect, it } from 'vitest';
import { UnauthorizedError } from '../src/api.ts';
import { AuthRequestError, changePassword, deleteUser, signOutOtherDevices } from '../src/auth-actions.ts';
import { makeAuthClient } from '../src/auth-client.ts';

interface SentRequest {
  url: string;
  method: string;
  contentType: string | null;
  body: string;
}

/** A fake fetch that records what the client sends and answers with one fixed response. */
function fakeClient(status: number, body: unknown) {
  const sent: SentRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    sent.push({ url: request.url, method: request.method, contentType: request.headers.get('content-type'), body: await request.text() });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { client: makeAuthClient({ fetchImpl, baseURL: 'http://localhost:5173' }), sent };
}

const unauthorized = { code: 'UNAUTHORIZED', message: 'Unauthorized' };

describe('changePassword', () => {
  const input = { currentPassword: 'the old password', newPassword: 'a brand new password' };

  it('posts both passwords to /api/auth/change-password and always signs the other devices out', async () => {
    const { client, sent } = fakeClient(200, { token: 't', user: {} });

    await expect(changePassword(client, input)).resolves.toBeUndefined();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: 'http://localhost:5173/api/auth/change-password', method: 'POST', contentType: 'application/json' });
    expect(JSON.parse(sent[0]!.body)).toEqual({ ...input, revokeOtherSessions: true });
  });

  it('throws UnauthorizedError for a 401', async () => {
    const { client } = fakeClient(401, unauthorized);

    await expect(changePassword(client, input)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('throws an AuthRequestError with Better Auth’s code and status for a 400', async () => {
    const { client } = fakeClient(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' });

    const error = await changePassword(client, input).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AuthRequestError);
    expect(error).toMatchObject({ code: 'INVALID_PASSWORD', status: 400 });
  });

  it('keeps the status of a 429, which has no code', async () => {
    const { client } = fakeClient(429, { message: 'Too many requests. Please try again later.' });

    await expect(changePassword(client, input)).rejects.toMatchObject({ status: 429, code: undefined });
  });
});

describe('signOutOtherDevices', () => {
  it('posts to /api/auth/revoke-other-sessions', async () => {
    const { client, sent } = fakeClient(200, { status: true });

    await expect(signOutOtherDevices(client)).resolves.toBeUndefined();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: 'http://localhost:5173/api/auth/revoke-other-sessions', method: 'POST' });
  });

  it('throws UnauthorizedError for a 401 and AuthRequestError for other errors', async () => {
    await expect(signOutOtherDevices(fakeClient(401, unauthorized).client)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(signOutOtherDevices(fakeClient(403, { code: 'INVALID_ORIGIN', message: 'Invalid origin' }).client)).rejects.toMatchObject({
      code: 'INVALID_ORIGIN',
      status: 403,
    });
  });
});

describe('deleteUser', () => {
  it('posts the password to /api/auth/delete-user', async () => {
    const { client, sent } = fakeClient(200, { success: true, message: 'User deleted' });

    await expect(deleteUser(client, 'my password')).resolves.toBeUndefined();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: 'http://localhost:5173/api/auth/delete-user', method: 'POST', contentType: 'application/json' });
    expect(JSON.parse(sent[0]!.body)).toEqual({ password: 'my password' });
  });

  it('throws UnauthorizedError for a 401', async () => {
    await expect(deleteUser(fakeClient(401, unauthorized).client, 'x')).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('throws an AuthRequestError with the code for PASSWORD_REQUIRED and INVALID_PASSWORD', async () => {
    await expect(
      deleteUser(fakeClient(400, { code: 'PASSWORD_REQUIRED', message: 'Enter your password.' }).client, 'x'),
    ).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED', status: 400 });
    await expect(
      deleteUser(fakeClient(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' }).client, 'x'),
    ).rejects.toMatchObject({ code: 'INVALID_PASSWORD', status: 400 });
  });
});

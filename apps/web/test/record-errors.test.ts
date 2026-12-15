import { describe, expect, it } from 'vitest';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { fieldForRecordError, isStaleChoice, messageForRecordError } from '../src/record-errors.ts';

const apiError = (status: number, code: string) => new ApiRequestError(status, { code, message: 'machine words' });

describe('messageForRecordError', () => {
  it.each([
    ['NOT_FOUND', 404, 'This record no longer exists.'],
    ['ACCOUNT_NOT_FOUND', 404, 'That account no longer exists. Choose another.'],
    [
      'CATEGORY_NOT_FOUND',
      404,
      'That category no longer exists, or is not for this kind of record. Choose another.',
    ],
    ['BEFORE_OPENING_DATE', 409, "The date is on or before the account's opening date. Choose a later date."],
    ['ACCOUNT_ARCHIVED', 409, 'That account is archived. Choose another, or restore it on the Accounts tab.'],
    ['CATEGORY_ARCHIVED', 409, 'That category is archived. Choose another, or restore it in Settings.'],
    ['INVALID_INPUT', 400, 'Some of the details are not valid. Check them and try again.'],
  ])('says what %s means', (code, status, message) => {
    expect(messageForRecordError(apiError(status, code))).toBe(message);
  });

  it('uses the sign-in message for a wrong origin', () => {
    expect(messageForRecordError(apiError(403, 'INVALID_ORIGIN'))).toMatch(/only accepts sign-ins from the address/);
  });

  it('falls back to a plain sentence for an unknown code, or none, and never shows the API’s words', () => {
    expect(messageForRecordError(apiError(500, 'INTERNAL_SERVER_ERROR'))).toBe('Something went wrong. Try again.');
    expect(messageForRecordError(new ApiRequestError(502, undefined))).toBe('Something went wrong. Try again.');
    expect(messageForRecordError(new Error('boom'))).toBe('Something went wrong. Try again.');
  });

  it('says so when the session ended, and when the network is down', () => {
    expect(messageForRecordError(new UnauthorizedError())).toBe('Your session has ended. Sign in again.');
    expect(messageForRecordError(new TypeError('Failed to fetch'))).toMatch(/Cannot reach exTracker/);
  });
});

describe('fieldForRecordError', () => {
  it('puts the codes about a choice and a date on their field', () => {
    expect(fieldForRecordError(apiError(404, 'ACCOUNT_NOT_FOUND'))).toBe('accountId');
    expect(fieldForRecordError(apiError(404, 'CATEGORY_NOT_FOUND'))).toBe('categoryId');
    expect(fieldForRecordError(apiError(409, 'BEFORE_OPENING_DATE'))).toBe('date');
    expect(fieldForRecordError(apiError(409, 'ACCOUNT_ARCHIVED'))).toBe('accountId');
    expect(fieldForRecordError(apiError(409, 'CATEGORY_ARCHIVED'))).toBe('categoryId');
  });

  it('leaves every other error to the whole form', () => {
    expect(fieldForRecordError(apiError(404, 'NOT_FOUND'))).toBeUndefined();
    expect(fieldForRecordError(apiError(400, 'INVALID_INPUT'))).toBeUndefined();
    expect(fieldForRecordError(new TypeError('Failed to fetch'))).toBeUndefined();
    expect(fieldForRecordError(new UnauthorizedError())).toBeUndefined();
  });
});

describe('isStaleChoice', () => {
  it('is true when the accounts or categories the form chose from are out of date', () => {
    expect(isStaleChoice(apiError(404, 'ACCOUNT_NOT_FOUND'))).toBe(true);
    expect(isStaleChoice(apiError(404, 'CATEGORY_NOT_FOUND'))).toBe(true);
    expect(isStaleChoice(apiError(409, 'BEFORE_OPENING_DATE'))).toBe(true);
  });

  it('is true when an account or a category was archived, so it leaves the form once fetched again', () => {
    expect(isStaleChoice(apiError(409, 'ACCOUNT_ARCHIVED'))).toBe(true);
    expect(isStaleChoice(apiError(409, 'CATEGORY_ARCHIVED'))).toBe(true);
  });

  it('is false for the rest', () => {
    expect(isStaleChoice(apiError(404, 'NOT_FOUND'))).toBe(false);
    expect(isStaleChoice(new ApiRequestError(500, undefined))).toBe(false);
    expect(isStaleChoice(new Error('x'))).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USER_NAME_MAX_LENGTH,
  changePasswordFormSchema,
  deleteUserInputSchema,
  meResponseSchema,
  signInInputSchema,
  signUpInputSchema,
  updateMeInputSchema,
  userNameSchema,
} from '../src/auth.ts';

const email = 'sam@example.com';
const passwordOfLength = (length: number) => 'x'.repeat(length);

describe.each([
  ['signUpInputSchema', signUpInputSchema, { name: 'Sam' }],
  ['signInInputSchema', signInInputSchema, {}],
] as const)('%s', (_name, schema, extra) => {
  it('accepts passwords at both length limits', () => {
    expect(schema.safeParse({ ...extra, email, password: passwordOfLength(PASSWORD_MIN_LENGTH) }).success).toBe(true);
    expect(schema.safeParse({ ...extra, email, password: passwordOfLength(PASSWORD_MAX_LENGTH) }).success).toBe(true);
  });

  it('rejects passwords outside the length limits', () => {
    expect(schema.safeParse({ ...extra, email, password: passwordOfLength(PASSWORD_MIN_LENGTH - 1) }).success).toBe(false);
    expect(schema.safeParse({ ...extra, email, password: passwordOfLength(PASSWORD_MAX_LENGTH + 1) }).success).toBe(false);
  });

  it('trims the email and rejects one that is not an address', () => {
    const password = passwordOfLength(PASSWORD_MIN_LENGTH);
    expect(schema.parse({ ...extra, email: `  ${email} `, password }).email).toBe(email);
    expect(schema.safeParse({ ...extra, email: 'not-an-email', password }).success).toBe(false);
  });
});

describe('signUpInputSchema', () => {
  it('requires a name of 1 to 100 characters', () => {
    const password = passwordOfLength(PASSWORD_MIN_LENGTH);
    expect(signUpInputSchema.safeParse({ name: '  ', email, password }).success).toBe(false);
    expect(signUpInputSchema.safeParse({ name: 'x'.repeat(101), email, password }).success).toBe(false);
  });
});

describe('userNameSchema', () => {
  it('trims the name and accepts 1 to 100 characters', () => {
    expect(userNameSchema.parse('  Sam  ')).toBe('Sam');
    expect(userNameSchema.safeParse('x'.repeat(USER_NAME_MAX_LENGTH)).success).toBe(true);
  });

  it('refuses an empty name, a blank one and one that is too long', () => {
    expect(userNameSchema.safeParse('').success).toBe(false);
    expect(userNameSchema.safeParse('   ').success).toBe(false);
    expect(userNameSchema.safeParse('x'.repeat(USER_NAME_MAX_LENGTH + 1)).success).toBe(false);
  });

  it('refuses a NUL character, which Postgres cannot store', () => {
    expect(userNameSchema.safeParse('Sa\u0000m').success).toBe(false);
  });

  it('is what sign-up checks too', () => {
    const password = passwordOfLength(PASSWORD_MIN_LENGTH);
    expect(signUpInputSchema.safeParse({ name: 'Sa\u0000m', email, password }).success).toBe(false);
  });
});

describe('updateMeInputSchema', () => {
  it('accepts each field alone, all three together, and nothing', () => {
    expect(updateMeInputSchema.parse({ name: ' Sam ' })).toEqual({ name: 'Sam' });
    expect(updateMeInputSchema.parse({ baseCurrency: 'USD' })).toEqual({ baseCurrency: 'USD' });
    expect(updateMeInputSchema.parse({ locale: 'de-DE' })).toEqual({ locale: 'de-DE' });
    expect(updateMeInputSchema.parse({ name: 'Sam', baseCurrency: 'USD', locale: 'en-US' })).toEqual({
      name: 'Sam',
      baseCurrency: 'USD',
      locale: 'en-US',
    });
    expect(updateMeInputSchema.parse({})).toEqual({});
  });

  it('refuses a currency that is not in the table, and one in the wrong case', () => {
    for (const baseCurrency of ['eur', 'BGN', 'XAU', 'EURO', '']) {
      expect(updateMeInputSchema.safeParse({ baseCurrency }).success, baseCurrency).toBe(false);
    }
  });

  it('refuses a locale that is not BCP 47', () => {
    for (const locale of ['not a locale', '', 'en_IE']) {
      expect(updateMeInputSchema.safeParse({ locale }).success, locale).toBe(false);
    }
  });

  it('refuses a bad name', () => {
    for (const name of ['', '  ', 'x'.repeat(USER_NAME_MAX_LENGTH + 1), 'Sa\u0000m']) {
      expect(updateMeInputSchema.safeParse({ name }).success).toBe(false);
    }
  });

  it('refuses any other key, so a body cannot change the email, the id or the owner', () => {
    for (const key of ['email', 'id', 'userId', 'image']) {
      expect(updateMeInputSchema.safeParse({ name: 'Sam', [key]: 'x' }).success, key).toBe(false);
    }
  });
});

describe('changePasswordFormSchema', () => {
  const valid = {
    currentPassword: 'the old password',
    newPassword: 'a brand new password',
    repeatPassword: 'a brand new password',
  };

  it('accepts a form with matching new passwords that differ from the current one', () => {
    expect(changePasswordFormSchema.safeParse(valid).success).toBe(true);
  });

  const issuesOf = (form: unknown) => {
    const result = changePasswordFormSchema.safeParse(form);
    return result.success ? [] : result.error.issues.map((issue) => [issue.path.join('.'), issue.message]);
  };

  it('puts a mismatch on the repeat field', () => {
    expect(issuesOf({ ...valid, repeatPassword: 'something else entirely' })).toEqual([
      ['repeatPassword', 'The passwords do not match'],
    ]);
  });

  it('puts a reused password on the new field', () => {
    const same = 'the old password';
    expect(issuesOf({ ...valid, currentPassword: same, newPassword: same, repeatPassword: same })).toEqual([
      ['newPassword', 'Choose a password you are not using now'],
    ]);
  });

  it('asks for the current password and applies the length rules to the new one', () => {
    expect(issuesOf({ ...valid, currentPassword: '' })).toEqual([['currentPassword', 'Enter your current password']]);
    expect(issuesOf({ ...valid, newPassword: 'short', repeatPassword: 'short' })).toEqual([
      ['newPassword', `Use at least ${PASSWORD_MIN_LENGTH} characters`],
    ]);
    expect(changePasswordFormSchema.safeParse({ ...valid, currentPassword: 'x'.repeat(PASSWORD_MAX_LENGTH + 1) }).success).toBe(false);
  });
});

describe('deleteUserInputSchema', () => {
  it('needs a password of 1 to 128 characters', () => {
    expect(deleteUserInputSchema.safeParse({ password: 'x' }).success).toBe(true);
    expect(deleteUserInputSchema.safeParse({ password: 'x'.repeat(PASSWORD_MAX_LENGTH) }).success).toBe(true);
    expect(deleteUserInputSchema.safeParse({ password: '' }).success).toBe(false);
    expect(deleteUserInputSchema.safeParse({ password: 'x'.repeat(PASSWORD_MAX_LENGTH + 1) }).success).toBe(false);
    expect(deleteUserInputSchema.safeParse({}).success).toBe(false);
  });

  it('ignores other keys, such as the callback URL Better Auth also accepts', () => {
    expect(deleteUserInputSchema.safeParse({ password: 'x', callbackURL: '/' }).success).toBe(true);
  });
});

describe('meResponseSchema', () => {
  const me = {
    id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10',
    name: 'Sam',
    email,
    baseCurrency: 'EUR',
    locale: 'en-IE',
  };

  it('accepts a user', () => {
    expect(meResponseSchema.parse(me)).toEqual(me);
  });

  it('refuses an unknown currency', () => {
    expect(meResponseSchema.safeParse({ ...me, baseCurrency: 'XYZ' }).success).toBe(false);
  });
});

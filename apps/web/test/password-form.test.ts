import { describe, expect, it } from 'vitest';
import { emptyPasswordForm, validatePasswordForm } from '../src/password-form.ts';

const valid = {
  currentPassword: 'the old password',
  newPassword: 'a brand new password',
  repeatPassword: 'a brand new password',
};

describe('validatePasswordForm', () => {
  it('passes matching new passwords and sends only the current and the new one', () => {
    expect(validatePasswordForm(valid)).toEqual({
      input: { currentPassword: 'the old password', newPassword: 'a brand new password' },
    });
  });

  it('puts a mismatch on the repeat field', () => {
    expect(validatePasswordForm({ ...valid, repeatPassword: 'something else' })).toEqual({
      errors: { repeatPassword: 'The passwords do not match' },
    });
  });

  it('puts a reused password on the new field', () => {
    const same = 'the old password';
    expect(validatePasswordForm({ currentPassword: same, newPassword: same, repeatPassword: same })).toEqual({
      errors: { newPassword: 'Choose a password you are not using now' },
    });
  });

  it('asks for every field, each on its own', () => {
    expect(validatePasswordForm(emptyPasswordForm)).toMatchObject({
      errors: { currentPassword: 'Enter your current password', newPassword: 'Use at least 12 characters' },
    });
  });
});

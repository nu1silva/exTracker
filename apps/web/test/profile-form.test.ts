import { describe, expect, it } from 'vitest';
import { profileFormFrom, validateProfileForm } from '../src/profile-form.ts';

const user = {
  id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10',
  name: 'Sam de Vries',
  email: 'sam@example.com',
  baseCurrency: 'EUR',
  locale: 'en-IE',
};

describe('profileFormFrom', () => {
  it('holds the three fields the user can change, and not the email', () => {
    expect(profileFormFrom(user)).toEqual({ name: 'Sam de Vries', baseCurrency: 'EUR', locale: 'en-IE' });
  });
});

describe('validateProfileForm', () => {
  const values = profileFormFrom(user);

  it('passes valid values, with the name trimmed', () => {
    expect(validateProfileForm({ ...values, name: '  Samantha  ', baseCurrency: 'USD', locale: 'en-US' })).toEqual({
      input: { name: 'Samantha', baseCurrency: 'USD', locale: 'en-US' },
    });
  });

  it('puts each field’s error on that field, with the shared message', () => {
    expect(validateProfileForm({ ...values, name: '   ' })).toEqual({ errors: { name: 'Enter your name' } });
    expect(validateProfileForm({ ...values, name: 'x'.repeat(101) })).toEqual({
      errors: { name: 'Use at most 100 characters' },
    });
    expect(validateProfileForm({ ...values, baseCurrency: 'XYZ' })).toEqual({ errors: { baseCurrency: 'Unknown currency code' } });
    expect(validateProfileForm({ ...values, locale: 'not a locale' })).toEqual({
      errors: { locale: 'Use a BCP 47 locale, such as en-IE' },
    });
  });

  it('reports every field that fails, not only the first', () => {
    expect(validateProfileForm({ name: '', baseCurrency: 'eur', locale: '' })).toMatchObject({
      errors: { name: expect.any(String), baseCurrency: expect.any(String), locale: expect.any(String) },
    });
  });
});

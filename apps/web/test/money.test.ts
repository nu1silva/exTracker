import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_MINOR } from '@extracker/shared';
import { formatMoney, formatPlainAmount, formatTotals, formatWholeMoney, parseAmount } from '../src/money.ts';

function minor(text: string, currency = 'EUR', locale = 'en-IE') {
  const result = parseAmount(text, currency, locale);
  return result.ok ? result.minor : `error: ${result.error}`;
}

function error(text: string, currency = 'EUR', locale = 'en-IE') {
  const result = parseAmount(text, currency, locale);
  return result.ok ? `ok: ${result.minor}` : result.error;
}

describe('parseAmount', () => {
  it.each([
    ['2140', 214000],
    ['2140.00', 214000],
    ['2,140.00', 214000],
    ['2.140,00', 214000],
    ['2 140,00', 214000],
    ['2 140,00', 214000],
    ['2 140,00', 214000],
    ['2140,5', 214050],
    ['2140.5', 214050],
    ['0', 0],
    ['0,05', 5],
    ['.5', 50],
    ['1.234.567,89', 123456789],
    ['1,234,567.89', 123456789],
    ['1,234,567', 123456700],
  ])('reads %j as %d minor units', (text, expected) => {
    expect(minor(text)).toBe(expected);
  });

  it('reads a negative amount with - or the true minus sign', () => {
    expect(minor('-12.30')).toBe(-1230);
    expect(minor('−12.30')).toBe(-1230);
    expect(minor('- 12,30')).toBe(-1230);
  });

  it('does not make zero negative', () => {
    expect(Object.is(minor('-0'), -0)).toBe(false);
    expect(minor('-0.00')).toBe(0);
  });

  it('reads 2,14 as 2.14: a thousands separator needs three digits after it', () => {
    expect(minor('2,14')).toBe(214);
    expect(minor('2.1')).toBe(210);
  });

  describe('three digits after one separator, which the locale decides (D15)', () => {
    it('refuses 12.345 for euros in en-IE, where the dot is the decimal mark', () => {
      expect(error('12.345')).toBe('Use at most 2 decimals for EUR');
    });

    it('reads 12.345 as twelve thousand in nl-NL, where the dot groups thousands', () => {
      expect(minor('12.345', 'EUR', 'nl-NL')).toBe(1234500);
    });

    it('reads 12,345 as twelve thousand in en-IE, where the comma groups thousands', () => {
      expect(minor('12,345')).toBe(1234500);
    });

    it('refuses 12,345 for euros in nl-NL, where the comma is the decimal mark', () => {
      expect(error('12,345', 'EUR', 'nl-NL')).toBe('Use at most 2 decimals for EUR');
    });

    it('refuses a group that is not three digits', () => {
      expect(error('1234.567', 'EUR', 'nl-NL')).toMatch(/^Enter an amount/);
    });
  });

  describe('currencies with other minor units', () => {
    it('reads JPY as whole units: 1,234 is 1234, and 1.5 is refused', () => {
      expect(minor('1,234', 'JPY')).toBe(1234);
      expect(minor('1234', 'JPY')).toBe(1234);
      expect(error('1.5', 'JPY')).toBe('JPY has no decimals');
    });

    it('reads BHD with three decimals: 1.234 is 1234 fils in en-IE', () => {
      expect(minor('1.234', 'BHD')).toBe(1234);
      expect(minor('1.5', 'BHD')).toBe(1500);
      expect(error('1.2345', 'BHD')).toBe('Use at most 3 decimals for BHD');
    });
  });

  it.each(['abc', '12abc', '1 2 a', '€12', '--5', '12-', '+5', '1.2.3', '1,2,3', '12.', ',', '.', '1.234,567.89', '12,34,56', '12e3'])(
    'refuses %j',
    (text) => {
      expect(error(text)).toMatch(/^(Enter an amount|Use at most)/);
    },
  );

  it('asks for an amount when the field is empty, and suggests 0', () => {
    expect(error('')).toBe('Enter an amount. Use 0 for an account with nothing in it.');
    expect(error('   ')).toBe('Enter an amount. Use 0 for an account with nothing in it.');
  });

  it('refuses amounts above the limit, in both directions, and accepts the limit', () => {
    expect(minor('99999999999.99')).toBe(MAX_AMOUNT_MINOR);
    expect(minor('-99999999999.99')).toBe(-MAX_AMOUNT_MINOR);
    expect(error('100000000000.00')).toBe('That amount is too large');
    expect(error('-100000000000')).toBe('That amount is too large');
    expect(error('9'.repeat(40))).toBe('That amount is too large');
  });

  it('refuses more decimals than the currency has', () => {
    expect(error('1.234')).toBe('Use at most 2 decimals for EUR');
    expect(error('1,2345')).toBe('Use at most 2 decimals for EUR');
  });

  describe('as the edit form writes it back', () => {
    const locales = ['en-IE', 'nl-NL', 'de-DE', 'fr-FR', 'en-US', 'ar-EG', 'hi-IN'];
    const currencies = ['EUR', 'JPY', 'BHD', 'USD', 'HUF'];
    const amounts = [0, 5, 50, 214000, 214050, -1230, 1234567, -1234567, 99999999999, MAX_AMOUNT_MINOR, -MAX_AMOUNT_MINOR];

    it.each(locales)('reads back what formatPlainAmount wrote in %s', (locale) => {
      for (const currency of currencies) {
        for (const amount of amounts) {
          const text = formatPlainAmount(amount, currency, locale);
          expect(parseAmount(text, currency, locale), `${text} (${currency}, ${locale})`).toEqual({ ok: true, minor: amount });
        }
      }
    });
  });
});

describe('formatPlainAmount', () => {
  it('writes the locale decimal mark, with no grouping and no symbol', () => {
    expect(formatPlainAmount(214050, 'EUR', 'en-IE')).toBe('2140.50');
    expect(formatPlainAmount(214050, 'EUR', 'nl-NL')).toBe('2140,50');
    expect(formatPlainAmount(-5, 'EUR', 'en-IE')).toBe('-0.05');
    expect(formatPlainAmount(1234, 'JPY', 'en-IE')).toBe('1234');
    expect(formatPlainAmount(1234, 'BHD', 'en-IE')).toBe('1.234');
  });
});

describe('formatMoney', () => {
  it('shows euros with two decimals and grouping', () => {
    expect(formatMoney(214000, 'EUR', 'en-IE')).toBe('€2,140.00');
    expect(formatMoney(0, 'EUR', 'en-IE')).toBe('€0.00');
    expect(formatMoney(5, 'EUR', 'en-IE')).toBe('€0.05');
  });

  it('puts the true minus sign in front of the symbol', () => {
    expect(formatMoney(-1230, 'EUR', 'en-IE')).toBe('−€12.30');
    expect(formatMoney(-1230, 'USD', 'en-IE')).toBe('−US$12.30');
  });

  it('follows the locale for grouping and the symbol position', () => {
    expect(formatMoney(214050, 'EUR', 'nl-NL')).toMatch(/^€\s2\.140,50$/);
    expect(formatMoney(214050, 'EUR', 'de-DE')).toBe('2.140,50 €');
  });

  it('uses the minor units of ISO 4217 and not Intl’s own', () => {
    expect(formatMoney(1234, 'JPY', 'en-IE')).toBe('JP¥1,234');
    // Intl alone shows no decimals for HUF.
    expect(formatMoney(123456, 'HUF', 'en-IE')).toBe('HUF 1,234.56');
    expect(formatMoney(1234, 'BHD', 'en-IE')).toMatch(/1\.234$/);
  });

  it('shows the largest amount exactly', () => {
    expect(formatMoney(MAX_AMOUNT_MINOR, 'EUR', 'en-IE')).toBe('€99,999,999,999.99');
    expect(formatMoney(-MAX_AMOUNT_MINOR, 'EUR', 'en-IE')).toBe('−€99,999,999,999.99');
    // A sum of many accounts, beyond one amount's limit, is still exact.
    expect(formatMoney(2 * MAX_AMOUNT_MINOR, 'EUR', 'en-IE')).toBe('€199,999,999,999.98');
  });
});

describe('formatTotals', () => {
  const eur = { currency: 'EUR', balanceMinor: 222550 };
  const usd = { currency: 'USD', balanceMinor: 31000 };
  const gbp = { currency: 'GBP', balanceMinor: -500 };

  it('shows one currency alone', () => {
    expect(formatTotals([eur], 'en-IE')).toBe('€2,225.50');
  });

  it('joins two with "and"', () => {
    expect(formatTotals([eur, usd], 'en-IE')).toBe('€2,225.50 and US$310.00');
  });

  it('joins three with commas and "and"', () => {
    expect(formatTotals([eur, usd, gbp], 'en-IE')).toBe('€2,225.50, US$310.00 and −£5.00');
  });

  it('is empty without totals', () => {
    expect(formatTotals([], 'en-IE')).toBe('');
  });
});

describe('formatWholeMoney', () => {
  it('has no decimals, for the labels of an axis', () => {
    expect(formatWholeMoney(200000, 'EUR', 'en-IE')).toBe('€2,000');
    expect(formatWholeMoney(0, 'EUR', 'en-IE')).toBe('€0');
    expect(formatWholeMoney(500, 'EUR', 'en-IE')).toBe('€5');
  });

  it('writes a true minus sign for an amount below zero', () => {
    expect(formatWholeMoney(-50000, 'EUR', 'en-IE')).toBe('−€500');
  });

  it('reads the decimals of the currency from the table, and keeps the largest amount exact', () => {
    expect(formatWholeMoney(2000, 'JPY', 'en-IE')).toBe('JP¥2,000');
    expect(formatWholeMoney(2000, 'KWD', 'en-IE')).toBe('KWD\u00a02');
    expect(formatWholeMoney(9_999_999_999_900, 'EUR', 'en-IE')).toBe('€99,999,999,999');
  });

  it('uses the locale’s grouping', () => {
    expect(formatWholeMoney(123456700, 'EUR', 'de-DE')).toBe('1.234.567\u00a0€');
  });
});

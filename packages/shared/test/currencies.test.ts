import { describe, expect, it } from 'vitest';
import { CURRENCY_MINOR_UNITS, currencyMinorUnits } from '../src/currencies.ts';
import { currencyCodeSchema } from '../src/settings.ts';

describe('CURRENCY_MINOR_UNITS', () => {
  it('has the 155 codes of ISO 4217 List One that have minor units and are not funds', () => {
    expect(Object.keys(CURRENCY_MINOR_UNITS)).toHaveLength(155);
  });

  it('only has three-letter codes with 0 to 3 minor units', () => {
    for (const [code, units] of Object.entries(CURRENCY_MINOR_UNITS)) {
      expect(code).toMatch(/^[A-Z]{3}$/);
      expect([0, 1, 2, 3]).toContain(units);
    }
  });

  it('groups the exceptions as ISO does', () => {
    const entries = Object.entries(CURRENCY_MINOR_UNITS);
    const codesWith = (units: number) =>
      entries
        .filter(([, u]) => u === units)
        .map(([code]) => code)
        .sort();
    expect(codesWith(0)).toEqual(
      ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'].sort(),
    );
    expect(codesWith(3)).toEqual(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);
    expect(codesWith(1)).toEqual([]);
  });

  it('gives the ISO answer where Intl differs', () => {
    // Node 26's Intl gives HUF, COP and IDR no decimals.
    expect(CURRENCY_MINOR_UNITS).toMatchObject({ EUR: 2, USD: 2, JPY: 0, BHD: 3, HUF: 2, COP: 2, IDR: 2, IQD: 3 });
  });

  it('leaves out funds, metals and testing codes, and has the newer codes', () => {
    for (const code of ['CLF', 'UYI', 'UYW', 'XAU', 'XAG', 'XDR', 'XTS', 'XXX']) {
      expect(CURRENCY_MINOR_UNITS).not.toHaveProperty(code);
    }
    expect(CURRENCY_MINOR_UNITS).toHaveProperty('VED');
  });

  it('leaves out codes ISO has withdrawn, which Intl still lists', () => {
    for (const code of ['BGN', 'HRK', 'SLL', 'ZWL']) {
      expect(CURRENCY_MINOR_UNITS).not.toHaveProperty(code);
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(CURRENCY_MINOR_UNITS)).toBe(true);
  });
});

describe('currencyMinorUnits', () => {
  it('reads the table', () => {
    expect(currencyMinorUnits('EUR')).toBe(2);
    expect(currencyMinorUnits('JPY')).toBe(0);
    expect(currencyMinorUnits('BHD')).toBe(3);
  });

  it('throws for a code that is not in the table, rather than guessing 2', () => {
    expect(() => currencyMinorUnits('XAU')).toThrow(RangeError);
    expect(() => currencyMinorUnits('eur')).toThrow(RangeError);
    expect(() => currencyMinorUnits('constructor')).toThrow(RangeError);
  });
});

describe('currencyCodeSchema', () => {
  it('accepts codes in the table', () => {
    expect(currencyCodeSchema.safeParse('EUR').success).toBe(true);
    expect(currencyCodeSchema.safeParse('USD').success).toBe(true);
    expect(currencyCodeSchema.safeParse('VED').success).toBe(true);
  });

  it.each(['eur', 'EU', 'EURO', 'BGN', 'HRK', 'XAU', 'CLF', 'ZZZ', '', 'toString'])('refuses %j', (code) => {
    expect(currencyCodeSchema.safeParse(code).success).toBe(false);
  });
});

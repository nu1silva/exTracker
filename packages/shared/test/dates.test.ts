import { describe, expect, it } from 'vitest';
import { MONTH_PATTERN, isoDateInputSchema, isoMonthInputSchema, latestRecordDate } from '../src/dates.ts';

describe('isoDateInputSchema', () => {
  it('accepts real dates from year 1 to year 9999, with leap days', () => {
    for (const date of ['2026-11-01', '2024-02-29', '0001-01-01', '9999-12-31']) {
      expect(isoDateInputSchema.parse(date)).toBe(date);
    }
  });

  it('refuses dates that do not exist, the year 0, other formats and non-strings', () => {
    for (const date of ['2026-02-30', '2025-02-29', '0000-01-01', '2026-13-01', '2026-1-1', '2026-11-01T00:00:00Z', '', 20261101, null]) {
      const result = isoDateInputSchema.safeParse(date);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe('Enter a valid date');
    }
  });
});

describe('latestRecordDate', () => {
  it('is the same day one year later', () => {
    expect(latestRecordDate('2026-12-15')).toBe('2027-12-15');
    expect(latestRecordDate('2026-01-01')).toBe('2027-01-01');
  });

  it('is the end of the year for 31 December', () => {
    expect(latestRecordDate('2026-12-31')).toBe('2027-12-31');
  });

  it('turns 29 February into 28 February, because the next year has no leap day', () => {
    expect(latestRecordDate('2028-02-29')).toBe('2029-02-28');
    // A leap day one year ahead is a real date, so 28 February stays itself.
    expect(latestRecordDate('2027-02-28')).toBe('2028-02-28');
  });

  it('keeps four digits for the early years', () => {
    expect(latestRecordDate('0001-06-15')).toBe('0002-06-15');
    expect(latestRecordDate('0999-12-31')).toBe('1000-12-31');
  });

  it('stops at the last date a YYYY-MM-DD can hold', () => {
    expect(latestRecordDate('9998-12-31')).toBe('9999-12-31');
    expect(latestRecordDate('9999-06-15')).toBe('9999-12-31');
  });

  it('always gives a date the schema accepts, and sorts after today as text', () => {
    for (const today of ['2026-12-15', '2028-02-29', '0001-01-01', '9998-02-28', '2100-02-28']) {
      const latest = latestRecordDate(today);
      expect(isoDateInputSchema.safeParse(latest).success).toBe(true);
      expect(latest > today).toBe(true);
    }
  });
});

describe('isoMonthInputSchema and MONTH_PATTERN', () => {
  it('accept a month from year 1 to year 9999', () => {
    for (const month of ['2026-11', '2026-01', '2026-12', '0001-01', '9999-12']) {
      expect(isoMonthInputSchema.parse(month)).toBe(month);
      expect(MONTH_PATTERN.test(month), month).toBe(true);
    }
  });

  it('refuse the year 0, a month that does not exist, other formats and non-strings', () => {
    for (const month of ['0000-05', '2026-13', '2026-00', '2026-1', '26-11', '2026-11-01', ' 2026-11', '2026-11\n', '', 'november', 202611, null]) {
      expect(isoMonthInputSchema.safeParse(month).success, String(month)).toBe(false);
    }
    expect(isoMonthInputSchema.safeParse('2026-13').error?.issues[0]?.message).toBe('Enter a valid month');
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { formatDate, todayIsoDate } from '../src/dates.ts';

const originalTimeZone = process.env.TZ;

afterEach(() => {
  if (originalTimeZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimeZone;
});

describe('formatDate', () => {
  it('gives 1 Nov 2026 for 2026-11-01', () => {
    expect(formatDate('2026-11-01', 'en-IE')).toBe('1 Nov 2026');
  });

  it.each(['Pacific/Honolulu', 'America/Los_Angeles', 'UTC', 'Europe/Amsterdam', 'Pacific/Kiritimati'])(
    'gives 1 Nov 2026 in %s, which is not a day off west or east of Greenwich',
    (timeZone) => {
      process.env.TZ = timeZone;
      expect(formatDate('2026-11-01', 'en-IE')).toBe('1 Nov 2026');
      expect(formatDate('2026-01-01', 'en-IE')).toBe('1 Jan 2026');
    },
  );

  it('follows the locale', () => {
    expect(formatDate('2026-11-01', 'en-US')).toBe('Nov 1, 2026');
    expect(formatDate('2026-11-01', 'nl-NL')).toBe('1 nov 2026');
  });

  it('keeps four digits for a year that is still being typed', () => {
    expect(formatDate('0026-11-27', 'en-IE')).toBe('27 Nov 0026');
    expect(formatDate('0202-11-27', 'en-IE')).toBe('27 Nov 0202');
  });

  it('gives back what it cannot read', () => {
    expect(formatDate('not a date', 'en-IE')).toBe('not a date');
  });
});

describe('todayIsoDate', () => {
  it('uses the local date parts, padded', () => {
    expect(todayIsoDate(new Date(2026, 0, 5, 12, 0, 0))).toBe('2026-01-05');
    expect(todayIsoDate(new Date(2026, 10, 25, 23, 59, 59))).toBe('2026-11-25');
  });

  it('is the local date just after midnight, where toISOString gives the day before', () => {
    // 00:30 local on 1 Dec is 10:30 UTC on 30 Nov, 14 hours behind.
    process.env.TZ = 'Pacific/Kiritimati';
    const justAfterMidnight = new Date(2026, 11, 1, 0, 30, 0);
    expect(justAfterMidnight.toISOString().slice(0, 10)).toBe('2026-11-30');
    expect(todayIsoDate(justAfterMidnight)).toBe('2026-12-01');
  });
});

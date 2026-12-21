import { afterEach, describe, expect, it } from 'vitest';
import {
  MONTH_PATTERN,
  addDays,
  daysInMonth,
  formatDate,
  formatDay,
  formatDayMonth,
  formatFullDay,
  formatMonth,
  formatMonthName,
  formatShortDay,
  formatWeekdayDay,
  formatShortMonth,
  formatShortMonthYear,
  monthOf,
  monthRange,
  shiftMonth,
  todayIsoDate,
  yesterdayIsoDate,
} from '../src/dates.ts';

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

describe('yesterdayIsoDate', () => {
  it('is the day before, from the local date parts', () => {
    expect(yesterdayIsoDate(new Date(2026, 11, 15, 12, 0, 0))).toBe('2026-12-14');
    expect(yesterdayIsoDate(new Date(2026, 0, 5, 0, 0, 1))).toBe('2026-01-04');
  });

  it('crosses a month, a year, and a leap day', () => {
    expect(yesterdayIsoDate(new Date(2026, 11, 1, 9, 0, 0))).toBe('2026-11-30');
    expect(yesterdayIsoDate(new Date(2027, 0, 1, 9, 0, 0))).toBe('2026-12-31');
    expect(yesterdayIsoDate(new Date(2028, 2, 1, 9, 0, 0))).toBe('2028-02-29');
    expect(yesterdayIsoDate(new Date(2027, 2, 1, 9, 0, 0))).toBe('2027-02-28');
  });

  it.each(['Pacific/Kiritimati', 'Pacific/Honolulu', 'Europe/Amsterdam', 'America/Sao_Paulo'])(
    'is one calendar day before today in %s, also around a change of the clocks',
    (timeZone) => {
      process.env.TZ = timeZone;
      // 29 March 2026 has 23 hours in Amsterdam, 25 October 2026 has 25: a day is not always 24 hours.
      expect(yesterdayIsoDate(new Date(2026, 2, 29, 12, 0, 0))).toBe('2026-03-28');
      expect(yesterdayIsoDate(new Date(2026, 2, 30, 0, 30, 0))).toBe('2026-03-29');
      expect(yesterdayIsoDate(new Date(2026, 9, 25, 0, 30, 0))).toBe('2026-10-24');
      expect(yesterdayIsoDate(new Date(2026, 9, 26, 0, 30, 0))).toBe('2026-10-25');
    },
  );
});

describe('addDays', () => {
  it('counts across a month and a year', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-11-25', -29)).toBe('2026-10-27');
    expect(addDays('2026-11-25', 0)).toBe('2026-11-25');
  });

  it('knows a leap year', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('keeps four digits for an early year, and does not read the years 0 to 99 as 19xx', () => {
    expect(addDays('0099-12-31', 1)).toBe('0100-01-01');
    expect(addDays('0001-01-02', -1)).toBe('0001-01-01');
  });

  it.each(['Pacific/Honolulu', 'Europe/Amsterdam', 'Pacific/Kiritimati'])('is the same in %s, and across a clock change', (timeZone) => {
    process.env.TZ = timeZone;
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
  });
});

describe('months', () => {
  it('reads a month from a date', () => {
    expect(monthOf('2026-11-24')).toBe('2026-11');
  });

  it('gives the first and the last day, for a month of any length', () => {
    expect(monthRange('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2026-01')).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('1900-02').to).toBe('1900-02-28');
    expect(monthRange('2000-02').to).toBe('2000-02-29');
  });

  it('is never more than a year, so the API accepts it', () => {
    expect(Date.parse(monthRange('2026-12').to) - Date.parse(monthRange('2026-12').from)).toBeLessThan(366 * 86400000);
  });

  it('shifts across a year, both ways', () => {
    expect(shiftMonth('2026-11', 1)).toBe('2026-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-11', -11)).toBe('2025-12');
    expect(shiftMonth('2026-11', 0)).toBe('2026-11');
    expect(shiftMonth('2026-11', 13)).toBe('2027-12');
  });

  it('stops at the first and the last month a date can hold', () => {
    expect(shiftMonth('0001-01', -1)).toBe('0001-01');
    expect(shiftMonth('9999-12', 1)).toBe('9999-12');
  });

  it('recognises a month written in an address', () => {
    for (const month of ['2026-11', '2026-01', '2026-12', '0001-01']) expect(MONTH_PATTERN.test(month), month).toBe(true);
    for (const month of ['2026-13', '2026-00', '2026-1', '26-11', '2026-11-01', '0000-05', '', 'november']) {
      expect(MONTH_PATTERN.test(month), month).toBe(false);
    }
  });
});

describe('formatMonth, formatDay and formatFullDay', () => {
  it('write the month, the day and the day with its year in the language', () => {
    expect(formatMonth('2026-11', 'en-IE')).toBe('November 2026');
    expect(formatMonth('2026-11', 'nl-NL')).toBe('november 2026');
    expect(formatDay('2026-11-24', 'en-IE')).toMatch(/^Tuesday,? 24 November$/);
    expect(formatDay('2026-11-24', 'nl-NL')).toMatch(/^dinsdag,? 24 november$/);
    expect(formatDay('2026-11-24', 'en-US')).toBe('Tuesday, November 24');
    expect(formatFullDay('2026-11-24', 'en-IE')).toMatch(/^Tuesday,? 24 November 2026$/);
  });

  it.each(['Pacific/Honolulu', 'America/Los_Angeles', 'UTC', 'Europe/Amsterdam', 'Pacific/Kiritimati'])(
    'name the same day in %s, not a day off west or east of Greenwich',
    (timeZone) => {
      process.env.TZ = timeZone;
      expect(formatDay('2026-11-24', 'en-IE')).toMatch(/^Tuesday,? 24 November$/);
      expect(formatDay('2026-11-01', 'en-IE')).toMatch(/^Sunday,? 1 November$/);
      expect(formatFullDay('2026-01-01', 'en-IE')).toMatch(/^Thursday,? 1 January 2026$/);
      expect(formatMonth('2026-11', 'en-IE')).toBe('November 2026');
      expect(formatMonth('2026-01', 'en-IE')).toBe('January 2026');
    },
  );

  it('give back what they cannot read', () => {
    expect(formatMonth('soon', 'en-IE')).toBe('soon');
    expect(formatDay('soon', 'en-IE')).toBe('soon');
    expect(formatFullDay('soon', 'en-IE')).toBe('soon');
  });
});

describe('formatMonthName and formatShortDay', () => {
  it('write the month without its year, and the day in short, in the language', () => {
    expect(formatMonthName('2026-11', 'en-IE')).toBe('November');
    expect(formatMonthName('2026-11', 'nl-NL')).toBe('november');
    expect(formatShortDay('2026-11-24', 'en-IE')).toBe('24 Nov');
    expect(formatShortDay('2026-11-05', 'en-IE')).toBe('5 Nov');
    expect(formatShortDay('2026-11-24', 'en-US')).toBe('Nov 24');
  });

  it.each(['Pacific/Honolulu', 'America/Los_Angeles', 'UTC', 'Europe/Amsterdam', 'Pacific/Kiritimati'])(
    'name the same day in %s',
    (timeZone) => {
      process.env.TZ = timeZone;
      expect(formatShortDay('2026-11-24', 'en-IE')).toBe('24 Nov');
      expect(formatShortDay('2026-01-01', 'en-IE')).toBe('1 Jan');
      expect(formatMonthName('2026-01', 'en-IE')).toBe('January');
      expect(formatMonthName('2026-12', 'en-IE')).toBe('December');
    },
  );

  it('give back what they cannot read', () => {
    expect(formatMonthName('soon', 'en-IE')).toBe('soon');
    expect(formatShortDay('soon', 'en-IE')).toBe('soon');
  });
});

describe('formatWeekdayDay', () => {
  it('names the weekday and the day, in UTC so no time zone moves it', () => {
    expect(formatWeekdayDay('2026-11-25', 'en-IE')).toBe('Wed, 25 Nov');
    expect(formatWeekdayDay('2026-11-01', 'en-IE')).toBe('Sun, 1 Nov');
    expect(formatWeekdayDay('2026-11-25', 'de-DE')).toBe('Mi., 25. Nov.');
  });

  it('gives back what it cannot read', () => {
    expect(formatWeekdayDay('soon', 'en-IE')).toBe('soon');
  });
});

describe('formatShortMonth, formatDayMonth and daysInMonth', () => {
  it('write the month in short, and the day with its month, in the language', () => {
    expect(formatShortMonth('2026-11', 'en-IE')).toBe('Nov');
    expect(formatShortMonth('2026-05', 'en-IE')).toBe('May');
    expect(formatShortMonth('2026-11', 'nl-NL')).toBe('nov');
    expect(formatDayMonth('2026-11-30', 'en-IE')).toBe('30 November');
    expect(formatDayMonth('2026-11-05', 'en-IE')).toBe('5 November');
    expect(formatDayMonth('2026-11-30', 'en-US')).toBe('November 30');
  });

  it.each(['Pacific/Honolulu', 'America/Los_Angeles', 'UTC', 'Europe/Amsterdam', 'Pacific/Kiritimati'])(
    'name the same month and day in %s',
    (timeZone) => {
      process.env.TZ = timeZone;
      expect(formatShortMonth('2026-01', 'en-IE')).toBe('Jan');
      expect(formatShortMonth('2026-12', 'en-IE')).toBe('Dec');
      expect(formatDayMonth('2026-12-31', 'en-IE')).toBe('31 December');
      expect(formatDayMonth('2026-01-01', 'en-IE')).toBe('1 January');
    },
  );

  it('give back what they cannot read', () => {
    expect(formatShortMonth('soon', 'en-IE')).toBe('soon');
    expect(formatDayMonth('soon', 'en-IE')).toBe('soon');
  });

  it('counts the days of a month, a leap February too', () => {
    expect(daysInMonth('2026-11')).toBe(30);
    expect(daysInMonth('2026-12')).toBe(31);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2100-02')).toBe(28);
    expect(daysInMonth('2000-02')).toBe(29);
  });
});

describe('formatShortMonthYear', () => {
  it('writes the month and the year, for the end of a chart’s axis', () => {
    expect(formatShortMonthYear('2026-11', 'en-IE')).toBe('Nov 2026');
    expect(formatShortMonthYear('2025-01', 'en-IE')).toBe('Jan 2025');
  });

  it('gives back text that is not a month', () => {
    expect(formatShortMonthYear('soon', 'en-IE')).toBe('soon');
  });
});

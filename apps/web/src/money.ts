import { MAX_AMOUNT_MINOR, currencyMinorUnits, type AccountTotal } from '@extracker/shared';

// Money is whole minor units (cents) everywhere. The only places that deal with decimals are
// here: reading what a person typed, and showing an amount. Neither divides by 100, so no amount
// passes through a float.

export type ParsedAmount = { ok: true; minor: number } | { ok: false; error: string };

const MINUS = '−'; // U+2212, as the designs show negative amounts

/** The decimal mark of a locale, when it is one of the two a keypad has. */
function localeDecimalMark(locale: string): '.' | ',' {
  const part = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === 'decimal');
  return part?.value === ',' ? ',' : '.';
}

/** 214000 and 2 minor units give "2140.00", with no float in between. */
function decimalString(minor: number, minorUnits: number): string {
  const digits = String(minor).padStart(minorUnits + 1, '0');
  return minorUnits === 0 ? digits : `${digits.slice(0, -minorUnits)}.${digits.slice(-minorUnits)}`;
}

const fail = (error: string): ParsedAmount => ({ ok: false, error });

/**
 * Reads an amount a person typed, in minor units. Spaces are ignored (French groups digits with
 * U+202F), and a leading - or − makes it negative. Both "." and "," can be the decimal mark:
 * a phone's decimal keypad follows the phone's region and not the app's locale (D15).
 *
 * - A separator that is followed by 1 or 2 digits (up to the currency's minor units, but not 3)
 *   is the decimal mark: "2140,5" is 2140.50.
 * - When both kinds appear, the last is the decimal mark: "2.140,00" and "2,140.00".
 * - A separator that repeats groups thousands: "1.234.567".
 * - Exactly three digits after one separator is ambiguous. The locale decides: "12.345" is
 *   12.345 in en-IE, which EUR cannot hold, and twelve thousand in nl-NL.
 */
export function parseAmount(text: string, currency: string, locale: string): ParsedAmount {
  const minorUnits = currencyMinorUnits(currency);
  const example = minorUnits === 0 ? '2140' : '2140.50';
  const invalid = fail(`Enter an amount, such as ${example}`);

  let rest = text.replace(/\s/g, '');
  if (rest === '') return fail('Enter an amount. Use 0 for an account with nothing in it.');
  const negative = rest.startsWith('-') || rest.startsWith(MINUS);
  if (negative) rest = rest.slice(1);
  if (!/^[\d.,]+$/.test(rest) || !/\d/.test(rest)) return invalid;

  const lastMark = Math.max(rest.lastIndexOf('.'), rest.lastIndexOf(','));
  let whole = rest;
  let fraction = '';

  if (lastMark !== -1) {
    const mark = rest.charAt(lastMark);
    const other = mark === '.' ? ',' : '.';
    const before = rest.slice(0, lastMark);
    const after = rest.slice(lastMark + 1);
    if (after === '') return invalid;

    let isDecimal: boolean;
    if (before.includes(mark)) isDecimal = false;
    else if (before.includes(other)) isDecimal = true;
    else if (after.length === 3) isDecimal = mark === localeDecimalMark(locale);
    else isDecimal = true;

    if (isDecimal) {
      // What is before the mark is a whole number, perhaps grouped with the other kind.
      const grouped = new RegExp(`^\\d{1,3}(\\${other}\\d{3})+$`);
      if (before !== '' && !/^\d+$/.test(before) && !grouped.test(before)) return invalid;
      if (after.length > minorUnits) {
        return fail(
          minorUnits === 0
            ? `${currency} has no decimals`
            : `Use at most ${minorUnits} decimal${minorUnits === 1 ? '' : 's'} for ${currency}`,
        );
      }
      whole = before.replaceAll(other, '') || '0';
      fraction = after;
    } else {
      // Every separator groups thousands, in groups of exactly three digits.
      if (!new RegExp(`^\\d{1,3}(\\${mark}\\d{3})+$`).test(rest)) return invalid;
      whole = rest.replaceAll(mark, '');
    }
  }

  const digits = `${whole}${fraction.padEnd(minorUnits, '0')}`.replace(/^0+(?=\d)/, '');
  const minor = Number(digits);
  if (digits.length > 16 || minor > MAX_AMOUNT_MINOR) return fail('That amount is too large');
  // Not -0, which would show as "−€0.00".
  return { ok: true, minor: negative && minor !== 0 ? -minor : minor };
}

/**
 * "€2,140.00". Builds the decimal string from the integer and gives it to Intl with exactly the
 * currency's minor units, so HUF shows two decimals as ISO 4217 says, although Intl would show
 * none. Intl's own sign is replaced by the true minus sign, in front of the symbol: "−€12.30".
 */
export function formatMoney(minor: number, currency: string, locale: string): string {
  const units = currencyMinorUnits(currency);
  const format = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: units,
    maximumFractionDigits: units,
  });
  const amount = format.format(decimalString(Math.abs(minor), units) as `${number}`);
  return `${minor < 0 ? MINUS : ''}${amount}`;
}

/**
 * "€6,000": a whole amount with no decimals, for the labels on a chart's axis (D12 of phase 1.8). The
 * axis only has whole major units, so nothing is rounded away; a fraction would be.
 */
export function formatWholeMoney(minor: number, currency: string, locale: string): string {
  const units = currencyMinorUnits(currency);
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const amount = format.format(decimalString(Math.abs(minor), units) as `${number}`);
  return `${minor < 0 ? MINUS : ''}${amount}`;
}

/**
 * An amount as someone would type it into the field: no grouping and no symbol, with the
 * locale's decimal mark. parseAmount reads it back to the same minor units.
 */
export function formatPlainAmount(minor: number, currency: string, locale: string): string {
  const decimal = decimalString(Math.abs(minor), currencyMinorUnits(currency));
  const text = localeDecimalMark(locale) === ',' ? decimal.replace('.', ',') : decimal;
  return `${minor < 0 ? '-' : ''}${text}`;
}

/** "€2,225.50 and $310.00": the totals of each currency, joined the way the locale joins a list. */
export function formatTotals(totals: AccountTotal[], locale: string): string {
  const parts = totals.map((total) => formatMoney(total.balanceMinor, total.currency, locale));
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts);
}

import type { Account, AccountTotal } from '@extracker/shared';

export interface AccountGroup {
  /** The institution as the first account spells it, or "Other" for accounts with none. */
  name: string;
  /** Null for the "Other" group, so it is not mistaken for an institution called "Other". */
  institution: string | null;
  accounts: Account[];
  /** Only when the group has more than one account and they all share a currency. */
  total: AccountTotal | undefined;
}

const OTHER = 'Other';

/**
 * The accounts that are in use: the ones the groups, the dashboard and the record form show. The API
 * sends every account (D11), because a record of an archived account still needs its name.
 */
export function activeAccounts(accounts: Account[]): Account[] {
  return accounts.filter((account) => !account.archived);
}

/** The archived accounts, by name in the person's language, for the Accounts tab's "Archived accounts". */
export function archivedAccounts(accounts: Account[], locale: string): Account[] {
  const byName = new Intl.Collator(locale);
  return accounts
    .filter((account) => account.archived)
    .sort((a, b) => byName.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

/**
 * Groups accounts by institution. "bunq", "Bunq" and " bunq " are one institution, so the group is
 * named after the first account's spelling. Groups and the accounts in them are sorted by name;
 * accounts with no institution come last, under "Other".
 */
export function groupAccounts(accounts: Account[], locale: string): AccountGroup[] {
  const sameInstitution = new Intl.Collator(locale, { sensitivity: 'base' });
  const byName = new Intl.Collator(locale);
  const groups: AccountGroup[] = [];

  for (const account of accounts) {
    const institution = account.institution?.trim() || null;
    const group = groups.find((candidate) =>
      institution === null || candidate.institution === null
        ? candidate.institution === institution
        : sameInstitution.compare(candidate.institution, institution) === 0,
    );
    if (group) group.accounts.push(account);
    else groups.push({ name: institution ?? OTHER, institution, accounts: [account], total: undefined });
  }

  for (const group of groups) {
    group.accounts.sort((a, b) => byName.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
    const [first] = group.accounts;
    if (first && group.accounts.length > 1 && group.accounts.every((a) => a.currency === first.currency)) {
      group.total = {
        currency: first.currency,
        balanceMinor: group.accounts.reduce((sum, a) => sum + a.balanceMinor, 0),
      };
    }
  }

  return groups.sort((a, b) => {
    if (a.institution === null || b.institution === null) return Number(a.institution === null) - Number(b.institution === null);
    return byName.compare(a.name, b.name);
  });
}

/** The institutions already in use, for the form's suggestions. */
export function institutionNames(accounts: Account[], locale: string): string[] {
  return groupAccounts(accounts, locale).flatMap((group) => (group.institution === null ? [] : [group.name]));
}

/**
 * An account's share of the total, as a whole percent. Only when every account has one currency
 * (so there is one total) and that total is above zero: percentages of amounts in different
 * currencies mean nothing, and an overdrawn account has no share.
 */
export function shareOfTotal(account: Account, totals: AccountTotal[]): number | undefined {
  const [total, ...others] = totals;
  if (!total || others.length > 0 || total.balanceMinor <= 0 || account.balanceMinor < 0) return undefined;
  return Math.round((account.balanceMinor * 100) / total.balanceMinor);
}

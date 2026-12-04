import type { AccountType } from '@extracker/shared';

const labels: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  wallet: 'Wallet',
  cash: 'Cash',
  other: 'Other',
};

export function accountTypeLabel(type: AccountType): string {
  return labels[type];
}

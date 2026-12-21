import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type { MeResponse } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { AccountsCard } from './AccountsCard.tsx';
import { DashboardBudgetsCard } from './DashboardBudgetsCard.tsx';
import { monthOf, todayIsoDate } from './dates.ts';
import { LatestRecordsCard } from './LatestRecordsCard.tsx';
import { Overview } from './Overview.tsx';
import {
  changeDashboardAddress,
  dashboardMonth,
  earliestMonth,
  readDashboardAddress,
  type DashboardMonth,
} from './overview-figures.ts';
import { useCurrentUser } from './RequireUser.tsx';
import { SpendingAgainstCard } from './SpendingAgainstCard.tsx';
import { WhereItWentCard } from './WhereItWentCard.tsx';

/** Before the accounts are known any month may be asked for, so an address with a month is not turned back to this one at once. */
const ANY_MONTH = '0001-01';

/**
 * The dashboard. Its address holds the month and the day (D2). Today is read once, so a page left
 * open past midnight does not change its queries under the person's hands.
 */
export function DashboardPage() {
  const user = useCurrentUser();
  const [today] = useState(() => todayIsoDate());
  const [params, setParams] = useSearchParams();
  const accounts = useQuery(accountsQuery);
  const earliest = accounts.data ? earliestMonth(accounts.data.accounts) : ANY_MONTH;
  const shown = dashboardMonth(readDashboardAddress(params), earliest, today);

  return (
    <DashboardView
      user={user}
      shown={shown}
      // The current month and its last counted day are the defaults, so they are not in the address.
      onMonth={(month) => setParams(changeDashboardAddress(params, { month: month === monthOf(today) ? null : month, day: null }))}
      onDay={(day) => setParams(changeDashboardAddress(params, { day: day === shown.countedDays ? null : day }), { replace: true })}
    />
  );
}

export function DashboardView({
  user,
  shown,
  onMonth,
  onDay,
}: {
  user: MeResponse;
  shown: DashboardMonth;
  onMonth: (month: string) => void;
  onDay: (day: number) => void;
}) {
  return (
    <main className="page">
      <title>Dashboard · exTracker</title>
      <Overview locale={user.locale} baseCurrency={user.baseCurrency} shown={shown} onMonth={onMonth} onDay={onDay} />
      <div className="dashboard-top">
        <WhereItWentCard locale={user.locale} baseCurrency={user.baseCurrency} shown={shown} />
        <DashboardBudgetsCard locale={user.locale} shown={shown} />
      </div>
      <div className="dashboard-cards">
        <AccountsCard locale={user.locale} />
        <SpendingAgainstCard locale={user.locale} baseCurrency={user.baseCurrency} shown={shown} />
        <LatestRecordsCard locale={user.locale} />
      </div>
    </main>
  );
}

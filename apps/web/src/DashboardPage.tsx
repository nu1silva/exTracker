import type { MeResponse } from '@extracker/shared';
import { AccountsCard } from './AccountsCard.tsx';
import { DashboardBudgetsCard } from './DashboardBudgetsCard.tsx';
import { LatestRecordsCard } from './LatestRecordsCard.tsx';
import { useCurrentUser } from './RequireUser.tsx';
import { WhereItWentCard } from './WhereItWentCard.tsx';

export function DashboardPage() {
  return <DashboardView user={useCurrentUser()} />;
}

export function DashboardView({ user }: { user: MeResponse }) {
  return (
    <main className="page">
      <title>Dashboard · exTracker</title>
      <section className="welcome">
        <h1 className="h1">Welcome, {user.name}</h1>
        <p className="t2">Your balances and spending will appear here.</p>
      </section>
      <div className="dashboard-top">
        <WhereItWentCard locale={user.locale} baseCurrency={user.baseCurrency} />
        <DashboardBudgetsCard locale={user.locale} />
      </div>
      <div className="dashboard-cards">
        <AccountsCard locale={user.locale} />
        <LatestRecordsCard locale={user.locale} />
      </div>
    </main>
  );
}

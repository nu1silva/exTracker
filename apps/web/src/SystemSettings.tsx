import { useQuery } from '@tanstack/react-query';
import { fetchHealth, healthQueryKey } from './health.ts';
import { HealthStatus } from './HealthStatus.tsx';

/** The System status section of Settings: whether the API and its database answer. */
export function SystemSettings() {
  const health = useQuery({
    queryKey: healthQueryKey,
    queryFn: ({ signal }) => fetchHealth(signal),
    refetchInterval: 15_000,
  });
  return <SystemSettingsView isPending={health.isPending} error={health.error} data={health.data} />;
}

export function SystemSettingsView(props: Parameters<typeof HealthStatus>[0]) {
  return (
    <section id="system" className="card settings-card status-card" aria-labelledby="system-title">
      <h2 id="system-title" className="h2">
        System status
      </h2>
      <HealthStatus {...props} />
    </section>
  );
}

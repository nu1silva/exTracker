import type { QueryClient } from '@tanstack/react-query';
import { UnauthorizedError } from './api.ts';
import { meQueryKey } from './me.ts';

/**
 * Only the `me` query sends people to sign in (RequireUser). Any other request that answers 401
 * means the session ended, so ask `me` again: it answers 401 too, and RequireUser takes it from
 * there, with the page's path in ?next=. main.tsx passes this to the QueryCache and MutationCache.
 *
 * A 401 from `me` itself is left alone. Asking again would fail again, without end.
 */
export function onSessionEnded(queryClient: Pick<QueryClient, 'invalidateQueries'>) {
  return (error: unknown, query?: { queryKey: readonly unknown[] }) => {
    if (!(error instanceof UnauthorizedError)) return;
    if (query?.queryKey[0] === meQueryKey[0]) return;
    void queryClient.invalidateQueries({ queryKey: meQueryKey });
  };
}

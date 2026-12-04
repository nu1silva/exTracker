import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { onSessionEnded } from '../src/session-ended.ts';

function setup() {
  const queryClient = { invalidateQueries: vi.fn(() => Promise.resolve()) };
  return { queryClient, handle: onSessionEnded(queryClient) };
}

describe('onSessionEnded', () => {
  it('asks the me query again when another query answers 401, so RequireUser sends people to sign in', () => {
    const { queryClient, handle } = setup();

    handle(new UnauthorizedError(), { queryKey: ['accounts'] });

    expect(queryClient.invalidateQueries).toHaveBeenCalledExactlyOnceWith({ queryKey: ['me'] });
  });

  it('does the same for a mutation, which has no query', () => {
    const { queryClient, handle } = setup();

    handle(new UnauthorizedError());

    expect(queryClient.invalidateQueries).toHaveBeenCalledExactlyOnceWith({ queryKey: ['me'] });
  });

  it('leaves a 401 of the me query itself alone: asking again would fail again, without end', () => {
    const { queryClient, handle } = setup();

    handle(new UnauthorizedError(), { queryKey: ['me'] });

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });

  it.each([
    ['an error status', new ApiRequestError(500, { code: 'INTERNAL_SERVER_ERROR', message: 'Oops' })],
    ['a network error', new TypeError('Failed to fetch')],
    ['something else', 'text'],
  ])('does nothing for %s', (_label, error) => {
    const { queryClient, handle } = setup();

    handle(error, { queryKey: ['accounts'] });

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });
});

/**
 * Shown inside a page, under the header, when its data cannot be loaded. People are not signed out
 * and the header and tabs stay: a failed request is not a reason to leave the page.
 */
export function LoadError({ title, fetching, onRetry }: { title: string; fetching: boolean; onRetry: () => void }) {
  return (
    <div className="load-error" role="alert">
      <h2 className="h2">{title}</h2>
      <p className="t2">The server did not answer. Check your connection, or try again in a moment.</p>
      <button type="button" className="btn" onClick={onRetry} disabled={fetching}>
        {fetching ? 'Trying again…' : 'Retry'}
      </button>
    </div>
  );
}

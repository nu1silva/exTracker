import { formatMonth } from './dates.ts';

/** The Records and Budgets tabs' month switch: previous, the month, next. */
export function MonthNav({ month, locale, onMonth }: { month: string; locale: string; onMonth: (delta: -1 | 1) => void }) {
  return (
    <div className="month-nav" role="group" aria-label="Month">
      <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => onMonth(-1)}>
        <Chevron direction="left" />
      </button>
      <span className="month-label" aria-live="polite">
        {formatMonth(month, locale)}
      </span>
      <button type="button" className="icon-btn" aria-label="Next month" onClick={() => onMonth(1)}>
        <Chevron direction="right" />
      </button>
    </div>
  );
}

export function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === 'left' ? 'm12 5-5 5 5 5' : 'm8 5 5 5-5 5'} />
    </svg>
  );
}

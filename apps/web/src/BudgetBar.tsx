import { LIMIT_PERCENT, type BudgetLine, type MonthPace } from './budget-figures.ts';
import { formatShortDay } from './dates.ts';

/** The height of a bar, in pixels. */
const BAR_HEIGHT = 18;

/**
 * The hatch for what is over a limit, drawn once on a page and used by every bar and legend by id.
 * Bars are SVG because the Content-Security-Policy refuses `style="…"`, and a width in the design's
 * style would need one (D11). A zero-sized box, not `display: none`: a pattern in a hidden
 * SVG draws nothing.
 */
export function BudgetHatchDefs() {
  return (
    <svg className="svg-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="budget-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect className="hatch-stripe" width="4" height="7" />
        </pattern>
      </defs>
    </svg>
  );
}

/**
 * A budget's bar: the track up to the limit, what is spent in its categories' colors, and past the
 * limit what is over, hatched (D14). It says nothing the row's text does not: the spent and the
 * left are written beside it, so it is hidden from a screen reader.
 */
export function BudgetBar({ line }: { line: BudgetLine }) {
  return (
    <svg className="budget-bar" width="100%" height={BAR_HEIGHT} aria-hidden="true" focusable="false">
      <rect className="bar-track" x="0" y="0" width={`${LIMIT_PERCENT}%`} height={BAR_HEIGHT} rx="4" />
      {line.parts.map((part) => (
        <rect
          className={`bar-part ${part.className}`}
          x={`${part.offsetPercent}%`}
          y="0"
          width={`${part.widthPercent}%`}
          height={BAR_HEIGHT}
          rx="3"
          key={part.categoryId}
        />
      ))}
      {line.overPercent > 0 && (
        <rect className="bar-over" x={`${LIMIT_PERCENT}%`} y="0" width={`${line.overPercent}%`} height={BAR_HEIGHT} rx="3" fill="url(#budget-hatch)" />
      )}
    </svg>
  );
}

/** The key under the list: what an empty and a hatched part of a bar mean. */
export function BudgetLegend() {
  return (
    <p className="t3 budget-legend">
      <span className="legend-item">
        <svg width="18" height="10" aria-hidden="true" focusable="false">
          <rect className="bar-track" width="18" height="10" rx="3" />
        </svg>
        Not spent yet
      </span>
      <span className="legend-item">
        <svg width="18" height="10" aria-hidden="true" focusable="false">
          <rect className="bar-over" width="18" height="10" rx="3" fill="url(#budget-hatch)" />
        </svg>
        Over the limit
      </span>
    </p>
  );
}

/**
 * The line for today over the day-to-day bars, with the date above it (D12). It is a grid like the
 * rows', so its middle column is where their bars are, and the line stands at today's share of the
 * month along the track up to the limit. A screen reader gets the same from each row's pace text.
 */
export function PaceMarker({ pace, locale }: { pace: MonthPace; locale: string }) {
  const x = `${pace.linePercent}%`;
  return (
    <div className="pace budget-pace" aria-hidden="true">
      <span />
      <svg className="pace-svg" width="100%" height="100%" focusable="false">
        <line className="pace-line" x1={x} x2={x} y1="20" y2="100%" />
        <text className="pace-label tnum" x={x} y="12" textAnchor="middle">
          {formatShortDay(pace.today, locale)}
        </text>
      </svg>
      <span />
    </div>
  );
}

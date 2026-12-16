import type { BudgetHistory as History } from './budget-figures.ts';
import { formatMoney } from './money.ts';

/** A bar's width, in pixels, whatever the width of the column it is centered in. */
const BAR_WIDTH = 24;
const COLUMNS = 6;

/**
 * The last six months of one budget against its limit (D4: one limit for every month). The month
 * shown is drawn in its categories' colors, the earlier ones in one quiet color. It is SVG with
 * percentage attributes (D11). The same numbers are in the list under it, with the words over and
 * under, so the chart does not carry them alone.
 */
export function BudgetHistoryChart({
  history,
  currency,
  limitMinor,
  locale,
}: {
  history: History;
  currency: string;
  limitMinor: number;
  locale: string;
}) {
  const { months, limitPercent } = history;
  const limit = formatMoney(limitMinor, currency, locale);
  const limitY = `${round(100 - limitPercent)}%`;
  return (
    <div className="budget-history">
      <div className="history-head">
        <h3 className="h2 history-title">Last six months</h3>
        <span className="t3 tnum history-key">
          <svg width="16" height="2" aria-hidden="true" focusable="false">
            <line className="chart-limit" x1="0" x2="16" y1="1" y2="1" />
          </svg>
          Limit {limit}
        </span>
      </div>
      <svg
        className="history-chart"
        width="100%"
        height="170"
        role="img"
        aria-label={`Spending in each of the last six months against the limit of ${limit}. The amounts are listed below.`}
      >
        {months.map((month, index) => (
          // One nested <svg> a column, so a bar can sit at 50% of it.
          <svg x={`${round((index * 100) / COLUMNS)}%`} y="0" width={`${round(100 / COLUMNS)}%`} height="100%" key={month.month}>
            {month.current ? (
              month.parts.map((part) => (
                <rect
                  className={`bar-part ${part.className}`}
                  x="50%"
                  transform={`translate(${-BAR_WIDTH / 2} 0)`}
                  y={`${round(100 - part.bottomPercent - part.heightPercent)}%`}
                  width={BAR_WIDTH}
                  height={`${part.heightPercent}%`}
                  key={part.categoryId}
                />
              ))
            ) : (
              month.heightPercent > 0 && (
                <rect
                  className="bar-prev"
                  x="50%"
                  transform={`translate(${-BAR_WIDTH / 2} 0)`}
                  y={`${round(100 - month.heightPercent)}%`}
                  width={BAR_WIDTH}
                  height={`${month.heightPercent}%`}
                />
              )
            )}
          </svg>
        ))}
        <line className="chart-limit" x1="0" x2="100%" y1={limitY} y2={limitY} />
      </svg>
      <div className="history-labels t3" aria-hidden="true">
        {months.map((month) => (
          <span key={month.month}>{month.shortLabel}</span>
        ))}
      </div>
      <ul className="history-table">
        {[...months].reverse().map((month) => (
          <li className="history-row" key={month.month}>
            <span>{month.longLabel}</span>
            <span className="tnum history-amount">{formatMoney(month.spentMinor, currency, locale)}</span>
            <span className={`tnum right ${month.over ? 'over-text' : 't3'}`}>{month.diffText}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

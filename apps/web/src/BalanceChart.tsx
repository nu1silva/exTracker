import { axisPercent, axisSteps, balancePointLabel, lineGeometry, type AnalyticsPeriod } from './analytics-figures.ts';
import { formatShortMonth, formatShortMonthYear, monthOf, shiftMonth } from './dates.ts';
import { formatMoney, formatWholeMoney } from './money.ts';

/** The most labels under the line: the first, the last and three between, as the design draws. */
const MONTH_LABELS = 5;

/**
 * Balance over time (D11): the total of the accounts shown at the end of each month, and today. The
 * selected month's point is the figure above the line and the dot on it. The line and the fill under
 * it are a path in a stretched `viewBox`, which has no percentage; the dot, the grid and the labels
 * are SVG with percentage attributes over it, so the dot stays round (D10).
 */
export function BalanceChart({
  values,
  period,
  selected,
  today,
  currency,
  locale,
}: {
  /** The total at each of the period's balance dates, none where no account had opened. */
  values: (number | undefined)[];
  period: AnalyticsPeriod;
  /** The month selected, `2026-11`. */
  selected: string;
  today: string;
  currency: string;
  locale: string;
}) {
  const known = values.filter((value) => value !== undefined);
  const axis = axisSteps(Math.max(0, ...known), Math.min(0, ...known), currency);
  const geometry = lineGeometry(values, axis);
  const index = period.months.indexOf(selected) + 1;
  const value = values[index];
  const dot = geometry.points[index];
  const money = (minor: number) => formatMoney(minor, currency, locale);

  // The first and the last point that has a value, for the text that stands in for the picture.
  const firstAt = values.findIndex((candidate) => candidate !== undefined);
  const lastAt = values.findLastIndex((candidate) => candidate !== undefined);
  const first = values[firstAt];
  const last = values[lastAt];
  const description =
    first === undefined || last === undefined
      ? 'Total balance at the end of each month. No account was open in this period.'
      : `Total balance at the end of each month, from ${money(first)} (${balancePointLabel(firstAt, period, today, locale)}) to ${money(last)} (${balancePointLabel(lastAt, period, today, locale)}).`;

  const y = (minor: number) => `${round(100 - axisPercent(minor, axis))}%`;
  const labelled = labelIndexes(values.length);

  return (
    <section className="card analytics-card" aria-labelledby="balance-title">
      <div className="card-head">
        <h2 id="balance-title" className="h2">
          Balance over time
        </h2>
        <span className="t3">End of each month</span>
      </div>
      <div className="balance-figure" aria-live="polite">
        <span className="figure balance-value tnum">{value === undefined ? '—' : money(value)}</span>
        <span className="t2">{value === undefined ? 'No account was open yet' : balancePointLabel(index, period, today, locale)}</span>
      </div>
      <div className="balance-chart">
        <svg className="balance-axis" width="100%" height="100%" aria-hidden="true" focusable="false">
          {axis.ticks.map((tick) => (
            <text className="axis-label tnum" x="100%" y={y(tick)} textAnchor="end" dominantBaseline="middle" key={tick}>
              {formatWholeMoney(tick, currency, locale)}
            </text>
          ))}
        </svg>
        <div className="balance-plot">
          <svg className="balance-fill" viewBox="0 0 600 300" preserveAspectRatio="none" role="img" aria-label={description}>
            {geometry.area && <path className="balance-area" d={geometry.area} />}
            {geometry.line && <path className="balance-line" d={geometry.line} vectorEffect="non-scaling-stroke" />}
          </svg>
          <svg className="balance-overlay" width="100%" height="100%" aria-hidden="true" focusable="false">
            {axis.ticks.map((tick) => (
              <line className={tick === 0 ? 'chart-base' : 'chart-grid'} x1="0" x2="100%" y1={y(tick)} y2={y(tick)} key={tick} />
            ))}
            {dot && <line className="chart-guide" x1={`${dot.x}%`} x2={`${dot.x}%`} y1="0" y2="100%" />}
            {dot && <circle className="balance-dot" cx={`${dot.x}%`} cy={`${dot.y}%`} r="6" />}
          </svg>
        </div>
        <span />
        <svg className="balance-months t3" width="100%" height="24" aria-hidden="true" focusable="false">
          {labelled.map((at) => {
            const month = at === 0 ? shiftMonth(period.months[0] ?? monthOf(today), -1) : (period.months[at - 1] ?? '');
            const edge = at === 0 ? 'start' : at === values.length - 1 ? 'end' : 'middle';
            // On a phone only the first, the last and the middle label fit.
            const extra = edge === 'middle' && labelled.length > 3 && at !== labelled[Math.floor(labelled.length / 2)];
            return (
              <text className={extra ? 'month-label-text month-label-extra' : 'month-label-text'} x={`${round((at / Math.max(values.length - 1, 1)) * 100)}%`} y="16" textAnchor={edge} key={at}>
                {edge === 'middle' ? formatShortMonth(month, locale) : formatShortMonthYear(month, locale)}
              </text>
            );
          })}
        </svg>
      </div>
    </section>
  );
}

/** Up to five points to name under the line, spread evenly, the first and the last always. */
function labelIndexes(count: number): number[] {
  if (count <= MONTH_LABELS) return Array.from({ length: count }, (_, index) => index);
  const step = (count - 1) / (MONTH_LABELS - 1);
  return [...new Set(Array.from({ length: MONTH_LABELS }, (_, index) => Math.round(index * step)))];
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

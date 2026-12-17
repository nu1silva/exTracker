import { axisPercent, axisSteps, type AnalyticsPeriod, type Flows } from './analytics-figures.ts';
import { formatMonth, formatShortDay, formatShortMonth, monthOf } from './dates.ts';
import { formatMoney, formatWholeMoney } from './money.ts';

/** The height of the bars' area, in pixels. The axis, the grid and each column's bars share it. */
const PLOT_HEIGHT = 230;
/** A bar's width, in pixels, whatever the width of the column it is centered in. */
const BAR_WIDTH = 18;

export type FlowView = 'chart' | 'table';

/** "€1,200.65 kept", or "€120.00 short" when more went out than came in. */
export function keptText(keptMinor: number, currency: string, locale: string): string {
  return `${formatMoney(Math.abs(keptMinor), currency, locale)} ${keptMinor < 0 ? 'short' : 'kept'}`;
}

/**
 * Income against expenses, month by month (D4, D7, D10). One column for each month, a button that
 * selects it; the same numbers are in the figures above the chart and in the table, so the bars
 * are not the only way to read them.
 */
export function FlowChart({
  flows,
  period,
  selected,
  today,
  currency,
  locale,
  view,
  onView,
  onSelect,
}: {
  flows: Flows;
  period: AnalyticsPeriod;
  /** The month selected, `2026-11`. */
  selected: string;
  today: string;
  currency: string;
  locale: string;
  view: FlowView;
  onView: (view: FlowView) => void;
  onSelect: (month: string) => void;
}) {
  const shown = flows.months.find((flow) => flow.month === selected) ?? flows.months[flows.months.length - 1];
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const title =
    shown === undefined
      ? ''
      : shown.month === monthOf(today)
        ? `${formatMonth(shown.month, locale)}, to ${formatShortDay(today, locale)}`
        : formatMonth(shown.month, locale);

  return (
    <section className="card analytics-card" aria-labelledby="flow-title">
      <div className="flow-head">
        <h2 id="flow-title" className="h2">
          Income against expenses
        </h2>
        <div className="flow-controls">
          <span className="legend-item t2">
            <span className="swatch flow-swatch-in" aria-hidden="true" />
            Income
          </span>
          <span className="legend-item t2">
            <span className="swatch flow-swatch-out" aria-hidden="true" />
            Expenses
          </span>
          <div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'chart'} onClick={() => onView('chart')}>
              Chart
            </button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => onView('table')}>
              Table
            </button>
          </div>
        </div>
      </div>

      <div className="flow-figures" aria-live="polite">
        {shown && (
          <>
            <Figure label={title} value={keptText(shown.keptMinor, currency, locale)} />
            <Figure label="Income" value={money(shown.incomeMinor)} />
            <Figure label="Expenses" value={money(shown.expensesMinor)} />
          </>
        )}
        {period.totalLabel && <Figure label={period.totalLabel} value={keptText(flows.keptMinor, currency, locale)} />}
      </div>

      {view === 'chart' ? (
        <FlowColumns flows={flows} selected={selected} currency={currency} locale={locale} onSelect={onSelect} />
      ) : (
        <FlowTable flows={flows} selected={selected} currency={currency} locale={locale} onSelect={onSelect} />
      )}
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flow-figure">
      <span className="t2">{label}</span>
      <span className="figure flow-figure-value tnum">{value}</span>
    </div>
  );
}

interface ChartProps {
  flows: Flows;
  selected: string;
  currency: string;
  locale: string;
  onSelect: (month: string) => void;
}

function FlowColumns({ flows, selected, currency, locale, onSelect }: ChartProps) {
  const largest = Math.max(0, ...flows.months.flatMap((flow) => [flow.incomeMinor, flow.expensesMinor]));
  const axis = axisSteps(largest, 0, currency);
  const y = (minor: number) => `${round(100 - axisPercent(minor, axis))}%`;
  const height = (minor: number) => `${axisPercent(Math.max(0, minor), axis)}%`;

  return (
    <div className="flow-scroll">
      <div className="flow-chart">
        <svg className="flow-axis" width="100%" height={PLOT_HEIGHT} aria-hidden="true" focusable="false">
          {axis.ticks.map((tick) => (
            <text className="axis-label tnum" x="100%" y={y(tick)} textAnchor="end" dominantBaseline="middle" key={tick}>
              {formatWholeMoney(tick, currency, locale)}
            </text>
          ))}
        </svg>
        <div className="flow-plot">
          <svg className="flow-grid" width="100%" height={PLOT_HEIGHT} aria-hidden="true" focusable="false">
            {axis.ticks.map((tick) => (
              <line className={tick === axis.bottomMinor ? 'chart-base' : 'chart-grid'} x1="0" x2="100%" y1={y(tick)} y2={y(tick)} key={tick} />
            ))}
          </svg>
          <div className="flow-columns">
            {flows.months.map((flow) => (
              <button
                type="button"
                className="flow-column"
                aria-pressed={flow.month === selected}
                aria-label={`${formatMonth(flow.month, locale)}: income ${formatMoney(flow.incomeMinor, currency, locale)}, expenses ${formatMoney(flow.expensesMinor, currency, locale)}`}
                onClick={() => onSelect(flow.month)}
                key={flow.month}
              >
                <svg className="flow-bars" width="100%" height={PLOT_HEIGHT} aria-hidden="true" focusable="false">
                  <rect
                    className="flow-in"
                    x="50%"
                    transform={`translate(${-BAR_WIDTH - 1} 0)`}
                    y={y(Math.max(0, flow.incomeMinor))}
                    width={BAR_WIDTH}
                    height={height(flow.incomeMinor)}
                    rx="3"
                  />
                  <rect
                    className="flow-out"
                    x="50%"
                    transform="translate(1 0)"
                    y={y(Math.max(0, flow.expensesMinor))}
                    width={BAR_WIDTH}
                    height={height(flow.expensesMinor)}
                    rx="3"
                  />
                </svg>
                <span className="flow-month">{formatShortMonth(flow.month, locale)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function FlowTable({ flows, selected, currency, locale, onSelect }: ChartProps) {
  const money = (minor: number) => formatMoney(minor, currency, locale);
  return (
    <div className="flow-scroll">
      <table className="flow-table">
        <thead>
          <tr className="t3">
            <th scope="col">Month</th>
            <th scope="col" className="right">
              Income
            </th>
            <th scope="col" className="right">
              Expenses
            </th>
            <th scope="col" className="right">
              Kept
            </th>
          </tr>
        </thead>
        <tbody>
          {flows.months.map((flow) => (
            <tr className={flow.month === selected ? 'is-selected tnum' : 'tnum'} key={flow.month}>
              <th scope="row">
                <button type="button" className="flow-month-button" aria-pressed={flow.month === selected} onClick={() => onSelect(flow.month)}>
                  {formatMonth(flow.month, locale)}
                </button>
              </th>
              <td className="right">{money(flow.incomeMinor)}</td>
              <td className="right">{money(flow.expensesMinor)}</td>
              <td className="right flow-kept">{money(flow.keptMinor)}</td>
            </tr>
          ))}
        </tbody>
        {flows.months.length > 1 && (
          <tfoot>
            <tr className="tnum">
              <th scope="row">Total</th>
              <td className="right">{money(flows.incomeMinor)}</td>
              <td className="right">{money(flows.expensesMinor)}</td>
              <td className="right flow-kept">{money(flows.keptMinor)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

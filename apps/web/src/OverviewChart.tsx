import { useEffect, useRef } from 'react';
import { formatDay, formatMonthName, formatWeekdayDay } from './dates.ts';
import { formatMoney, formatWholeMoney } from './money.ts';
import type { DashboardMonth, Overview, StepChart } from './overview-figures.ts';

/**
 * The overview's balance line (D8): one flat step for each day over that day's column, so it lines up
 * with the day buttons under it. The line is a path in a stretched `viewBox` with no percentages; the
 * grid, the shaded column, the labels and the dot are SVG with percentage attributes beside it, so
 * the dot stays round (D10). The picked day's column is shaded under the line.
 */
export function StepChartView({ chart, overview, shown, locale }: { chart: StepChart; overview: Overview; shown: DashboardMonth; locale: string }) {
  const money = (minor: number) => formatMoney(minor, overview.currency, locale);
  const { openingMinor, totalMinor } = overview;
  const end = `${formatDay(shown.lastDate, locale)}`;
  // The text that stands in for the picture: where the line starts and where it ends.
  const description =
    totalMinor === undefined
      ? 'Total balance per day. No account was open yet.'
      : openingMinor === undefined
        ? `Total balance per day: ${money(totalMinor)} on ${end}.`
        : `Total balance per day, from ${money(openingMinor)} at the end of ${formatMonthName(shown.previousMonth, locale)} to ${money(totalMinor)} on ${end}.`;
  return (
    <div className="step-plot">
      <svg className="step-under" width="100%" height="100%" aria-hidden="true" focusable="false">
        <rect className="step-band" x={`${chart.band.x}%`} y="0" width={`${chart.band.width}%`} height="100%" />
        {chart.gridlines.map((line, index) => (
          <g key={line.valueMinor}>
            <line className="step-grid" x1="0" x2="100%" y1={`${line.y}%`} y2={`${line.y}%`} />
            {/* Under its line, as the design draws it; the lowest one above its line, where there is room. */}
            <text className="step-axis tnum" x="100%" y={`${line.y}%`} textAnchor="end" dy={index === 0 ? -4 : 14}>
              {formatWholeMoney(line.valueMinor, overview.currency, locale)}
            </text>
          </g>
        ))}
      </svg>
      <svg className="step-line-box" viewBox={`0 0 ${chart.columns} 100`} preserveAspectRatio="none" role="img" aria-label={description}>
        {chart.path !== '' && <path className="step-line" d={chart.path} vectorEffect="non-scaling-stroke" />}
      </svg>
      <svg className="step-over" width="100%" height="100%" aria-hidden="true" focusable="false">
        {chart.dot && <circle className="step-dot" cx={`${chart.dot.x}%`} cy={`${chart.dot.y}%`} r="7" />}
      </svg>
    </div>
  );
}

/**
 * A button for each day of the month, under the line. The day picked is pressed; the days after
 * today are off (D3). The column count is a class, not a style, which the Content-Security-Policy
 * would refuse (D10). Where the chart scrolls, as it does on a phone, the picked day is brought into
 * view when it changes, so it is not left off the edge.
 */
export function DayButtons({
  shown,
  columns,
  locale,
  onDay,
}: {
  shown: DashboardMonth;
  columns: number;
  locale: string;
  onDay: (day: number) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const picked = group.current?.querySelector('[aria-pressed="true"]');
    const box = group.current?.closest('.overview-scroll');
    if (!picked || !box || box.scrollWidth <= box.clientWidth) return;
    // Scrolls the box and nothing else: scrollIntoView could move the page too.
    const place = picked.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    box.scrollLeft += place.left - frame.left - (box.clientWidth - place.width) / 2;
  }, [shown.month, shown.day]);

  return (
    <div className={`day-buttons days-${columns}`} role="group" aria-label="Day of the month" ref={group}>
      {Array.from({ length: columns }, (_, index) => {
        const day = index + 1;
        const date = `${shown.month}-${String(day).padStart(2, '0')}`;
        return (
          <button
            type="button"
            className="day-button tnum"
            aria-label={formatDay(date, locale)}
            aria-pressed={day === shown.day}
            disabled={day > shown.countedDays}
            onClick={() => onDay(day)}
            key={day}
          >
            {day}
          </button>
        );
      })}
    </div>
  );
}

/** "Wed 25 Nov", with that day's balance, money in and money out, as the design's line above the chart. */
export function PickedDay({ overview, shown, locale }: { overview: Overview; shown: DashboardMonth; locale: string }) {
  const day = overview.days[shown.day - 1];
  const money = (minor: number) => formatMoney(minor, overview.currency, locale);
  return (
    <div className="overview-picked tnum" aria-live="polite">
      <strong>{formatWeekdayDay(`${shown.month}-${String(shown.day).padStart(2, '0')}`, locale)}</strong>
      <span>
        Balance <strong>{day?.balanceMinor === undefined ? '—' : money(day.balanceMinor)}</strong>
      </span>
      <span>
        In <strong>{money(day?.inMinor ?? 0)}</strong>
      </span>
      <span>
        Out <strong>{money(day?.outMinor ?? 0)}</strong>
      </span>
    </div>
  );
}

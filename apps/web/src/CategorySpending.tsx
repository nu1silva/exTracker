import { Fragment } from 'react';
import { Link } from 'react-router';
import type { Comparison, SpendingCategory, SpendingLine } from './analytics-figures.ts';
import { recordsLinkFor } from './analytics-address.ts';
import { formatMonth } from './dates.ts';
import { formatMoney } from './money.ts';

/** The height of a category's bar, and of a subcategory's, in pixels. The marker is taller than the bar. */
const BAR_HEIGHT = 16;
const SUB_HEIGHT = 8;
const ROW_HEIGHT = 24;

/** The name, with "(archived)" for a category that is: its records are still here. */
function nameOf(line: SpendingLine): string {
  return line.archived ? `${line.name} (archived)` : line.name;
}

/**
 * Spending by category for the selected month (D8): a bar for each top-level expense category, with
 * a marker where the month before stood, and the amounts in text, so the marker is not the only way
 * to read the comparison. A category opens into its subcategories, listed under it, so a
 * subcategory never stands without its parent.
 */
export function CategorySpending({
  spending,
  comparison,
  month,
  accountId,
  currency,
  locale,
  openId,
  onToggle,
}: {
  spending: SpendingCategory[];
  comparison: Comparison;
  /** The month selected, `2026-11`. */
  month: string;
  /** The account shown, which "See these records" keeps. */
  accountId: string | undefined;
  currency: string;
  locale: string;
  /** The category that is open. */
  openId: string | undefined;
  onToggle: (categoryId: string) => void;
}) {
  const money = (minor: number) => formatMoney(minor, currency, locale);
  return (
    <section className="card analytics-card" aria-labelledby="spending-title">
      <div className="card-head">
        <h2 id="spending-title" className="h2">
          Spending by category
        </h2>
        <span className="t3 marker-key">
          <svg width="2" height="14" aria-hidden="true" focusable="false">
            <line className="marker-line" x1="1" x2="1" y1="0" y2="14" />
          </svg>
          {comparison.label}
        </span>
      </div>

      {spending.length === 0 ? (
        <p className="t2">No spending in {formatMonth(month, locale)}.</p>
      ) : (
        <div className="spending-list">
          {spending.map((category) => {
            const open = openId === category.id;
            return (
              <Fragment key={category.id}>
                <button
                  type="button"
                  className="row catbar spending-row"
                  aria-expanded={open}
                  aria-controls={`spending-${category.id}`}
                  onClick={() => onToggle(category.id)}
                >
                  <span className="spending-name">
                    <span className="clip spending-title">{nameOf(category)}</span>
                    <span className="t3 tnum clip">
                      {category.previousMinor === 0 ? `Nothing in ${comparison.label}` : `${money(category.previousMinor)} in ${comparison.label}`}
                    </span>
                  </span>
                  <svg className="spending-bar" width="100%" height={ROW_HEIGHT} aria-hidden="true" focusable="false">
                    <rect
                      className={`bar-part ${category.className}`}
                      x="0"
                      y={(ROW_HEIGHT - BAR_HEIGHT) / 2}
                      width={`${category.barPercent}%`}
                      height={BAR_HEIGHT}
                    />
                    {category.markerPercent > 0 && (
                      <line className="marker-line" x1={`${category.markerPercent}%`} x2={`${category.markerPercent}%`} y1="0" y2={ROW_HEIGHT} />
                    )}
                  </svg>
                  <span className="tnum right spending-amount">{money(category.amountMinor)}</span>
                </button>
                {open && (
                  <ul className="spending-subs" id={`spending-${category.id}`}>
                    {category.subcategories.map((sub) => (
                      <li className="catbar spending-sub" key={sub.id}>
                        <span className="clip t2 spending-sub-name">{nameOf(sub)}</span>
                        <svg className="spending-bar" width="100%" height={SUB_HEIGHT + 4} aria-hidden="true" focusable="false">
                          <rect className={`bar-part ${category.className}`} x="0" y="2" width={`${sub.barPercent}%`} height={SUB_HEIGHT} />
                        </svg>
                        <span className="tnum right t2">{money(sub.amountMinor)}</span>
                      </li>
                    ))}
                    <li>
                      <Link className="spending-link" to={recordsLinkFor(month, category.id, accountId)}>
                        See these records
                      </Link>
                    </li>
                  </ul>
                )}
              </Fragment>
            );
          })}
        </div>
      )}
    </section>
  );
}

import type { MoneyRecord } from '@extracker/shared';
import { recordFacts, type RecordLookups } from './record-list.ts';

/**
 * A record's facts as a list of label and value: its date, accounts and category. The Records tab's
 * details and a frozen record in the drawer (D5) show the same list.
 */
export function RecordFactList({ record, lookups, locale }: { record: MoneyRecord; lookups: RecordLookups; locale: string }) {
  return (
    <dl className="record-facts">
      {recordFacts(record, lookups, locale).map((fact) => (
        <div className="record-fact" key={fact.label}>
          <dt className="t2">{fact.label}</dt>
          <dd className="tnum record-fact-value">
            {fact.swatchClass && <span className={`swatch category-swatch ${fact.swatchClass}`} aria-hidden="true" />}
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

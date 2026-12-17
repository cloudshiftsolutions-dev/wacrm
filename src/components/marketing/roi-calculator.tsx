'use client';

import { useId, useState } from 'react';

/**
 * A working estimate from the visitor's own numbers. Nothing here is a
 * claimed result: every input starts at an example value the visitor is
 * meant to change, and the maths is shown in the labels.
 */
export type Key = 'chats' | 'minutes' | 'share' | 'wage' | 'late' | 'convert' | 'order';

const FIELDS: { key: Key; label: string; unit: string; min: number; max: number; step: number }[] = [
  { key: 'chats', label: 'WhatsApp chats a day', unit: '', min: 0, max: 2000, step: 1 },
  { key: 'minutes', label: 'Minutes a person spends per chat', unit: 'min', min: 0, max: 60, step: 1 },
  { key: 'share', label: 'Chats the agent can fully handle', unit: '%', min: 0, max: 100, step: 5 },
  { key: 'wage', label: 'Staff cost per hour', unit: '₹', min: 0, max: 5000, step: 10 },
  { key: 'late', label: 'Enquiries a day after closing time', unit: '', min: 0, max: 500, step: 1 },
  { key: 'convert', label: 'Of those, how many would become customers', unit: '%', min: 0, max: 100, step: 5 },
  { key: 'order', label: 'Average sale value', unit: '₹', min: 0, max: 100000, step: 50 },
];

const START: Record<Key, number> = {
  chats: 40,
  minutes: 5,
  share: 60,
  wage: 150,
  late: 6,
  convert: 20,
  order: 500,
};

export const DAYS = 30;

/** The monthly estimate from the visitor's inputs; percentages are 0 to 100. */
export function roiEstimate(v: Record<Key, number>) {
  const hours = (v.chats * v.minutes * (v.share / 100) * DAYS) / 60;
  const staffSaved = hours * v.wage;
  const lateOrders = v.late * (v.convert / 100) * DAYS;
  const lateSales = lateOrders * v.order;
  return { hours, staffSaved, lateOrders, lateSales, total: staffSaved + lateSales };
}
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export function RoiCalculator() {
  const id = useId();
  const [v, setV] = useState(START);

  const set = (key: Key, raw: string, max: number) => {
    const n = Number(raw);
    setV((prev) => ({ ...prev, [key]: Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0 }));
  };

  const { hours, staffSaved, lateOrders, lateSales, total } = roiEstimate(v);

  return (
    <div className="lp-roi">
      <form className="lp-roi-form" onSubmit={(e) => e.preventDefault()} aria-describedby={`${id}-note`}>
        {FIELDS.map((f) => (
          <label key={f.key} className="lp-roi-field" htmlFor={`${id}-${f.key}`}>
            <span>{f.label}</span>
            <span className="lp-roi-input">
              {f.unit === '₹' ? <span aria-hidden="true">₹</span> : null}
              <input
                id={`${id}-${f.key}`}
                type="number"
                inputMode="numeric"
                min={f.min}
                max={f.max}
                step={f.step}
                value={v[f.key]}
                onChange={(e) => set(f.key, e.target.value, f.max)}
              />
              {f.unit && f.unit !== '₹' ? <span aria-hidden="true">{f.unit}</span> : null}
            </span>
          </label>
        ))}
      </form>

      <div className="lp-roi-result" aria-live="polite">
        <p className="lp-roi-label">Every month, about</p>
        <p className="lp-roi-total">{rupees.format(total)}</p>
        <dl className="lp-roi-lines">
          <div>
            <dt>Staff time freed</dt>
            <dd>
              {whole.format(hours)} hours, worth {rupees.format(staffSaved)}
            </dd>
          </div>
          <div>
            <dt>Enquiries answered after closing</dt>
            <dd>
              {whole.format(lateOrders)} new customers, worth {rupees.format(lateSales)}
            </dd>
          </div>
        </dl>
        <p id={`${id}-note`} className="lp-roi-note">
          An estimate from your numbers over {DAYS} days, not a promise. Change any figure to match your business.
        </p>
      </div>
    </div>
  );
}

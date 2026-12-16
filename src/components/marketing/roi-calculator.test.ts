import { describe, expect, it } from 'vitest';

import { DAYS, roiEstimate } from './roi-calculator';

const base = { chats: 40, minutes: 5, share: 60, wage: 150, late: 6, convert: 20, order: 500 };

describe('roiEstimate', () => {
  it('adds staff time freed and after-hours orders over a month', () => {
    const r = roiEstimate(base);
    expect(DAYS).toBe(30);
    expect(r.hours).toBeCloseTo(60); // 40 chats x 5 min x 60% x 30 days / 60
    expect(r.staffSaved).toBeCloseTo(9_000);
    expect(r.lateOrders).toBeCloseTo(36); // 6 x 20% x 30
    expect(r.lateSales).toBeCloseTo(18_000);
    expect(r.total).toBeCloseTo(27_000);
  });

  it('is zero when the agent handles nothing and no one orders late', () => {
    expect(roiEstimate({ ...base, share: 0, convert: 0 }).total).toBe(0);
  });
});

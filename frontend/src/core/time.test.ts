import { describe, expect, it } from 'vitest';
import { daysSpanned, tz } from './time';

describe('tz helper', () => {
  const la = tz('America/Los_Angeles');

  it('handles the spring-forward DST transition', () => {
    // 2026-03-08: clocks jump from 02:00 PST to 03:00 PDT (10:00 UTC).
    expect(la.hour(Date.UTC(2026, 2, 8, 9, 30))).toBe(1); // 01:30 PST
    expect(la.hour(Date.UTC(2026, 2, 8, 10, 30))).toBe(3); // 03:30 PDT
    expect(la.offset(Date.UTC(2026, 0, 15))).toBe(-8 * 3600_000);
    expect(la.offset(Date.UTC(2026, 6, 15))).toBe(-7 * 3600_000);
  });

  it('buckets days in local time, not UTC', () => {
    const t = Date.UTC(2026, 6, 1, 6, 30); // 2026-06-30 23:30 PDT
    expect(la.day(t)).toBe('2026-06-30');
    expect(tz('UTC').day(t)).toBe('2026-07-01');
    expect(la.weekday(t)).toBe(2); // Tuesday
  });

  it('computes local day boundaries across DST', () => {
    expect(la.startOfDay('2026-03-08')).toBe(Date.UTC(2026, 2, 8, 8));
    expect(la.endOfDay('2026-03-08')).toBe(Date.UTC(2026, 2, 9, 7) - 1); // 23-hour day
    expect(la.startOfDay('2026-11-01')).toBe(Date.UTC(2026, 10, 1, 7));
    expect(la.endOfDay('2026-11-01')).toBe(Date.UTC(2026, 10, 2, 8) - 1); // 25-hour day
  });

  it('supports half-hour offsets', () => {
    const kolkata = tz('Asia/Kolkata');
    expect(kolkata.hour(Date.UTC(2026, 0, 1, 18, 45))).toBe(0); // 00:15 IST next day
    expect(kolkata.day(Date.UTC(2026, 0, 1, 18, 45))).toBe('2026-01-02');
  });

  it('counts calendar days spanned', () => {
    expect(daysSpanned(Date.UTC(2026, 0, 1, 12), Date.UTC(2026, 0, 1, 13), 'UTC')).toBe(1);
    expect(daysSpanned(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31, 23), 'UTC')).toBe(365);
  });
});

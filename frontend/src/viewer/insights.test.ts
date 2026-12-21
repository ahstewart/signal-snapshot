import { describe, expect, it } from 'vitest';
import type { SnapshotBundle } from '../core/snapshot/types';
import { badgesFor, busiestMonth, monthlyMvps, conversationPairs, longestSilence, longestStreak, perDay, periodDays, talksMostWith } from './insights';

const hw = (at: Record<number, number>) => {
  const a = new Array(168).fill(0);
  for (const [i, n] of Object.entries(at)) a[Number(i)] = n;
  return a;
};

const bundle = {
  people: [
    { id: 'p1', name: 'Ann', messages: 100, reactionsGiven: 5, reactionsReceived: 50 },
    { id: 'p2', name: 'Bob', messages: 40, reactionsGiven: 30, reactionsReceived: 10 },
    { id: 'p3', name: 'Cat', messages: 25, reactionsGiven: 1, reactionsReceived: 1 },
  ],
  cube: {
    days: ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-05', '2026-02-06'],
    messagesByPersonDay: [
      [0, 0, 10],
      [0, 1, 10],
      [1, 2, 5],
      [2, 3, 60],
      [0, 4, 80],
    ],
    // Monday (1) 2am for Cat: the night owl. Ann mostly midday weekdays; Bob Saturdays.
    hourWeekday: { p1: hw({ [24 + 12]: 100 }), p2: hw({ [6 * 24 + 14]: 40 }), p3: hw({ [24 + 2]: 20, [24 + 13]: 5 }) },
    reactions: [],
    topEmojiGiven: {},
    topEmojiReceived: {},
    replies: [
      [0, 1, 7],
      [1, 0, 5],
      [2, 0, 3],
    ],
  },
} as unknown as SnapshotBundle;

describe('viewer insights', () => {
  it('finds streaks and silences across month boundaries', () => {
    expect(longestStreak(bundle.cube.days)).toEqual({ length: 3, from: '2026-01-30', to: '2026-02-01' });
    expect(longestSilence(bundle.cube.days)).toEqual({ days: 3, from: '2026-02-01', to: '2026-02-05' });
    expect(longestStreak([])).toBeNull();
  });

  it('finds the busiest month', () => {
    expect(busiestMonth(bundle)).toEqual({ month: '2026-02', messages: 145 });
  });

  it('names a top sender for each month', () => {
    expect(monthlyMvps(bundle)).toEqual([
      { month: '2026-01', personId: 'p1', messages: 20 },
      { month: '2026-02', personId: 'p1', messages: 80 },
    ]);
  });

  it('pairs reply counts in both directions', () => {
    expect(conversationPairs(bundle)[0]).toEqual({ a: 'p1', b: 'p2', count: 12 });
    expect(talksMostWith(bundle, 'p3')).toEqual({ personId: 'p1', count: 3 });
  });

  it('gives everyone a badge', () => {
    expect(badgesFor(bundle, 'p3').map((b) => [b.key, b.rank])).toContainEqual(['night', 1]);
    expect(badgesFor(bundle, 'p2').map((b) => [b.key, b.rank])).toContainEqual(['weekend', 1]);
    expect(badgesFor(bundle, 'p1')[0]).toMatchObject({ rank: 1 });
  });
});

describe('per-day rates', () => {
  it('counts the whole period, first to last day', () => {
    expect(periodDays(['2026-01-01', '2026-01-05', '2026-12-31'])).toBe(365);
    expect(periodDays([])).toBe(0);
  });
  it('picks a unit that reads naturally', () => {
    expect(perDay(930, 365)).toBe('2.5 a day');
    expect(perDay(36500, 365)).toBe('100 a day');
    expect(perDay(52, 365)).toBe('1 a week');
    expect(perDay(6, 365)).toBe('0.5 a month');
    expect(perDay(0, 365)).toBe('');
  });
});


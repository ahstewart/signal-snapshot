/** Derived "Wrapped" insights computed in the viewer from a SnapshotBundle. Pure functions. */
import type { SnapshotBundle } from '../core/snapshot/types';

const DAY_MS = 86_400_000;
const dayNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY_MS);

/** Calendar days from the chat's first to its last active day in the Wrapped, both included. */
export function periodDays(days: string[]): number {
  return days.length ? dayNum(days[days.length - 1]) - dayNum(days[0]) + 1 : 0;
}

/**
 * A total as a rate over `days`: "12 a day", "3.5 a day", or for rarer things "4 a week" or "2 a month".
 * One decimal below 10. Empty when there's nothing to say.
 */
export function perDay(total: number, days: number): string {
  if (!total || days <= 0) return '';
  const fmt = (v: number) => (v >= 10 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10));
  const daily = total / days;
  if (daily >= 0.95) return `${fmt(daily)} a day`;
  if (daily * 7 >= 0.95) return `${fmt(daily * 7)} a week`;
  return `${fmt(daily * 30.44)} a month`;
}

/** Longest run of consecutive calendar days with at least one message. */
export function longestStreak(days: string[]): { length: number; from: string; to: string } | null {
  if (!days.length) return null;
  let best = { length: 1, from: days[0], to: days[0] };
  let start = 0;
  for (let i = 1; i <= days.length; i++) {
    if (i < days.length && dayNum(days[i]) - dayNum(days[i - 1]) === 1) continue;
    const length = i - start;
    if (length > best.length) best = { length, from: days[start], to: days[i - 1] };
    start = i;
  }
  return best;
}

/** Longest gap (in whole days) with no messages at all, between the first and last active day. */
export function longestSilence(days: string[]): { days: number; from: string; to: string } | null {
  let best: { days: number; from: string; to: string } | null = null;
  for (let i = 1; i < days.length; i++) {
    const gap = dayNum(days[i]) - dayNum(days[i - 1]) - 1;
    if (gap > 0 && (!best || gap > best.days)) best = { days: gap, from: days[i - 1], to: days[i] };
  }
  return best;
}

/** Busiest calendar month (YYYY-MM) by messages. */
export function busiestMonth(b: SnapshotBundle): { month: string; messages: number } | null {
  const byMonth = new Map<string, number>();
  for (const [, d, n] of b.cube.messagesByPersonDay) {
    const m = b.cube.days[d].slice(0, 7);
    byMonth.set(m, (byMonth.get(m) ?? 0) + n);
  }
  let best: { month: string; messages: number } | null = null;
  for (const [month, messages] of byMonth) if (!best || messages > best.messages) best = { month, messages };
  return best;
}

/** The top sender of each calendar month, in order. */
export function monthlyMvps(b: SnapshotBundle): { month: string; personId: string; messages: number }[] {
  const byMonth = new Map<string, Map<number, number>>();
  for (const [p, d, n] of b.cube.messagesByPersonDay) {
    const m = b.cube.days[d].slice(0, 7);
    const per = byMonth.get(m) ?? byMonth.set(m, new Map()).get(m)!;
    per.set(p, (per.get(p) ?? 0) + n);
  }
  return [...byMonth.entries()]
    .sort(([a], [c]) => a.localeCompare(c))
    .map(([month, per]) => {
      const [p, messages] = [...per.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0];
      return { month, personId: b.people[p].id, messages };
    });
}

export const fmtShortMonth = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' });

export const fmtMonth = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Undirected reply counts between two people, strongest first. */
export function conversationPairs(b: SnapshotBundle): { a: string; b: string; count: number }[] {
  const pairs = new Map<string, number>();
  for (const [x, y, n] of b.cube.replies ?? []) {
    const key = x < y ? `${x},${y}` : `${y},${x}`;
    pairs.set(key, (pairs.get(key) ?? 0) + n);
  }
  return [...pairs.entries()]
    .map(([k, count]) => {
      const [x, y] = k.split(',').map(Number);
      return { a: b.people[x].id, b: b.people[y].id, count };
    })
    .sort((p, q) => q.count - p.count);
}

/** Who this person talks with most (replies in either direction). */
export function talksMostWith(b: SnapshotBundle, personId: string): { personId: string; count: number } | null {
  for (const p of conversationPairs(b)) {
    if (p.a === personId) return { personId: p.b, count: p.count };
    if (p.b === personId) return { personId: p.a, count: p.count };
  }
  return null;
}

export interface Badge {
  key: string;
  label: string;
  rank: number;
  of: number;
}

/** Share of a person's messages sent in the given local hours. */
function hourShare(hw: number[] | undefined, hours: (h: number) => boolean): number {
  if (!hw) return 0;
  let inRange = 0;
  let total = 0;
  hw.forEach((n, i) => {
    total += n;
    if (hours(i % 24)) inRange += n;
  });
  return total ? inRange / total : 0;
}

const MIN_MESSAGES = 20;

/**
 * Rankings among the people in the snapshot. Everyone with enough messages gets their best
 * placements (top 3, or their single best rank if they have no top-3 finish).
 */
export function badgesFor(b: SnapshotBundle, personId: string): Badge[] {
  const active = b.people.filter((p) => p.messages > 0);
  const regular = active.filter((p) => p.messages >= MIN_MESSAGES);
  const metrics: { key: string; label: string; pool: typeof active; value: (p: (typeof active)[number]) => number }[] = [
    { key: 'messages', label: 'chattiest', pool: active, value: (p) => p.messages },
    { key: 'given', label: 'most generous with reactions', pool: active, value: (p) => p.reactionsGiven },
    { key: 'received', label: 'most reacted-to', pool: active, value: (p) => p.reactionsReceived },
    { key: 'ratio', label: 'best reactions per message', pool: regular, value: (p) => p.reactionsReceived / p.messages },
    { key: 'night', label: 'night owl', pool: regular, value: (p) => hourShare(b.cube.hourWeekday[p.id], (h) => h < 5) },
    { key: 'morning', label: 'early bird', pool: regular, value: (p) => hourShare(b.cube.hourWeekday[p.id], (h) => h >= 5 && h < 9) },
    {
      key: 'weekend',
      label: 'weekend warrior',
      pool: regular,
      value: (p) => {
        const hw = b.cube.hourWeekday[p.id];
        if (!hw) return 0;
        const total = hw.reduce((s, n) => s + n, 0);
        const weekend = hw.slice(0, 24).reduce((s, n) => s + n, 0) + hw.slice(144).reduce((s, n) => s + n, 0);
        return total ? weekend / total : 0;
      },
    },
  ];
  const all: Badge[] = [];
  for (const m of metrics) {
    if (m.pool.length < 2 || !m.pool.some((p) => p.id === personId)) continue;
    const mine = m.value(m.pool.find((p) => p.id === personId)!);
    if (mine <= 0) continue;
    const rank = 1 + m.pool.filter((p) => m.value(p) > mine).length;
    all.push({ key: m.key, label: m.label, rank, of: m.pool.length });
  }
  all.sort((x, y) => x.rank / x.of - y.rank / y.of || x.rank - y.rank);
  const podium = all.filter((x) => x.rank <= 3);
  return podium.length ? podium : all.slice(0, 1);
}

export const ordinalBadge = (x: Badge) => `#${x.rank} ${x.label} (of ${x.of})`;

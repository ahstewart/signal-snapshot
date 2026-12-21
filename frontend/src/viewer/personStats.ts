/**
 * Per-person statistics derived from a SnapshotBundle, for the personal story cards and for the
 * builder's spirit-unit assignment (components/personas.ts). Pure.
 */
import type { SnapshotBundle } from '../core/snapshot/types';
import { longestSilence, longestStreak } from './insights';

/** Only pictures embedded in the bundle are shown; nothing is ever loaded from a URL. */
export const isImageDataUrl = (s: string | undefined): s is string => !!s && /^data:image\/(png|jpeg|webp|gif);base64,/.test(s);

export interface PersonFeatures {
  id: string;
  name: string;
  messages: number;
  given: number;
  received: number;
  receivedPerMessage: number;
  givenPerMessage: number;
  /** Messages per local hour of day (0-23) and per weekday (0 = Sunday). */
  hours: number[];
  weekdays: number[];
  night: number; // share sent 00:00-04:59
  morning: number; // 05:00-08:59
  afternoon: number; // 12:00-16:59
  office: number; // weekdays 09:00-16:59
  weekend: number;
  sunday: number;
  thursday: number;
  /** How evenly messages spread over the 24 hours, 0 (one hour) to 1 (perfectly even). */
  spread: number;
  activeDays: number;
  activeMonths: number;
  streak: number;
  /** Longest run of days without a message, between this person's own first and last message. */
  gap: number;
  peak: { day: string; count: number } | null;
  firstDay: string | null;
  /** Messages in the first and second half of the snapshot's active period. */
  firstHalf: number;
  secondHalf: number;
  uniqueEmojis: number;
  topEmoji: string | null;
  topEmojiShare: number;
  /** People they had at least 3 back-and-forths with, and all back-and-forths they were part of. */
  partners: number;
  exchanges: number;
  awards: number;
}

const share = (n: number, total: number) => (total ? n / total : 0);

export function personFeatures(b: SnapshotBundle): PersonFeatures[] {
  const days = b.cube.days;
  const mid = days.length ? (Date.parse(days[0]) + Date.parse(days[days.length - 1])) / 2 : 0;
  const byPerson = new Map<number, { day: string; n: number }[]>();
  for (const [p, d, n] of b.cube.messagesByPersonDay) {
    const list = byPerson.get(p) ?? byPerson.set(p, []).get(p)!;
    list.push({ day: days[d], n });
  }
  const partnerCounts = new Map<number, Map<number, number>>();
  for (const [x, y, n] of b.cube.replies ?? []) {
    if (x === y) continue;
    for (const [a, c] of [
      [x, y],
      [y, x],
    ]) {
      const m = partnerCounts.get(a) ?? partnerCounts.set(a, new Map()).get(a)!;
      m.set(c, (m.get(c) ?? 0) + n);
    }
  }
  const awards = Object.values(b.analytics.awards ?? {});

  return b.people.map((p, index) => {
    const hw = b.cube.hourWeekday[p.id] ?? [];
    const hours = Array.from({ length: 24 }, (_, h) => [0, 1, 2, 3, 4, 5, 6].reduce((s, wd) => s + (hw[wd * 24 + h] ?? 0), 0));
    const weekdays = Array.from({ length: 7 }, (_, wd) => hw.slice(wd * 24, wd * 24 + 24).reduce((s, n) => s + n, 0));
    const total = hours.reduce((s, n) => s + n, 0);
    const hourShare = (from: number, to: number) => share(hours.slice(from, to).reduce((s, n) => s + n, 0), total);
    let office = 0;
    for (let wd = 1; wd <= 5; wd++) for (let h = 9; h < 17; h++) office += hw[wd * 24 + h] ?? 0;
    const entropy = hours.reduce((s, n) => (n ? s - (n / total) * Math.log(n / total) : s), 0);

    const mine = (byPerson.get(index) ?? []).sort((x, y) => x.day.localeCompare(y.day));
    const myDays = mine.map((x) => x.day);
    const peak = mine.reduce<{ day: string; count: number } | null>((best, x) => (!best || x.n > best.count ? { day: x.day, count: x.n } : best), null);
    const partners = partnerCounts.get(index) ?? new Map<number, number>();
    const given = b.cube.topEmojiGiven[p.id] ?? [];

    return {
      id: p.id,
      name: p.name,
      messages: p.messages,
      given: p.reactionsGiven,
      received: p.reactionsReceived,
      receivedPerMessage: p.messages ? p.reactionsReceived / p.messages : 0,
      givenPerMessage: p.messages ? p.reactionsGiven / p.messages : 0,
      hours,
      weekdays,
      night: hourShare(0, 5),
      morning: hourShare(5, 9),
      afternoon: hourShare(12, 17),
      office: share(office, total),
      weekend: share(weekdays[0] + weekdays[6], total),
      sunday: share(weekdays[0], total),
      thursday: share(weekdays[4], total),
      spread: total ? entropy / Math.log(24) : 0,
      activeDays: myDays.length,
      activeMonths: new Set(myDays.map((d) => d.slice(0, 7))).size,
      streak: longestStreak(myDays)?.length ?? 0,
      gap: longestSilence(myDays)?.days ?? 0,
      peak,
      firstDay: myDays[0] ?? null,
      firstHalf: mine.filter((x) => Date.parse(x.day) <= mid).reduce((s, x) => s + x.n, 0),
      secondHalf: mine.filter((x) => Date.parse(x.day) > mid).reduce((s, x) => s + x.n, 0),
      uniqueEmojis: b.individual[p.id]?.uniqueReactions?.length ?? 0,
      topEmoji: given[0]?.emoji ?? null,
      topEmojiShare: share(given[0]?.count ?? 0, p.reactionsGiven),
      partners: [...partners.values()].filter((n) => n >= 3).length,
      exchanges: [...partners.values()].reduce((s, n) => s + n, 0),
      awards: awards.filter((a) => a.winnerId === p.id || a.coWinnerId === p.id).length,
    };
  });
}

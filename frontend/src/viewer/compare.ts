/**
 * How one person compares to the rest of the chat: the stats where they're furthest from everyone else,
 * Spotify "top 1% of listeners" style. Pure (bundle aggregates only) and unit-tested.
 *
 * Averages are over everyone else in the chat, so a big talker doesn't drag their own average up.
 */
import type { SnapshotBundle } from '../core/snapshot/types';
import { fmtNum } from './format';
import { personFeatures, type PersonFeatures } from './personStats';

/** Rates and percentages only count people with this many messages. */
export const COMPARE_MIN_MESSAGES = 20;

interface MetricDef {
  key: string;
  /** "#1 for <noun>", "the group average for <noun>". */
  noun: string;
  /** Set for stats where coming last is worth a (friendly) mention: "Fewest reactions given". */
  low?: string;
  /** Only people with COMPARE_MIN_MESSAGES messages take part. */
  rate?: boolean;
  value: (f: PersonFeatures) => number | null;
  fmt: (v: number) => string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const perTen = (v: number) => `${(Math.round(v * 100) / 10).toLocaleString()} per 10 messages`;
const count = (one: string, many = `${one}s`) => (v: number) => `${fmtNum(Math.round(v))} ${Math.round(v) === 1 ? one : many}`;

const METRICS: MetricDef[] = [
  { key: 'messages', noun: 'messages sent', low: 'Fewest messages sent', value: (f) => f.messages, fmt: count('message') },
  { key: 'given', noun: 'reactions given', low: 'Fewest reactions given', value: (f) => f.given, fmt: count('reaction') },
  { key: 'received', noun: 'reactions received', value: (f) => f.received, fmt: count('reaction') },
  { key: 'receivedRate', noun: 'reactions per message', rate: true, value: (f) => f.receivedPerMessage, fmt: perTen },
  { key: 'givenRate', noun: 'reacting to others', low: 'Stingiest with reactions', rate: true, value: (f) => f.givenPerMessage, fmt: (v) => `${perTen(v)} sent` },
  { key: 'night', noun: 'late-night messages', rate: true, value: (f) => f.night, fmt: (v) => `${pct(v)} of messages after midnight` },
  { key: 'morning', noun: 'early-morning messages', rate: true, value: (f) => f.morning, fmt: (v) => `${pct(v)} of messages before 9 AM` },
  { key: 'weekend', noun: 'weekend messages', rate: true, value: (f) => f.weekend, fmt: (v) => `${pct(v)} of messages on weekends` },
  { key: 'office', noun: 'texting on the clock', rate: true, value: (f) => f.office, fmt: (v) => `${pct(v)} of messages 9 to 5 on weekdays` },
  { key: 'days', noun: 'days active', low: 'Fewest days active', value: (f) => f.activeDays, fmt: count('day') },
  { key: 'streak', noun: 'longest streak', value: (f) => f.streak, fmt: (v) => `${count('day')(v)} in a row` },
  { key: 'peak', noun: 'biggest single day', value: (f) => f.peak?.count ?? null, fmt: count('message') },
  { key: 'emojis', noun: 'reaction variety', value: (f) => f.uniqueEmojis, fmt: count('different emoji', 'different emojis') },
  { key: 'partners', noun: 'people talked with', value: (f) => f.partners, fmt: count('person', 'people') },
  { key: 'awards', noun: 'awards won', value: (f) => f.awards, fmt: count('award') },
];

export interface Comparison {
  key: string;
  /** Top of the chart (high) or bottom (low). */
  direction: 'high' | 'low';
  noun: string;
  mine: string;
  /** Everyone else's average, formatted. */
  others: string;
  /** mine / others' average; Infinity when everyone else is at zero. */
  ratio: number;
  rank: number;
  of: number;
  /** Shares the rank with someone else. */
  tied: boolean;
  /** How extreme, for ordering. */
  score: number;
  /** One line for a list, e.g. "#1 for reactions given: 512 reactions, 2.8× the group average." */
  line: string;
}

export const fmtRatio = (r: number) => `${(Math.round(r * 10) / 10).toLocaleString()}×`;

/** The person's most extreme stats compared to everyone else in the chat, most extreme first. */
export function compareToGroup(b: SnapshotBundle, personId: string): Comparison[] {
  const features = personFeatures(b);
  const me = features.find((f) => f.id === personId);
  if (!me) return [];
  const out: Comparison[] = [];

  for (const m of METRICS) {
    const pool = features.filter((f) => (!m.rate || f.messages >= COMPARE_MIN_MESSAGES) && m.value(f) != null);
    if (pool.length < 3 || !pool.includes(me)) continue;
    const mine = m.value(me)!;
    const others = pool.filter((f) => f !== me).map((f) => m.value(f)!);
    const avg = others.reduce((s, v) => s + v, 0) / others.length;
    const rank = 1 + others.filter((v) => v > mine).length;
    const of = pool.length;
    const tied = others.some((v) => v === mine);
    const place = `${tied ? 'Joint ' : ''}#${rank}`;

    if (rank <= 2 && mine > 0 && mine > avg) {
      const ratio = avg > 0 ? mine / avg : Infinity;
      if (ratio < 1.25) continue;
      const above = Number.isFinite(ratio) ? (ratio >= 1.95 ? `${fmtRatio(ratio)} the group average` : `${Math.round((ratio - 1) * 100)}% above the group average`) : 'and nobody else has any';
      out.push({
        key: m.key,
        direction: 'high',
        noun: m.noun,
        mine: m.fmt(mine),
        others: m.fmt(avg),
        ratio,
        rank,
        of,
        tied,
        score: (Number.isFinite(ratio) ? Math.log2(ratio) : 3) + (rank === 1 && !tied ? 0.5 : 0) - (tied ? 0.3 : 0),
        line: `${place} for ${m.noun}: ${m.fmt(mine)}, ${above}.`,
      });
    } else if (m.low && rank === of && avg > 0 && mine <= avg * 0.6) {
      // Coming last counts a little less than coming first.
      out.push({
        key: m.key,
        direction: 'low',
        noun: m.noun,
        mine: m.fmt(mine),
        others: m.fmt(avg),
        ratio: mine / avg,
        rank,
        of,
        tied,
        score: 0.8 * Math.min(3, Math.log2(avg / Math.max(mine, avg / 8))),
        line: `${m.low}: ${m.fmt(mine)}, against an average of ${m.fmt(avg)}.`,
      });
    }
  }

  // "Top 🔥 sender": a big share of all the chat's reactions with one emoji.
  const totals = new Map(b.analytics.reactions.top_emojis.map((e) => [e.emoji, e.count]));
  const n = features.length;
  let best: Comparison | null = null;
  for (const e of b.cube.topEmojiGiven[personId] ?? []) {
    const total = totals.get(e.emoji) ?? 0;
    if (total < 10 || n < 3) continue;
    const share = e.count / total;
    if (share < Math.max(0.3, 2 / n)) continue;
    const score = Math.log2(share * n);
    if (!best || score > best.score) {
      best = {
        key: 'emoji',
        direction: 'high',
        noun: `${e.emoji} reactions`,
        mine: pct(share),
        others: pct(1 / n),
        ratio: share * n,
        rank: 1,
        of: n,
        tied: false,
        score,
        line: `${pct(share)} of all the ${e.emoji} reactions in the chat came from ${me.name}.`,
      };
    }
  }
  if (best) out.push(best);

  return out.sort((x, y) => y.score - x.score);
}

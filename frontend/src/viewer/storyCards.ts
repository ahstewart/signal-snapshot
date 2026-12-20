/**
 * The Wrapped story's cards as plain data (no React/MUI), so they render on screen (StoryMode), as PNG
 * share images (shareCard) and in unit tests.
 */
import type { ReactNode } from 'react';
import type { SnapshotBundle } from '../core/snapshot/types';
import { featuredAwards } from '../core/snapshot/featured';
import { awardAmount } from '../utils/awardText';
import { fmtDay, fmtHour, fmtNum, fmtRange } from './format';
import { busiestMonth, conversationPairs, fmtMonth, fmtShortMonth, longestSilence, longestStreak, monthlyMvps } from './insights';

/** A story card as plain data, so the same card renders on screen and as a PNG share image. */
export interface StoryCard {
  key: string;
  label: string;
  big?: string;
  lines: string[];
  /** Headed groups of lines after the main ones, e.g. "Runner-ups". */
  sections?: { title: string; lines: string[] }[];
  /** A short explanation of what the card measures. */
  note?: string;
  /** Interactive cards (e.g. "find yourself") aren't shareable as images. */
  custom?: () => ReactNode;
}

/** Long lists (rankings, everyone's words) use a smaller line size so they fit on a phone. */
export const isCompact = (c: StoryCard) => c.lines.length + (c.sections ?? []).reduce((n, s) => n + s.lines.length + 1, 0) > 7;

/** "2026" when the snapshot covers a single calendar year, else null. */
function snapshotYear(b: SnapshotBundle): string | null {
  const year = (ms: number) => new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: b.meta.timeZone }).format(ms);
  const first = b.meta.startMs != null ? year(b.meta.startMs) : b.cube.days[0]?.slice(0, 4);
  const last = b.meta.endMs != null ? year(b.meta.endMs) : b.cube.days[b.cube.days.length - 1]?.slice(0, 4);
  return first && first === last ? first : null;
}

const listOf = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const pct = (n: number, total: number) => (total ? Math.round((n * 100) / total) : 0);

/** Reactions per message as "per 100 messages", one decimal below 10. */
const per100 = (rate: number) => {
  const v = rate * 100;
  return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
};

const RANKINGS: { key: 'funniestUsers' | 'mostLovedUsers' | 'mostShockingUsers' | 'mostDislikedUsers'; title: string; unit: string; note: string }[] = [
  {
    key: 'funniestUsers',
    title: '😂 Funniest',
    unit: 'laughs',
    note: "😂 and 🤣 reactions from other people, with laughs per 100 messages in brackets. The order balances how often they got one per message against how much they posted, so neither a few lucky messages nor sheer volume wins on its own.",
  },
  {
    key: 'mostLovedUsers',
    title: '❤️ Most loved',
    unit: 'hearts',
    note: '❤️, 😍 and 🥰 reactions from other people, with hearts per 100 messages in brackets. The order balances how often they got one per message against how much they posted, so neither a few lucky messages nor sheer volume wins on its own.',
  },
  {
    key: 'mostShockingUsers',
    title: '😮 Most shocking',
    unit: 'gasps',
    note: '😮, 🤯 and 😱 reactions from other people, with gasps per 100 messages in brackets. The order balances how often they got one per message against how much they posted, so neither a few lucky messages nor sheer volume wins on its own.',
  },
  {
    key: 'mostDislikedUsers',
    title: '👎 Most disliked',
    unit: 'thumbs down',
    note: '👎 reactions from other people, with thumbs down per 100 messages in brackets. The order balances how often they got one per message against how much they posted, so neither a few lucky messages nor sheer volume wins on its own. Sorry.',
  },
];

export function buildStoryCards(bundle: SnapshotBundle): StoryCard[] {
  const { meta, analytics: a, people } = bundle;
  const out: StoryCard[] = [];
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const year = snapshotYear(bundle);
  const chats = meta.conversations.map((c) => c.name);

  out.push({
    key: 'intro',
    label: fmtRange(meta),
    big: `Welcome to your ${year ? `${year} ` : ''}Signal Snapshot`,
    lines: [
      `for the ${listOf(chats)} group chat${chats.length > 1 ? 's' : ''}`,
      ...(meta.subtitle ? [meta.subtitle] : []),
      `${people.length} people. Let's see what you got up to.`,
    ],
  });

  const totalMessages = a.kpis.total_messages;
  const days = Object.entries(a.message_counts.by_day);
  const busiest = days.reduce<[string, number] | null>((best, d) => (!best || d[1] > best[1] ? d : best), null);
  out.push({
    key: 'messages',
    label: 'Together you sent',
    big: fmtNum(totalMessages),
    lines: [
      'messages',
      `That's ${fmtNum(a.kpis.avg_messages_per_day)} a day.`,
      ...(busiest ? [`Busiest day: ${fmtDay(busiest[0])}, with ${fmtNum(busiest[1])} messages.`] : []),
    ],
  });

  const totalReactions = a.reactions.total_reactions;
  if (totalReactions > 0) {
    const giver = [...people].sort((x, y) => y.reactionsGiven - x.reactionsGiven)[0];
    const receiver = [...people].sort((x, y) => y.reactionsReceived - x.reactionsReceived)[0];
    out.push({
      key: 'reactions',
      label: 'And you reacted',
      big: fmtNum(totalReactions),
      lines: [
        "times to each other's messages",
        `About ${fmtNum(Math.round((totalReactions / Math.max(1, totalMessages)) * 10))} reactions for every 10 messages.`,
        ...(giver?.reactionsGiven ? [`Most generous: ${giver.name} (${fmtNum(giver.reactionsGiven)} given)`] : []),
        ...(receiver?.reactionsReceived ? [`Most reacted to: ${receiver.name} (${fmtNum(receiver.reactionsReceived)} received)`] : []),
      ],
    });
  }

  const hours = Object.entries(a.message_counts.by_hour).map(([h, n]) => [Number(h), n] as const);
  if (hours.length) {
    const [peak, peakN] = hours.reduce((best, h) => (h[1] > best[1] ? h : best));
    const night = hours.filter(([h]) => h < 5).reduce((s, [, n]) => s + n, 0);
    out.push({
      key: 'hour',
      label: 'Peak hour',
      big: fmtHour(peak),
      lines: [
        `${fmtNum(peakN)} messages were sent in that hour of the day.`,
        ...(night > 0 ? [`${fmtNum(night)} were sent between midnight and 5 AM. Go to sleep.`] : []),
      ],
    });
  }

  const streak = longestStreak(bundle.cube.days);
  if (streak && streak.length >= 3) {
    const silence = longestSilence(bundle.cube.days);
    out.push({
      key: 'streak',
      label: 'Longest streak',
      big: `${fmtNum(streak.length)} days`,
      lines: [
        `in a row with messages, from ${fmtDay(streak.from)} to ${fmtDay(streak.to)}.`,
        ...(silence && silence.days >= 3 ? [`Longest silence: ${fmtNum(silence.days)} days, after ${fmtDay(silence.from)}.`] : []),
      ],
    });
  }

  const month = busiestMonth(bundle);
  if (month && bundle.cube.days.length > 31) {
    out.push({ key: 'month', label: 'Busiest month', big: fmtMonth(month.month), lines: [`${fmtNum(month.messages)} messages`] });
  }

  const mvps = monthlyMvps(bundle);
  if (mvps.length >= 2) {
    const shown = mvps.slice(-12);
    const multiYear = new Set(shown.map((m) => m.month.slice(0, 4))).size > 1;
    const winners = new Set(shown.map((m) => m.personId));
    out.push(
      winners.size === 1
        ? { key: 'mvps', label: 'Monthly MVP', big: name(shown[0].personId), lines: [`sent the most messages in all ${shown.length} months. Unstoppable.`] }
        : {
            key: 'mvps',
            label: 'Monthly MVPs',
            lines: shown.map((m) => `${fmtShortMonth(m.month)}${multiYear ? ` ${m.month.slice(2, 4)}` : ''}: ${name(m.personId)} (${fmtNum(m.messages)})`),
            note: 'Who sent the most messages each month.',
          },
    );
  }

  const top = people.filter((p) => p.messages > 0).slice(0, 10);
  if (top.length) {
    out.push({
      key: 'chatters',
      label: 'Top chatters',
      lines: top.map((p, i) => `#${i + 1}  ${p.name}: ${fmtNum(p.messages)} (${pct(p.messages, totalMessages)}%)`),
      note: 'Messages sent, and each person’s share of the whole chat. Every text, photo, GIF, sticker, poll and voice note counts as one message; reactions don’t count.',
    });
  }

  const pairs = conversationPairs(bundle);
  if (pairs.length && people.length > 2) {
    const runners = pairs.slice(1, 5);
    out.push({
      key: 'duos',
      label: 'The chattiest duo',
      big: `${name(pairs[0].a)} & ${name(pairs[0].b)}`,
      lines: [`${fmtNum(pairs[0].count)} back-and-forths`],
      sections: runners.length ? [{ title: 'Runner-ups', lines: runners.map((p, i) => `#${i + 2}  ${name(p.a)} & ${name(p.b)}: ${fmtNum(p.count)}`) }] : [],
      note: 'A back-and-forth is one of them replying within 10 minutes of the other.',
    });
  }

  if (bundle.words) {
    const rows = people.filter((p) => bundle.words![p.id]?.length);
    if (rows.length) {
      out.push({
        key: 'words',
        label: 'Words that are so you',
        lines: rows.map((p) => `${p.name}: "${bundle.words![p.id][0].word}"`),
        note: "Not the word each person uses most, but the one they use far more than everyone else in the chat. Their verbal fingerprint.",
      });
    }
  }

  if (a.reactions.top_emojis.length) {
    out.push({
      key: 'emojis',
      label: "The group's favourite reactions",
      big: a.reactions.top_emojis.slice(0, 3).map((e) => e.emoji).join(' '),
      lines: a.reactions.top_emojis.slice(0, 5).map((e) => `${e.emoji} × ${fmtNum(e.count)}`),
    });
  }

  // Awards: a stage-setting card, the top-10 reaction rankings, then a few featured awards.
  const rankings = RANKINGS.filter((r) => (a[r.key] ?? []).length > 0);
  const featured = featuredAwards(a.awards, meta.featuredAwards);
  if (rankings.length || featured.length) {
    out.push({
      key: 'awards-intro',
      label: 'And now',
      big: 'The Awards',
      lines: [
        ...(rankings.length ? ['First, the rankings: who made the group laugh, swoon and gasp.'] : []),
        ...(featured.length ? [`Then ${featured.length === 1 ? 'one award' : `${featured.length} awards`} for the year's standout performances.`] : []),
      ],
      note: 'Every other award is waiting on the Explore tab.',
    });
  }
  for (const r of rankings) {
    out.push({
      key: `rank-${r.key}`,
      label: r.title,
      lines: a[r.key].slice(0, 10).map((u, i) => `#${i + 1}  ${u.name}: ${fmtNum(u.totalReacts)} ${r.unit} (${per100(u.rawRate ?? u.rate)} per 100)`),
      note: r.note,
    });
  }
  for (const key of featured) {
    const award = a.awards[key];
    out.push({
      key: `award-${key}`,
      label: `🏆 ${award.title ?? key}`,
      big: award.winner ?? '',
      lines: [awardAmount(award.count, award.suffix)],
      note: award.description,
    });
  }
  return out;
}

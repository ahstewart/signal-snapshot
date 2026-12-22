/**
 * The Wrapped story's cards as plain data (no React/MUI), so they render on screen (StoryMode), as PNG
 * share images (shareCard) and in unit tests.
 */
import type { ReactNode } from 'react';
import type { SnapshotBundle } from '../core/snapshot/types';
import { featuredAwards } from '../core/snapshot/featured';
import { awardAmount } from '../utils/awardText';
import { fmtDay, fmtHour, fmtNum, fmtRange, zoneName } from './format';
import { rankingDetail, RANKING_DEFS } from './rankings';
import { badgesFor, busiestMonth, conversationPairs, fmtMonth, fmtShortMonth, longestSilence, longestStreak, monthlyMvps, ordinalBadge, talksMostWith } from './insights';
import { compareToGroup, COMPARE_MIN_MESSAGES, fmtRatio } from './compare';
import { isImageDataUrl, personFeatures } from './personStats';

/** A story card as plain data, so the same card renders on screen and as a PNG share image. */
export interface StoryCard {
  key: string;
  label: string;
  /** A line above the big text, e.g. "The Clyde to your Bonnie"; `strong` parts are bold and underlined. */
  subtitle?: TextRun[];
  /** The lines are free text (e.g. a write-up): show them as plain paragraphs, never as labels or rankings. */
  plain?: boolean;
  /** A small bar chart under the headline, e.g. messages per hour of the day. */
  chart?: CardChart;
  /** The card's decorative emoji. Unset: see cardIcon(). */
  icon?: string;
  big?: string;
  lines: string[];
  /**
   * Headed groups of lines after the main ones, e.g. "Runner-ups". In an `awards` section each line is
   * "Title — description".
   */
  sections?: { title: string; lines: string[]; awards?: boolean }[];
  /** A short explanation of what the card measures. */
  note?: string;
  /** Show the note under the title, before the details (e.g. how a ranking is decided). */
  noteFirst?: boolean;
  /** A portrait: an emoji on a coloured disc, or an uploaded picture. */
  picture?: { emoji: string; colors?: [string, string]; image?: string; alt: string };
  /** A line shown large, e.g. words of wisdom. */
  quote?: string;
  /** A multiple-choice question; the viewer taps an option to see the answer. Not shareable as an image. */
  quiz?: StoryQuiz;
  /** Interactive cards (e.g. "find yourself") aren't shareable as images. */
  custom?: () => ReactNode;
}

/** A small bar chart: one bar per value, the `highlight` one bright, labels under the bars at `ticks`. */
export interface CardChart {
  values: number[];
  highlight?: number;
  ticks?: [index: number, label: string][];
}

/** Decorative emoji by card key (rank cards use the emoji in their label; cards with a portrait have none). */
const ICONS: [RegExp, string][] = [
  [/^intro$/, '🎉'],
  [/^messages$/, '💬'],
  [/^reactions$/, '🙌'],
  [/^emojis$/, '😂'],
  [/^hour$/, '⏰'],
  [/^streak$/, '🔥'],
  [/^month$/, '📅'],
  [/^mvps$/, '🥇'],
  [/^chatters$/, '📣'],
  [/^duos$/, '👯'],
  [/^words$/, '🗣️'],
  [/^rankings-intro$/, '📊'],
  [/^(awards-intro|award-.*|me-awards)$/, '🏆'],
  [/^quiz-/, '❓'],
  [/^me-quiz$/, '🧠'],
  [/^who$/, '👀'],
  [/^me-messages$/, '💬'],
  [/^me-reactions$/, '✨'],
  [/^me-time$/, '🕰️'],
  [/^me-soulmate$/, '💞'],
  [/^me-standout$/, '⭐'],
  [/^me-compare$/, '⚖️'],
  [/^me-blurb$/, '📝'],
  [/^me-wisdom$/, '🔮'],
  [/^me-end$/, '👋'],
];

/** The emoji drawn large and faint in the card's corner, or null. */
export function cardIcon(card: StoryCard): string | null {
  if (card.picture) return null;
  if (card.icon) return card.icon;
  if (card.key.startsWith('rank-')) return /^\p{Extended_Pictographic}\uFE0F?/u.exec(card.label)?.[0] ?? '📊';
  return ICONS.find(([re]) => re.test(card.key))?.[1] ?? null;
}

const HOUR_TICKS: [number, string][] = [
  [0, '12 AM'],
  [6, '6 AM'],
  [12, '12 PM'],
  [18, '6 PM'],
];
const WEEKDAY_TICKS: [number, string][] = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, k) => [k, d]);
const argMax = (xs: number[]) => xs.reduce((best, x, k) => (x > xs[best] ? k : best), 0);

/** 24 counts as an hour-of-day chart, the peak highlighted. */
const hourChart = (hours: number[]): CardChart => ({ values: hours, highlight: argMax(hours), ticks: HOUR_TICKS });

/** Messages per weekday (0 = Sunday), for everyone or one person. */
function weekdayTotals(b: SnapshotBundle, personId?: string): number[] {
  const out = Array<number>(7).fill(0);
  for (const [id, hw] of Object.entries(b.cube.hourWeekday)) if (!personId || id === personId) hw.forEach((n, k) => (out[Math.floor(k / 24)] += n));
  return out;
}

/** Messages per calendar month over the whole period (empty months included), for everyone or one person. */
function monthChart(b: SnapshotBundle, personIndex?: number): CardChart | undefined {
  const days = b.cube.days;
  if (!days.length) return undefined;
  const months: string[] = [];
  for (let m = days[0].slice(0, 7); m <= days[days.length - 1].slice(0, 7); ) {
    months.push(m);
    const [y, mo] = m.split('-').map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  if (months.length < 3) return undefined;
  const values = Array<number>(months.length).fill(0);
  for (const [p, d, n] of b.cube.messagesByPersonDay) if (personIndex == null || p === personIndex) values[months.indexOf(days[d].slice(0, 7))] += n;
  const every = months.length <= 12 ? 1 : Math.ceil(months.length / 6);
  const short = months.length <= 12;
  return {
    values,
    highlight: argMax(values),
    ticks: months.flatMap((m, k): [number, string][] => (k % every ? [] : [[k, short ? fmtShortMonth(m).charAt(0) : fmtShortMonth(m)]])),
  };
}

/** A piece of a styled line. */
export interface TextRun {
  text: string;
  strong?: boolean;
}

/** The plain text of styled runs. */
export const runsText = (runs: TextRun[]) => runs.map((r) => r.text).join('');

export interface StoryQuiz {
  question: string;
  /** A hint under the question, e.g. the award's description. */
  hint?: string;
  options: string[];
  /** Index of the right option. */
  answer: number;
  /** Shown once the viewer has picked. */
  reveal: string[];
}

/** Awards and comparisons that count messages by time of day, so their cards say which time zone. */
const CLOCK_AWARDS = new Set(['most_night_owl', 'most_early_bird', 'on_the_clock']);
const CLOCK_COMPARISONS = new Set(['night', 'morning', 'office']);

/** "Times are in Pacific Time." plus anyone counted in their own zone: "Sam's are in Eastern Time." */
export function timesNote(bundle: SnapshotBundle): string {
  const byZone = new Map<string, string[]>();
  for (const [id, zone] of Object.entries(bundle.meta.personTimeZones ?? {})) {
    const person = bundle.people.find((p) => p.id === id);
    if (!person) continue;
    const z = zoneName(zone);
    byZone.set(z, [...(byZone.get(z) ?? []), `${person.name}'s`]);
  }
  const and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
  return [
    `Times are in ${zoneName(bundle.meta.timeZone)}.`,
    ...[...byZone].map(([z, names]) => `${and(names)} are in ${z}.`),
  ].join(' ');
}

/** One person's zone: "Times are in Eastern Time." */
const personTimesNote = (bundle: SnapshotBundle, personId: string) =>
  `Times are in ${zoneName(bundle.meta.personTimeZones?.[personId] ?? bundle.meta.timeZone)}.`;

const withNote = (note: string | undefined, extra: string) => (note ? `${note}${/[.!?]$/.test(note) ? '' : '.'} ${extra}` : extra);

/** A small deterministic shuffle, so a quiz's options stay put between renders and viewers. */
function shuffled<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The right answer plus up to three wrong ones, in a stable shuffled order. */
function choices(right: string, wrong: string[], seed: string): Pick<StoryQuiz, 'options' | 'answer'> {
  const options = shuffled([right, ...[...new Set(wrong)].filter((w) => w !== right).slice(0, 3)], seed);
  return { options, answer: options.indexOf(right) };
}

/** Wrong numbers that are plausible: some below, some above the real one, all different. */
function numberChoices(n: number, seed: string): Pick<StoryQuiz, 'options' | 'answer'> {
  const wrong: string[] = [];
  for (const m of shuffled([0.4, 0.6, 1.5, 2.1, 2.8], seed)) {
    const v = Math.max(1, Math.round(n * m));
    if (v !== n && !wrong.includes(fmtNum(v))) wrong.push(fmtNum(v));
  }
  return choices(fmtNum(n), wrong, seed);
}

/** Quiz awards worth guessing, in order of preference, after the group's own custom awards. */
const QUIZ_AWARDS = [
  'most_night_owl',
  'most_early_bird',
  'conversation_killer',
  'double_texter',
  'laugh_track',
  'caps_lock',
  'interrogator',
  'speed_demon',
  'left_on_read',
  'evidence_destroyer',
  'essayist',
  'typo_patrol',
  'weekend_warrior',
  'comeback_kid',
];

/** Long lists (rankings, everyone's words) use a smaller line size so they fit on a phone. */
export const isCompact = (c: StoryCard) => c.lines.length + (c.sections ?? []).reduce((n, s) => n + s.lines.length + 1, 0) > 7;

/**
 * One line of a card, read for display: a ranked row ("#1  Ann: 120 laughs (12 per 100)"), a
 * labelled fact ("Busiest day: 3 March, with 412 messages.") or a plain sentence. The card data stays
 * plain strings; this only decides how the screen and the PNG show them.
 */
export type CardItem =
  | { kind: 'ranked'; rank: number; name: string; value: string; detail?: string }
  | { kind: 'fact'; label: string; value: string; detail?: string }
  | { kind: 'award'; title: string; description?: string }
  | { kind: 'text'; text: string };

export const AWARD_SEPARATOR = ' — ';

/** "Night Owl — Sent the most messages after midnight" -> an award item. */
export function parseAwardLine(line: string): CardItem {
  const at = line.indexOf(AWARD_SEPARATOR);
  return at < 0 ? { kind: 'award', title: line } : { kind: 'award', title: line.slice(0, at), description: line.slice(at + AWARD_SEPARATOR.length) };
}

/** "Ann (12 given)" -> ["Ann", "12 given"]; a trailing full stop is dropped. */
function splitDetail(v: string): [string, string | undefined] {
  const m = /^(.+?)\s+\(([^()]+)\)\.?$/u.exec(v);
  return m ? [m[1], m[2]] : [v, undefined];
}

export function parseCardLine(line: string): CardItem {
  // "#2 night owl (of 7)"
  const badge = /^#(\d+)\s+([^:]+?)\s+\(of (\d+)\)$/u.exec(line);
  if (badge) return { kind: 'ranked', rank: Number(badge[1]), name: badge[2], value: `of ${badge[3]}` };
  // "#1  Ann: 1,234 (23%)", "#2  Ann & Bob: 88". Names start with a capital or a non-letter, which
  // keeps sentences like "#1 for longest streak: …" out.
  const ranked = /^#(\d+)\s+((?!\p{Ll}).+?):\s+(.+)$/u.exec(line);
  if (ranked && !ranked[3].includes(': ')) {
    const [value, detail] = splitDetail(ranked[3]);
    return { kind: 'ranked', rank: Number(ranked[1]), name: ranked[2], value, detail };
  }
  const fact = /^([^:]{1,28}):\s+(.+)$/u.exec(line);
  if (fact && !fact[2].includes(': ')) {
    const [value, detail] = splitDetail(fact[2]);
    return { kind: 'fact', label: fact[1], value, detail };
  }
  return { kind: 'text', text: line };
}

export interface CardLayout {
  /** The words that finish the big number or name ("messages", "peak hour"). */
  caption?: string;
  items: CardItem[];
  sections: { title: string; items: CardItem[] }[];
}

/** How a card is laid out: headline caption, then the detail items and sections. */
export function cardLayout(card: StoryCard): CardLayout {
  const lines = [...card.lines];
  let caption: string | undefined;
  const first = lines[0];
  if (!card.plain && card.big && first && !first.includes(':') && (/^[\p{Ll}\d]/u.test(first) || first.length <= 40)) caption = lines.shift();
  return {
    caption,
    items: lines.map((l): CardItem => (card.plain ? { kind: 'text', text: l } : parseCardLine(l))),
    sections: (card.sections ?? []).map((s) => ({ title: s.title, items: s.lines.map(s.awards ? parseAwardLine : parseCardLine) })),
  };
}

/** "2026" when the snapshot covers a single calendar year, else null. */
export function snapshotYear(b: SnapshotBundle): string | null {
  const year = (ms: number) => new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: b.meta.timeZone }).format(ms);
  const first = b.meta.startMs != null ? year(b.meta.startMs) : b.cube.days[0]?.slice(0, 4);
  const last = b.meta.endMs != null ? year(b.meta.endMs) : b.cube.days[b.cube.days.length - 1]?.slice(0, 4);
  return first && first === last ? first : null;
}

const listOf = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const pct = (n: number, total: number) => (total ? Math.round((n * 100) / total) : 0);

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
    chart: (() => {
      const week = weekdayTotals(bundle);
      return week.some((n) => n > 0) ? { values: week, highlight: argMax(week), ticks: WEEKDAY_TICKS } : undefined;
    })(),
    big: fmtNum(totalMessages),
    lines: [
      'messages',
      `That's ${fmtNum(a.kpis.avg_messages_per_day)} a day.`,
      ...(busiest ? [`Busiest day: ${fmtDay(busiest[0])}, with ${fmtNum(busiest[1])} messages.`] : []),
    ],
  });

  const names = people.map((p) => p.name);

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

  // Quiz: the runner-up reaction (the top one is usually a laugh, too easy), between the reaction total and
  // the card that lists them.
  const emojis = a.reactions.top_emojis;
  if (emojis.length >= 3) {
    out.push({
      key: 'quiz-emoji',
      label: 'Quiz time',
      lines: [],
      quiz: {
        question: `What was the group's most used reaction after ${emojis[0].emoji}?`,
        ...choices(emojis[1].emoji, emojis.slice(2, 5).map((e) => e.emoji), `${meta.title}|emoji`),
        reveal: [`${emojis[1].emoji}, ${fmtNum(emojis[1].count)} times (${emojis[0].emoji}: ${fmtNum(emojis[0].count)}).`],
      },
    });
  }

  // The group's top reactions.
  if (a.reactions.top_emojis.length) {
    out.push({
      key: 'emojis',
      label: "The group's favorite reactions",
      big: a.reactions.top_emojis.slice(0, 3).map((e) => e.emoji).join(' '),
      lines: a.reactions.top_emojis.slice(0, 5).map((e, i) => `#${i + 1}  ${e.emoji}: ${fmtNum(e.count)}`),
    });
  }

  // Quiz: who sent the most (asked before the leaderboard gives it away).
  const chatty = people.filter((p) => p.messages > 0);
  if (chatty.length >= 3) {
    out.push({
      key: 'quiz-chatter',
      label: 'Quiz time',
      lines: [],
      quiz: {
        question: 'Who sent the most messages?',
        ...choices(chatty[0].name, [...chatty.slice(1, 4).map((p) => p.name), ...shuffled(names, `${meta.title}|chatter`)], `${meta.title}|chatter`),
        reveal: [`${chatty[0].name}, with ${fmtNum(chatty[0].messages)} messages.`],
      },
    });
  }

  const hours = Object.entries(a.message_counts.by_hour).map(([h, n]) => [Number(h), n] as const);
  if (hours.length) {
    const [peak, peakN] = hours.reduce((best, h) => (h[1] > best[1] ? h : best));
    const night = hours.filter(([h]) => h < 5).reduce((s, [, n]) => s + n, 0);
    out.push({
      key: 'hour',
      label: 'Peak hour',
      chart: hourChart(Array.from({ length: 24 }, (_, h) => a.message_counts.by_hour[String(h).padStart(2, '0')] ?? 0)),
      big: fmtHour(peak),
      lines: [
        `${fmtNum(peakN)} messages were sent in that hour of the day.`,
        ...(night > 0 ? [`${fmtNum(night)} were sent between midnight and 5 AM.`] : []),
      ],
      note: timesNote(bundle),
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
    out.push({ key: 'month', label: 'Busiest month', big: fmtMonth(month.month), lines: [`${fmtNum(month.messages)} messages`], chart: monthChart(bundle) });
  }

  // Quiz: the most messages one person sent in a day.
  let topDay: [number, number, number] | null = null;
  for (const row of bundle.cube.messagesByPersonDay) if (!topDay || row[2] > topDay[2]) topDay = row;
  if (topDay && topDay[2] >= 5 && people.length >= 2) {
    const [pi, di, n] = topDay;
    out.push({
      key: 'quiz-day',
      label: 'Quiz time',
      lines: [],
      quiz: {
        question: "What's the most messages one person sent in a single day?",
        ...numberChoices(n, `${meta.title}|day`),
        reveal: [`${people[pi]?.name ?? '?'} sent ${fmtNum(n)} messages on ${fmtDay(bundle.cube.days[di])}.`],
      },
    });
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
            noteFirst: true,
          },
    );
  }

  const top = people.filter((p) => p.messages > 0).slice(0, 10);
  if (top.length) {
    out.push({
      key: 'chatters',
      label: 'Message leaderboard',
      lines: top.map((p, i) => `#${i + 1}  ${p.name}: ${fmtNum(p.messages)} (${pct(p.messages, totalMessages)}%)`),
      note: 'Messages sent, and each person’s share of the whole chat. Every text, photo, GIF, sticker, poll and voice note counts as one message; reactions don’t count.',
      noteFirst: true,
    });
  }

  const pairs = conversationPairs(bundle);
  if (pairs.length >= 3 && people.length > 2) {
    const pair = (p: (typeof pairs)[number]) => `${name(p.a)} & ${name(p.b)}`;
    out.push({
      key: 'quiz-duo',
      label: 'Quiz time',
      lines: [],
      quiz: {
        question: 'Which two talked to each other the most?',
        ...choices(pair(pairs[0]), pairs.slice(1, 4).map(pair), `${meta.title}|duo`),
        reveal: [`${pair(pairs[0])}, with ${fmtNum(pairs[0].count)} back-and-forths.`],
      },
    });
  }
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
        label: "What's your word?",
        lines: rows.map((p) => `${p.name}: "${bundle.words![p.id][0].word}"`),
        note: "Not the word each person uses most, but the one they use far more than everyone else in the chat.",
        noteFirst: true,
      });
    }
  }

  // Rankings: their own intro card, then the top 10 for each reaction.
  const rankings = RANKING_DEFS.filter((r) => r.inStory && (a[r.key] ?? []).length > 0);
  if (rankings.length) {
    out.push({
      key: 'rankings-intro',
      label: 'And now',
      big: 'Some rankings',
      lines: [],
      note: 'The top 10 for each kind of reaction. The full lists are on the Explore tab.',
    });
  }
  const funniest = a.funniestUsers ?? [];
  if (rankings.some((r) => r.key === 'funniestUsers') && funniest.length >= 2 && people.length >= 3) {
    const top = funniest[0];
    out.push({
      key: 'quiz-funniest',
      label: 'Quiz time',
      lines: [],
      quiz: {
        question: 'Who do you think tops the Funniest ranking?',
        ...choices(top.name, [...funniest.slice(1, 4).map((u) => u.name), ...shuffled(names, `${meta.title}|funny`)], `${meta.title}|funniest`),
        reveal: [`${top.name}, with ${fmtNum(top.totalReacts)} laughs.`, 'The full rankings start on the next card.'],
      },
    });
  }
  for (const r of rankings) {
    out.push({
      key: `rank-${r.key}`,
      label: r.title,
      lines: a[r.key].slice(0, 10).map((u, i) => `#${i + 1}  ${u.name}: ${fmtNum(u.totalReacts)} ${r.unit} (${rankingDetail(r, u)})`),
      note: r.note,
      noteFirst: true,
    });
  }

  // Awards: their own intro card, then a few featured awards.
  const featured = featuredAwards(a.awards, meta.featuredAwards);
  if (featured.length) {
    out.push({
      key: 'awards-intro',
      label: rankings.length ? 'Next up' : 'And now',
      big: 'Some awards',
      lines: [],
      note: 'Every other award is waiting on the Explore tab.',
    });
  }
  for (const key of featured) {
    const award = a.awards[key];
    out.push({
      key: `award-${key}`,
      label: `🏆 ${award.title ?? key}`,
      big: award.winner ?? '',
      lines: [awardAmount(award.count, award.suffix)],
      note: CLOCK_AWARDS.has(key) ? withNote(award.description, timesNote(bundle)) : award.description,
    });
  }
  const quizKey =
    people.length >= 3
      ? [...Object.keys(a.awards).filter((k) => k.startsWith('custom:')), ...QUIZ_AWARDS].find((k) => {
          const w = a.awards[k];
          return w?.winner && !w.coWinnerId && !featured.includes(k) && names.includes(w.winner);
        })
      : undefined;
  if (quizKey) {
    const award = a.awards[quizKey];
    out.push({
      key: 'quiz-award',
      label: 'Quiz time',
      lines: [],
      quiz: {
        question: `Who won ${award.title ?? 'this award'}?`,
        hint: award.description || undefined,
        ...choices(award.winner!, shuffled(names, `${meta.title}|award`), `${meta.title}|${quizKey}`),
        reveal: [`${award.winner}: ${awardAmount(award.count, award.suffix)}.`, ...(CLOCK_AWARDS.has(quizKey) ? [timesNote(bundle)] : [])],
      },
    });
  }
  return out;
}

/** The quiz verdict, from the share of answers right. */
function quizVerdict(share: number): string {
  if (share === 1) return 'A perfect score. Either paying attention or cheating.';
  if (share >= 2 / 3) return 'Knows the group well. Possibly too well.';
  if (share >= 1 / 3) return 'Has clearly been skimming the chat.';
  return 'Has never opened this chat in their life.';
}

/**
 * The viewer's quiz results, shareable as an image: how many of the story's quizzes they got right. It comes
 * at the end of the group cards, before the viewer picks their name, so it names nobody.
 * `picks` = quiz card key -> option index tapped. Null until they've answered at least one.
 */
export function quizScoreCard(bundle: SnapshotBundle, cards: StoryCard[], picks: Record<string, number>): StoryCard | null {
  const quizzes = cards.filter((c) => c.quiz);
  if (!quizzes.some((c) => picks[c.key] != null)) return null;
  const right = quizzes.filter((c) => picks[c.key] === c.quiz!.answer).length;
  const skipped = quizzes.filter((c) => picks[c.key] == null).length;
  return {
    key: 'me-quiz',
    label: bundle.meta.quizTitle?.trim() || 'How well do you know the group?',
    big: `${right}/${quizzes.length}`,
    lines: ['quiz score', quizVerdict(right / quizzes.length)],
    sections: [
      {
        title: 'The questions',
        lines: quizzes.map((c) => `${picks[c.key] == null ? '–' : picks[c.key] === c.quiz!.answer ? '✓' : '✗'} ${c.quiz!.question}`),
      },
    ],
    ...(skipped ? { note: `${skipped} skipped.` } : {}),
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The cards a viewer gets after picking their own name: their stats, awards, then (when the creator
 * turned them on) their spirit unit, animal doppelgänger and words of wisdom.
 */
export function buildPersonalCards(bundle: SnapshotBundle, personId: string): StoryCard[] {
  const { people, analytics: a } = bundle;
  const person = people.find((p) => p.id === personId);
  const f = personFeatures(bundle).find((x) => x.id === personId);
  if (!person || !f) return [];
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const out: StoryCard[] = [];
  const total = a.kpis.total_messages;

  const rank = 1 + people.filter((p) => p.messages > person.messages).length;
  out.push({
    key: 'me-messages',
    label: `${person.name}'s year`,
    chart: person.messages ? monthChart(bundle, people.indexOf(person)) : undefined,
    big: fmtNum(person.messages),
    lines: [
      person.messages === 1 ? 'message sent' : 'messages sent',
      ...(person.messages ? [`#${rank} of ${people.length} in the chat, ${pct(person.messages, total)}% of all messages.`] : []),
      ...(f.activeDays ? [`Active on ${fmtNum(f.activeDays)} of ${fmtNum(bundle.cube.days.length)} days.`] : []),
      ...(f.peak && f.peak.count > 1 ? [`Biggest day: ${fmtDay(f.peak.day)}, with ${fmtNum(f.peak.count)} messages.`] : []),
      ...(f.streak >= 3 ? [`Longest streak: ${fmtNum(f.streak)} days in a row.`] : []),
    ],
  });

  const ind = bundle.individual[personId];
  const given = (bundle.cube.topEmojiGiven[personId] ?? []).slice(0, 10);
  if (person.reactionsGiven || person.reactionsReceived) {
    out.push({
      key: 'me-reactions',
      label: `${person.name}'s reactions`,
      big: f.topEmoji ?? undefined,
      lines: [
        ...(f.topEmoji ? [`${f.name}'s go-to reaction`] : []),
        `Gave ${fmtNum(person.reactionsGiven)}, received ${fmtNum(person.reactionsReceived)}.`,
        ...(ind?.receivedMostReactionsFrom
          ? [`Biggest fan: ${ind.receivedMostReactionsFrom.name} (${fmtNum(ind.receivedMostReactionsFrom.count)} reactions received)`]
          : []),
        ...(ind?.reactedToMost ? [`Reacted to most: ${ind.reactedToMost.name} (${fmtNum(ind.reactedToMost.count)} reactions made)`] : []),
      ],
      sections: given.length > 1 ? [{ title: `${person.name}'s top reactions`, lines: given.map((e, k) => `#${k + 1}  ${e.emoji}: ${fmtNum(e.count)}`) }] : [],
    });
  }

  if (person.messages > 0) {
    const hour = f.hours.reduce((best, c, h) => (c > f.hours[best] ? h : best), 0);
    const day = f.weekdays.reduce((best, c, d) => (c > f.weekdays[best] ? d : best), 0);
    out.push({
      key: 'me-time',
      chart: hourChart(f.hours),
      label: `When ${person.name} texts`,
      big: fmtHour(hour),
      lines: [
        'peak hour',
        `Favorite day: ${WEEKDAYS[day]}.`,
        ...(f.night >= 0.05 ? [`${Math.round(f.night * 100)}% of their messages were sent between midnight and 5 AM.`] : []),
      ],
      note: personTimesNote(bundle, personId),
    });
  }

  // Who they talk to most, with the creator's duo for this person when there is one.
  const soulmate = talksMostWith(bundle, personId);
  if (soulmate) {
    const duo = bundle.duos?.[personId];
    out.push({
      key: 'me-soulmate',
      label: 'Signal Soulmate',
      ...(duo ? { subtitle: [{ text: 'The ' }, { text: duo[0], strong: true }, { text: ' to your ' }, { text: duo[1], strong: true }] } : {}),
      big: name(soulmate.personId),
      lines: [`${fmtNum(soulmate.count)} back-and-forths with ${person.name}`],
      note: 'A back-and-forth is one of them replying within 10 minutes of the other.',
    });
  }

  out.push(...comparisonCards(bundle, personId, person.name));

  const won = Object.values(a.awards ?? {}).filter((w) => w.winnerId === personId || w.coWinnerId === personId);
  const badges = badgesFor(bundle, personId).map(ordinalBadge);
  const ranks = badges.length ? [{ title: 'Rankings', lines: badges.slice(0, 3) }] : [];
  const SHOWN_AWARDS = 5;
  out.push(
    won.length
      ? {
          key: 'me-awards',
          label: `${person.name}'s trophy cabinet`,
          big: `${won.length} award${won.length === 1 ? '' : 's'}`,
          lines: [],
          sections: [
            {
              title: 'Awards',
              awards: true,
              lines: won.slice(0, SHOWN_AWARDS).map((w) => [w.title ?? '', w.description].filter(Boolean).join(AWARD_SEPARATOR)),
            },
            ...ranks,
          ],
          note: won.length > SHOWN_AWARDS ? `Plus ${won.length - SHOWN_AWARDS} more on ${person.name}'s page.` : undefined,
        }
      : {
          key: 'me-awards',
          label: `${person.name}'s trophy cabinet`,
          big: 'Empty',
          lines: ['No awards this year. Plenty of room on the shelf.'],
          sections: ranks,
        },
  );

  const persona = bundle.personas?.[personId];
  const portrait = (p: { emoji: string; colors?: [string, string]; image?: string; name: string }) => ({
    emoji: p.emoji,
    colors: p.colors,
    image: isImageDataUrl(p.image) ? p.image : undefined,
    alt: p.name,
  });
  if (persona?.unit) {
    out.push({ key: 'me-unit', label: 'Your spirit unit', picture: portrait(persona.unit), big: persona.unit.name, lines: [persona.unit.blurb] });
  }
  if (persona?.bodyPart) {
    out.push({
      key: 'me-bodypart',
      label: 'Your body part',
      picture: portrait(persona.bodyPart),
      big: persona.bodyPart.name,
      lines: persona.bodyPart.blurb ? [persona.bodyPart.blurb] : [],
      note: 'If the group chat were one body.',
    });
  }
  if (persona?.animal) {
    out.push({ key: 'me-animal', label: 'Your animal doppelgänger', picture: portrait(persona.animal), big: persona.animal.name, lines: [persona.animal.blurb] });
  }
  // The creator's write-up about them (e.g. from the local AI script), just before their words of wisdom.
  const blurb = bundle.blurbs?.[personId]?.trim();
  if (blurb) out.push({ key: 'me-blurb', label: 'Your year in a nutshell', big: person.name, lines: [blurb], plain: true });
  if (persona?.wisdom) {
    const year = snapshotYear(bundle);
    out.push({ key: 'me-wisdom', label: `Words of wisdom for ${year ? Number(year) + 1 : 'the year ahead'}`, lines: [], quote: persona.wisdom });
  }
  return out;
}

/** "Where Ann stands out" (their single most extreme stat) and "Ann vs the group" (the next few). */
function comparisonCards(bundle: SnapshotBundle, personId: string, name: string): StoryCard[] {
  const all = compareToGroup(bundle, personId);
  // The headline needs an exact rank (the emoji share has none), and awards get the next card to themselves.
  const head = all.find((c) => c.direction === 'high' && c.key !== 'emoji' && c.key !== 'awards');
  const note = `Averages are for everyone else in the chat. Rates and percentages only count people with at least ${COMPARE_MIN_MESSAGES} messages.`;
  if (!head && all.length) return [{ key: 'me-compare', label: `${name} vs the group`, lines: all.slice(0, 5).map((c) => c.line), note }];
  if (!head) {
    return [
      {
        key: 'me-standout',
        label: `Where ${name} stands out`,
        big: 'Nowhere',
        lines: [`${name} didn't top or bottom a single chart this year. Perfectly balanced, as all things should be.`],
      },
    ];
  }
  const standing =
    head.of >= 10 && !head.tied
      ? `Top ${Math.max(1, Math.round((head.rank / head.of) * 100))}% of the chat.`
      : `${head.tied ? 'Joint ' : ''}#${head.rank} of ${head.of} in the chat.`;
  const cards: StoryCard[] = [
    {
      key: 'me-standout',
      label: `Where ${name} stands out`,
      big: Number.isFinite(head.ratio) ? fmtRatio(head.ratio) : `#${head.rank}`,
      lines: [
        Number.isFinite(head.ratio) ? `the group average for ${head.noun}` : `for ${head.noun}, and nobody else has any`,
        `${name}: ${head.mine}. Everyone else: ${head.others} on average.`,
        standing,
      ],
      ...(CLOCK_COMPARISONS.has(head.key) ? { note: timesNote(bundle) } : {}),
    },
  ];
  const rest = all.filter((c) => c !== head).slice(0, 5);
  if (rest.length) {
    cards.push({
      key: 'me-compare',
      label: `${name} vs the group`,
      lines: rest.map((c) => c.line),
      note: rest.some((c) => CLOCK_COMPARISONS.has(c.key)) ? `${note} ${timesNote(bundle)}` : note,
    });
  }
  return cards;
}

/**
 * Metrics over the canonical schema. Every function takes Filters and respects all of
 * {conversationIds, startMs/endMs, timeZone}. All SQL uses bound parameters.
 *
 * Time-zone bucketing uses the SQL functions registered by registerTimeFunctions():
 *   local_day(ms, zoneSpec(f), author_id) -> 'YYYY-MM-DD', local_hour(…) -> 0..23, local_dow(…) -> 0 (Sun)..6,
 *   in the author's own zone when they have one (Filters.personTimeZones), else in f.timeZone
 */
import type { Database, SqlValue } from 'sql.js';
import { emojiKey, mergeEmojiCounts } from './emoji';
import { all, one, placeholders } from './sql';
import { DAY_NAMES, daysSpanned, tz } from './time';
import type {
  AnalyticsData,
  Award,
  Conversation,
  CustomAwardDef,
  PointRule,
  DirectChatStats,
  EmotionUserData,
  Filters,
  IndividualStatsData,
  User,
} from './types';

/**
 * The zone argument of the local_* functions: the filters' IANA zone, or, when some people have their
 * own (Filters.personTimeZones), JSON {"d": default zone, "p": {personId: zone}}, so that
 * local_hour(ms, spec, author_id) buckets each person's messages in their own zone.
 */
export function zoneSpec(f: Filters): string {
  const p = Object.fromEntries(Object.entries(f.personTimeZones ?? {}).filter(([, z]) => z && z !== f.timeZone));
  return Object.keys(p).length ? JSON.stringify({ d: f.timeZone, p }) : f.timeZone;
}

const parsedSpecs = new Map<string, { d: string; p: Record<string, string> }>();
function zoneFor(spec: string, who?: string | null): string {
  if (!spec.startsWith('{')) return spec;
  let z = parsedSpecs.get(spec);
  if (!z) parsedSpecs.set(spec, (z = JSON.parse(spec) as { d: string; p: Record<string, string> }));
  return (who != null && z.p[who]) || z.d;
}

export function registerTimeFunctions(db: Database) {
  // Always (ms, zone spec, author id): sql.js frees a function when the same name is registered again, so
  // there is one version per name.
  db.create_function('local_day', (ms: number, zone: string, who: string | null) => tz(zoneFor(zone, who)).day(ms));
  db.create_function('local_hour', (ms: number, zone: string, who: string | null) => tz(zoneFor(zone, who)).hour(ms));
  db.create_function('local_dow', (ms: number, zone: string, who: string | null) => tz(zoneFor(zone, who)).weekday(ms));
}

// ---------------------------------------------------------------------------------------------
// Scoping helpers

interface Clause {
  sql: string;
  params: SqlValue[];
}

/** WHERE fragment (without "WHERE") restricting messages aliased `m` to the filter scope. */
export function messageScope(f: Filters, alias = 'm', opts: { ignoreDates?: boolean } = {}): Clause {
  const parts: string[] = ['1=1'];
  const params: SqlValue[] = [];
  if (f.conversationIds && f.conversationIds.length) {
    parts.push(`${alias}.conversation_id IN ${placeholders(f.conversationIds.length)}`);
    params.push(...f.conversationIds);
  }
  if (!opts.ignoreDates) {
    if (f.startMs != null) {
      parts.push(`${alias}.sent_at >= ?`);
      params.push(f.startMs);
    }
    if (f.endMs != null) {
      parts.push(`${alias}.sent_at <= ?`);
      params.push(f.endMs);
    }
  }
  return { sql: parts.join(' AND '), params };
}

/** Reactions are dated by when they were made (reacted_at), scoped to conversations via their message. */
function reactionScope(f: Filters): Clause {
  const parts: string[] = ['1=1'];
  const params: SqlValue[] = [];
  if (f.conversationIds && f.conversationIds.length) {
    parts.push(`m.conversation_id IN ${placeholders(f.conversationIds.length)}`);
    params.push(...f.conversationIds);
  }
  if (f.startMs != null) {
    parts.push('r.reacted_at >= ?');
    params.push(f.startMs);
  }
  if (f.endMs != null) {
    parts.push('r.reacted_at <= ?');
    params.push(f.endMs);
  }
  return { sql: parts.join(' AND '), params };
}

function personNames(db: Database): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of all<{ id: string; display_name: string }>(db, 'SELECT id, display_name FROM person')) {
    out[r.id] = r.display_name;
  }
  return out;
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

// ---------------------------------------------------------------------------------------------
// Conversations

export function listConversations(db: Database, f: Filters): Conversation[] {
  const dateParts: string[] = [];
  const params: SqlValue[] = [];
  if (f.startMs != null) {
    dateParts.push('AND m.sent_at >= ?');
    params.push(f.startMs);
  }
  if (f.endMs != null) {
    dateParts.push('AND m.sent_at <= ?');
    params.push(f.endMs);
  }
  let where = '';
  if (f.conversationIds && f.conversationIds.length) {
    where = `WHERE c.id IN ${placeholders(f.conversationIds.length)}`;
    params.push(...f.conversationIds);
  }
  const rows = all<{ id: string; name: string; kind: string; members: number; n: number; first: number | null; last: number | null }>(
    db,
    `SELECT c.id, c.name, c.kind,
            (SELECT COUNT(*) FROM conversation_member cm WHERE cm.conversation_id = c.id) AS members,
            COUNT(m.id) AS n, MIN(m.sent_at) AS first, MAX(m.sent_at) AS last
     FROM conversation c
     LEFT JOIN message m ON m.conversation_id = c.id ${dateParts.join(' ')}
     ${where}
     GROUP BY c.id
     ORDER BY n DESC, c.name`,
    params,
  );
  return rows.map((r) => {
    // Average over the days between the first and last message in range (same definition as the KPI).
    const days = r.first != null && r.last != null ? daysSpanned(r.first, r.last, f.timeZone) : 1;
    return {
      id: r.id,
      name: r.name,
      type: r.kind === 'group' ? 'group' : 'private',
      memberCount: r.members,
      messageCount: r.n,
      avgMessagesPerDay: r.n ? round(r.n / days, 1) : 0,
      active_at: r.last,
      firstMessage: r.first != null ? new Date(r.first).toISOString() : undefined,
      lastMessage: r.last != null ? new Date(r.last).toISOString() : undefined,
    } satisfies Conversation;
  });
}

// ---------------------------------------------------------------------------------------------
// Reactions (computed in JS so emoji variants merge, e.g. ❤ / ❤️ / skin tones)

interface ReactionRow {
  reactor: string;
  emoji: string;
  author: string;
  messageId: string;
  /** ms from the message being sent to the reaction. */
  latency: number;
}

function loadReactions(db: Database, f: Filters): ReactionRow[] {
  const s = reactionScope(f);
  return all<ReactionRow>(
    db,
    `SELECT r.reactor_id AS reactor, r.emoji, m.author_id AS author, r.message_id AS messageId, r.reacted_at - m.sent_at AS latency
     FROM reaction r JOIN message m ON m.id = r.message_id
     WHERE ${s.sql}`,
    s.params,
  );
}

const EMOTIONS = {
  laugh: ['😂', '🤣'],
  shock: ['😮', '🤯', '😱'],
  love: ['❤️', '😍', '🥰'],
  dislike: ['👎'],
  eggplant: ['🍆'],
};

/** How hard the average-based rankings handicap people below the group's average message count (0 = not at all). */
export const SMALL_SAMPLE_EXPONENT = 0.2;

function emotionRankings(reactions: ReactionRow[], messagesByAuthor: Map<string, number>, names: Record<string, string>) {
  const name = (id: string) => names[id] ?? 'Unknown';
  const keysOf = (emojis: string[]) => new Set(emojis.map(emojiKey));

  /** Reactions from other people per message sent, times log10(messages + 1) so regulars weigh a little more. */
  const received = (emojis: string[]): EmotionUserData[] => {
    const keys = keysOf(emojis);
    const counts = new Map<string, number>();
    for (const r of reactions) if (r.author !== r.reactor && keys.has(emojiKey(r.emoji))) counts.set(r.author, (counts.get(r.author) ?? 0) + 1);
    return [...counts.entries()]
      .map(([id, totalReacts]) => {
        const n = messagesByAuthor.get(id) || 1;
        const rate = totalReacts / n;
        return { name: name(id), totalReacts, rate, score: rate * Math.log10(n + 1) };
      })
      .sort((a, b) => b.score - a.score);
  };

  // The group's average messages per person who posted, for the small-sample handicap below.
  const posters = [...messagesByAuthor.values()].filter((n) => n > 0);
  const groupAverage = posters.length ? posters.reduce((a, n) => a + n, 0) / posters.length : 0;

  /**
   * The average number of these reactions on a person's messages that got at least one: how hard a joke
   * lands, not how often. rate = that average; rawRate = per message sent. score = rate × a small handicap
   * for people who posted less than the group average, (messages / average)^SMALL_SAMPLE_EXPONENT (never
   * above 1): a rare poster chiming in is more likely to get a reaction just for showing up. Ties go to the
   * bigger total.
   */
  const average = (emojis: string[]): EmotionUserData[] => {
    const keys = keysOf(emojis);
    const counts = new Map<string, { reacts: number; msgs: Set<string> }>();
    for (const r of reactions) {
      if (r.author === r.reactor || !keys.has(emojiKey(r.emoji))) continue;
      let e = counts.get(r.author);
      if (!e) counts.set(r.author, (e = { reacts: 0, msgs: new Set() }));
      e.reacts++;
      e.msgs.add(r.messageId);
    }
    return [...counts.entries()]
      .map(([id, { reacts, msgs }]) => {
        const rate = reacts / (msgs.size || 1);
        const total = messagesByAuthor.get(id) ?? 0;
        const handicap = groupAverage > 0 ? Math.min(1, total / groupAverage) ** SMALL_SAMPLE_EXPONENT : 1;
        return { name: name(id), totalReacts: reacts, rate, score: rate * handicap, rawRate: total > 0 ? reacts / total : 0 };
      })
      .sort((a, b) => b.score - a.score || b.totalReacts - a.totalReacts || a.name.localeCompare(b.name));
  };

  /** Reactions given to other people per own message sent, with the same volume weight. */
  const given = (emojis: string[]): EmotionUserData[] => {
    const keys = keysOf(emojis);
    const counts = new Map<string, number>();
    for (const r of reactions) if (r.author !== r.reactor && keys.has(emojiKey(r.emoji))) counts.set(r.reactor, (counts.get(r.reactor) ?? 0) + 1);
    return [...counts.entries()]
      .map(([id, totalReacts]) => {
        const n = messagesByAuthor.get(id) || 1;
        const rate = totalReacts / n;
        return { name: name(id), totalReacts, rate, score: rate * Math.log10(n + 1) };
      })
      .sort((a, b) => b.score - a.score);
  };

  return {
    funniestUsers: average(EMOTIONS.laugh),
    mostShockingUsers: average(EMOTIONS.shock),
    mostLovedUsers: average(EMOTIONS.love),
    mostDislikedUsers: received(EMOTIONS.dislike),
    mostRandyUsers: given(EMOTIONS.eggplant),
    mostThirstyUsers: received(EMOTIONS.eggplant),
  };
}

// ---------------------------------------------------------------------------------------------
// Awards

interface AwardDef {
  title: string;
  suffix: string;
  description: string;
}

export const AWARD_DEFS: Record<string, AwardDef> = {
  most_messages_sent: { title: 'Chatterbox', suffix: 'messages', description: 'Sent the most messages' },
  most_reactions_given: { title: 'Reaction Machine', suffix: 'reactions given', description: 'Reacted to the most messages' },
  most_reactions_received: { title: 'Crowd Pleaser', suffix: 'reactions received', description: 'Got the most reactions from others' },
  most_mentioned: { title: 'Most Wanted', suffix: 'mentions', description: 'Got @-mentioned the most' },
  most_mentions_made: { title: 'The Summoner', suffix: 'mentions made', description: '@-mentioned others the most' },
  most_quoted: { title: 'Most Replied To', suffix: 'replies', description: 'Other people quote-replied to their messages the most' },
  conversation_starter: { title: 'Icebreaker', suffix: 'conversations started', description: 'Most often sent the first message after 4+ hours of silence' },
  most_media_sent: { title: 'Paparazzi', suffix: 'messages with attachments', description: 'Sent the most photos, videos and files' },
  most_voice_notes: { title: 'Podcaster', suffix: 'minutes of voice notes', description: 'Recorded the most minutes of voice notes' },
  longest_voice_note: { title: 'Filibuster', suffix: 'seconds in one voice note', description: 'Recorded the longest single voice note' },
  pollster: { title: 'The Pollster', suffix: 'polls', description: 'Started the most polls' },
  conversation_killer: { title: 'Conversation Killer', suffix: 'conversations ended', description: 'Most often sent the last message before 6+ hours of silence' },
  speed_demon: { title: 'Speed Demon', suffix: '(median reply time)', description: 'Fastest typical reply when someone else had just written' },
  left_on_read: { title: 'Leaves You on Read', suffix: '(median reply time)', description: 'Slowest typical reply when someone else had just written' },
  double_texter: { title: 'Double Texter', suffix: 'runs of 5+ messages in a row', description: 'Most often sent 5 or more messages in a row with nobody else answering' },
  longest_monologue: { title: 'The Monologue', suffix: 'messages in a row', description: 'Longest run of messages with nobody else getting a word in' },
  comeback_kid: { title: 'Comeback Kid', suffix: 'days of chat missed, then came back', description: 'Longest disappearance (counting only days the chat was active) before returning' },
  most_consistent: { title: 'Old Reliable', suffix: 'days with at least one message', description: 'Showed up on the most different days' },
  tough_crowd: { title: 'Tough Crowd', suffix: 'reactions given per reaction received', description: 'Gets plenty of reactions, gives few back' },
  quick_draw: { title: 'Quick Draw', suffix: '(median time to react)', description: "Reacts to other people's messages the fastest" },
  one_trick_pony: { title: 'One-Trick Pony', suffix: '% of their reactions', description: 'Uses the same reaction emoji for almost everything' },
  self_reactor: { title: 'Self-Reactor', suffix: 'reactions to their own messages', description: 'Reacted to their own messages the most' },
  interrogator: { title: 'The Interrogator', suffix: 'questions asked', description: 'Sent the most messages with a question mark' },
  caps_lock: { title: 'CAPS LOCK', suffix: 'all-caps messages', description: 'SENT THE MOST MESSAGES IN ALL CAPS' },
  no_punctuation: {
    title: 'Apostrophe? Never Met Her',
    suffix: 'punctuation marks per 100 letters',
    description: 'Used the least punctuation for how much they typed',
  },
  low_talker: { title: 'Low Talker', suffix: '% of letters were capitals', description: 'Used the fewest capital letters for how much they typed' },
  laugh_track: { title: 'Laugh Track', suffix: 'laughs typed', description: 'Typed the most "haha", "lol", "lmao", 😂 and friends' },
  evidence_destroyer: { title: 'Evidence Destroyer', suffix: 'messages deleted', description: 'Deleted the most messages after sending them' },
  link_dumper: { title: 'Link Dumper', suffix: 'links shared', description: 'Shared the most links' },
  on_the_clock: { title: 'On the Clock', suffix: '% of messages during work hours', description: 'Highest share of messages sent 9 to 5 on weekdays' },
  identity_crisis: { title: 'Identity Crisis', suffix: 'profile name changes', description: 'Changed their Signal profile name the most' },
  rebrander: { title: 'The Rebrander', suffix: 'group renames', description: 'Renamed the group the most' },
  rage_quitter: { title: 'Rage Quitter', suffix: 'times left the group', description: 'Left the group the most times' },
  bouncer: { title: 'The Bouncer', suffix: 'people removed', description: 'Removed the most people from the group' },
  recruiter: { title: 'The Recruiter', suffix: 'people added', description: 'Added the most people to the group' },
  timelord: { title: 'Timelord', suffix: 'disappearing-timer changes', description: 'Changed the disappearing messages timer the most' },
  main_character: { title: 'Main Character', suffix: 'reactions on one message', description: 'Wrote the single most-reacted-to message' },
  essayist: { title: 'The Essayist', suffix: 'characters in one message', description: 'Sent the longest single message' },
  reply_guy: { title: 'Reply Guy', suffix: 'quote-replies sent', description: "Quote-replied to other people's messages the most" },
  necromancer: { title: 'Necromancer', suffix: 'replies to week-old messages', description: 'Brought old messages back from the dead with a quote-reply' },
  hieroglyphics: { title: 'Hieroglyphics', suffix: 'emojis typed', description: 'Typed the most emojis in their messages' },
  longest_laugh: { title: 'Longest Laugh', suffix: 'letters in one laugh', description: 'Typed the longest "hahahaha"' },
  typo_patrol: { title: 'Typo Patrol', suffix: '*corrections', description: 'Sent the most "*fixed" follow-ups to their own typos' },
  weekend_warrior: { title: 'Weekend Warrior', suffix: '% of messages on weekends', description: 'Highest share of messages sent on Saturdays and Sundays' },
  mutual_admiration: { title: 'Mutual Admiration Society', suffix: 'reactions to each other', description: 'The two people who react to each other the most, both ways' },
  biggest_fan: { title: 'Biggest Fan', suffix: 'reactions', description: "The most reactions from one person to another person's messages" },
  never_misses: { title: 'Never Misses', suffix: '% of their messages got a reaction', description: 'Highest share of messages that got at least one reaction from someone else' },
  most_gifs: { title: 'GIF Lord', suffix: 'GIFs', description: 'Sent the most GIFs' },
  most_stickers: { title: 'Sticker Fiend', suffix: 'stickers', description: 'Sent the most stickers' },
  most_edits: { title: 'Second Thoughts', suffix: 'edited messages', description: 'Edited the most messages after sending' },
  most_night_owl: { title: 'Night Owl', suffix: '% of messages between midnight and 5am', description: 'Highest share of messages sent between midnight and 5am' },
  most_early_bird: { title: 'Early Bird', suffix: '% of messages between 5am and 9am', description: 'Highest share of messages sent between 5am and 9am' },
  longest_avg_message: { title: 'Novelist', suffix: 'characters per message', description: 'Longest average message' },
  hottest_newbie: { title: 'Hottest Newbie', suffix: 'messages per day', description: 'Most active person whose first message came during this period' },
  lurker: { title: 'Lurker', suffix: 'reactions per message sent', description: 'Reacts a lot, says little' },
  most_unique_emojis: { title: 'Emoji Connoisseur', suffix: 'different reaction emojis', description: 'Used the widest variety of reaction emojis' },
  quiet_guy: { title: 'The Quiet One', suffix: 'messages', description: 'Sent the fewest messages (but at least one)' },
  emotion_freak: { title: 'Stone Face', suffix: 'reactions given', description: 'Gave the fewest reactions among active members' },
};

interface AuthorStats {
  id: string;
  n: number;
  withAttachments: number;
  voice: number;
  voiceSec: number;
  longestVoice: number | null;
  polls: number;
  gifs: number;
  stickers: number;
  edits: number;
  textN: number;
  avgLen: number | null;
  night: number;
  early: number;
}

function authorStats(db: Database, f: Filters): AuthorStats[] {
  const s = messageScope(f);
  return all<AuthorStats>(
    db,
    `SELECT m.author_id AS id, COUNT(*) AS n,
            SUM(m.attachment_count > 0) AS withAttachments,
            SUM(m.voice_count) AS voice,
            SUM(m.voice_seconds) AS voiceSec,
            MAX(CASE WHEN m.voice_count > 0 THEN m.voice_seconds / m.voice_count END) AS longestVoice,
            SUM(m.kind = 'poll') AS polls,
            SUM(m.gif_count) AS gifs,
            SUM(m.kind = 'sticker') AS stickers,
            SUM(m.edited) AS edits,
            SUM(m.body_length > 0) AS textN,
            AVG(CASE WHEN m.body_length > 0 THEN m.body_length END) AS avgLen,
            SUM(local_hour(m.sent_at, ?, m.author_id) < 5) AS night,
            SUM(local_hour(m.sent_at, ?, m.author_id) BETWEEN 5 AND 8) AS early
     FROM message m WHERE ${s.sql}
     GROUP BY m.author_id`,
    [zoneSpec(f), zoneSpec(f), ...s.params],
  );
}

const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

/**
 * Awards that need messages in order within each chat: who ends conversations, how fast people reply
 * (a reply = previous message by someone else, under an hour earlier), and runs of messages in a row.
 */
function conversationFlowAwards(
  db: Database,
  f: Filters,
  minMsgs: number,
  set: (key: string, entries: [string, number][], pickLowest?: boolean, def?: AwardDef) => void,
) {
  const s = messageScope(f);
  const stmt = db.prepare(
    `SELECT m.conversation_id, m.author_id, m.sent_at FROM message m WHERE ${s.sql} ORDER BY m.conversation_id, m.sent_at, m.id`,
  );
  const killers = new Map<string, number>();
  const latencies = new Map<string, number[]>();
  const runs = new Map<string, number>();
  const longest = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  let prev: { conv: string; author: string; at: number } | null = null;
  let run = 0;
  const endRun = () => {
    if (!prev) return;
    if (run >= 5) bump(runs, prev.author);
    longest.set(prev.author, Math.max(longest.get(prev.author) ?? 0, run));
  };
  try {
    stmt.bind(s.params);
    while (stmt.step()) {
      const [conv, author, at] = stmt.get() as [string, string, number];
      if (prev && prev.conv === conv) {
        const gap = at - prev.at;
        if (gap >= 6 * 3_600_000) bump(killers, prev.author);
        if (prev.author !== author) {
          if (gap <= 3_600_000) (latencies.get(author) ?? latencies.set(author, []).get(author)!).push(gap / 1000);
          endRun();
          run = 1;
        } else run++;
      } else {
        endRun();
        run = 1;
      }
      prev = { conv, author, at };
    }
    endRun();
  } finally {
    stmt.free();
  }
  set('conversation_killer', [...killers.entries()]);
  const minReplies = Math.max(5, Math.floor(minMsgs / 2));
  const medians = [...latencies.entries()].filter(([, l]) => l.length >= minReplies).map(([id, l]) => [id, median(l)] as [string, number]);
  // Reply times: shown in whichever unit suits the winner (seconds, minutes or hours).
  timedAward('speed_demon', medians, true, '(median reply time)', set);
  if (medians.length >= 3) timedAward('left_on_read', medians, false, '(median reply time)', set);
  set('double_texter', [...runs.entries()]);
  set('longest_monologue', [...longest.entries()].filter(([, n]) => n >= 5));
}

/** Duration in whichever unit suits the winner. */
function timedAward(
  key: string,
  entries: [string, number][],
  pickLowest: boolean,
  suffix: string,
  set: (key: string, entries: [string, number][], pickLowest?: boolean, def?: AwardDef) => void,
) {
  if (!entries.length) return;
  const winner = entries.reduce((best, m) => ((pickLowest ? m[1] < best[1] : m[1] > best[1]) ? m : best))[1];
  const [div, unit] = winner < 120 ? [1, 'seconds'] : winner < 7200 ? [60, 'minutes'] : [3600, 'hours'];
  set(
    key,
    entries.map(([id, v]) => [id, div === 1 ? Math.max(1, Math.round(v)) : round(v / div, 1)] as [string, number]),
    pickLowest,
    { ...AWARD_DEFS[key], suffix: `${unit} ${suffix}` },
  );
}

const LAUGH_RE = /\b(?:a?(?:ha){2,}h?|(?:he){2,}|lo+l+|lmf?a+o+|rofl)\b|😂|🤣|💀/giu;
const LINK_RE = /https?:\/\/|\bwww\./i;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const LONG_LAUGH_RE = /\b[ah]*(?:ha){3,}[ah]*\b/gi;
/** "*their" or "their*": a follow-up fixing a typo. */
const TYPO_RE = /^\*[^\s*]{2,30}$|^[^\s*]{2,30}\*$/u;
/** Links are all punctuation; they'd skew the punctuation and capitals counts. */
const URL_RE = /https?:\/\/\S+|\bwww\.\S+/giu;
/** Enough typing to judge someone's punctuation and capitals: about 40 short messages' worth. */
const MIN_STYLE_LETTERS = 200;

/** Who/when events from the JSON export, scoped like messages (by conversation and time). */
function eventAwards(db: Database, f: Filters, set: (key: string, entries: [string, number][]) => void) {
  const parts = ['1=1'];
  const params: SqlValue[] = [];
  if (f.conversationIds?.length) {
    parts.push(`e.conversation_id IN ${placeholders(f.conversationIds.length)}`);
    params.push(...f.conversationIds);
  }
  if (f.startMs != null) {
    parts.push('e.at >= ?');
    params.push(f.startMs);
  }
  if (f.endMs != null) {
    parts.push('e.at <= ?');
    params.push(f.endMs);
  }
  const rows = all<{ kind: string; id: string; n: number }>(
    db,
    `SELECT e.kind, e.person_id AS id, COUNT(*) AS n FROM event e WHERE ${parts.join(' AND ')} GROUP BY e.kind, e.person_id`,
    params,
  );
  const byKind = (kind: string) => rows.filter((r) => r.kind === kind).map((r) => [r.id, r.n] as [string, number]);
  set('identity_crisis', byKind('profile_change'));
  set('rebrander', byKind('group_rename'));
  set('rage_quitter', byKind('member_left'));
  set('bouncer', byKind('member_removed'));
  set('recruiter', byKind('member_added'));
  set('timelord', byKind('timer_change'));
}

/** Pair awards from reactions to other people's messages. */
function pairAwards(reactions: ReactionRow[], names: Record<string, string>, awards: Record<string, Award>) {
  const fromTo = new Map<string, number>();
  for (const r of reactions) {
    if (r.reactor === r.author) continue;
    const k = `${r.reactor}\u0000${r.author}`;
    fromTo.set(k, (fromTo.get(k) ?? 0) + 1);
  }
  const name = (id: string) => names[id] ?? 'Unknown';
  const fans = [...fromTo.entries()]
    .map(([k, n]) => [...k.split('\u0000'), n] as [string, string, number])
    .sort((a, b) => b[2] - a[2] || name(a[0]).localeCompare(name(b[0])));
  if (fans.length) {
    const [fan, idol, n] = fans[0];
    const d = AWARD_DEFS.biggest_fan;
    awards.biggest_fan = { winner: name(fan), winnerId: fan, coWinnerId: idol, count: n, title: d.title, suffix: `reactions to ${name(idol)}'s messages`, description: d.description };
  }
  // Mutual: ranked by the smaller direction, so it takes two to win.
  let best: { a: string; b: string; min: number; total: number } | null = null;
  for (const [k, ab] of fromTo) {
    const [a, b] = k.split('\u0000');
    if (a > b) continue;
    const ba = fromTo.get(`${b}\u0000${a}`) ?? 0;
    const min = Math.min(ab, ba);
    if (min > 0 && (!best || min > best.min || (min === best.min && ab + ba > best.total))) best = { a, b, min, total: ab + ba };
  }
  if (best) {
    const d = AWARD_DEFS.mutual_admiration;
    const [a, b] = [best.a, best.b].sort((x, y) => name(x).localeCompare(name(y)));
    awards.mutual_admiration = { winner: `${name(a)} & ${name(b)}`, winnerId: a, coWinnerId: b, count: best.total, title: d.title, suffix: d.suffix, description: d.description };
  }
}

/** Single-message records and quote-reply habits. */
function messageRecordAwards(db: Database, f: Filters, minMsgs: number, set: (key: string, entries: [string, number][]) => void) {
  const s = messageScope(f);
  const pairs = (sql: string, params: SqlValue[]) => all<{ id: string; n: number }>(db, sql, params).map((r) => [r.id, r.n] as [string, number]);
  set(
    'main_character',
    pairs(
      `SELECT id, MAX(n) AS n FROM (
         SELECT m.author_id AS id, COUNT(*) AS n FROM reaction r JOIN message m ON m.id = r.message_id
         WHERE ${s.sql} AND r.reactor_id != m.author_id GROUP BY m.id
       ) GROUP BY id`,
      s.params,
    ),
  );
  set('essayist', pairs(`SELECT m.author_id AS id, MAX(m.body_length) AS n FROM message m WHERE ${s.sql} AND m.kind != 'deleted' GROUP BY m.author_id`, s.params));
  set(
    'reply_guy',
    pairs(
      `SELECT m.author_id AS id, COUNT(*) AS n FROM message m
       WHERE ${s.sql} AND m.quote_author_id IS NOT NULL AND m.quote_author_id != m.author_id GROUP BY m.author_id`,
      s.params,
    ),
  );
  set(
    'necromancer',
    pairs(
      `SELECT m.author_id AS id, COUNT(*) AS n FROM message m
       WHERE ${s.sql} AND m.quote_sent_at IS NOT NULL AND m.sent_at - m.quote_sent_at > 7 * 86400000 GROUP BY m.author_id`,
      s.params,
    ),
  );
  set(
    'weekend_warrior',
    all<{ id: string; n: number; wk: number }>(
      db,
      `SELECT m.author_id AS id, COUNT(*) AS n, SUM(local_dow(m.sent_at, ?, m.author_id) IN (0, 6)) AS wk FROM message m WHERE ${s.sql} GROUP BY m.author_id`,
      [zoneSpec(f), ...s.params],
    )
      .filter((r) => r.n >= minMsgs)
      .map((r) => [r.id, round((r.wk * 100) / r.n, 1)] as [string, number]),
  );
}

/** Habits: presence, reaction style, and how people write. Text is scanned here; only counts leave. */
function habitAwards(
  db: Database,
  f: Filters,
  stats: AuthorStats[],
  reactions: ReactionRow[],
  minMsgs: number,
  names: Record<string, string>,
  set: (key: string, entries: [string, number][], pickLowest?: boolean, def?: AwardDef) => void,
) {
  const s = messageScope(f);
  const active = new Set(stats.filter((x) => x.n >= minMsgs).map((x) => x.id));

  // Presence: days with a message, and the longest run of active chat days someone sat out.
  const dayRows = all<{ id: string; d: string }>(
    db,
    `SELECT DISTINCT m.author_id AS id, local_day(m.sent_at, ?, m.author_id) AS d FROM message m WHERE ${s.sql} ORDER BY d`,
    [zoneSpec(f), ...s.params],
  );
  const chatDays = [...new Set(dayRows.map((r) => r.d))].sort();
  const dayIdx = new Map(chatDays.map((d, i) => [d, i]));
  const daysBy = new Map<string, number[]>();
  for (const r of dayRows) (daysBy.get(r.id) ?? daysBy.set(r.id, []).get(r.id)!).push(dayIdx.get(r.d)!);
  set('most_consistent', [...daysBy.entries()].map(([id, d]) => [id, d.length] as [string, number]));
  set(
    'comeback_kid',
    [...daysBy.entries()]
      .map(([id, d]) => {
        let missed = 0;
        for (let i = 1; i < d.length; i++) missed = Math.max(missed, d[i] - d[i - 1] - 1);
        return [id, missed] as [string, number];
      })
      .filter(([, missed]) => missed >= 7),
  );

  // Reaction style.
  const given = new Map<string, number>();
  const received = new Map<string, number>();
  const self = new Map<string, number>();
  const emojiBy = new Map<string, Map<string, number>>();
  const speed = new Map<string, number[]>();
  for (const r of reactions) {
    given.set(r.reactor, (given.get(r.reactor) ?? 0) + 1);
    const e = emojiBy.get(r.reactor) ?? emojiBy.set(r.reactor, new Map()).get(r.reactor)!;
    const k = emojiKey(r.emoji);
    e.set(k, (e.get(k) ?? 0) + 1);
    if (r.author === r.reactor) self.set(r.reactor, (self.get(r.reactor) ?? 0) + 1);
    else {
      received.set(r.author, (received.get(r.author) ?? 0) + 1);
      (speed.get(r.reactor) ?? speed.set(r.reactor, []).get(r.reactor)!).push(Math.max(0, r.latency) / 1000);
    }
  }
  const minReacts = Math.max(5, Math.floor(minMsgs / 2));
  set(
    'tough_crowd',
    [...received.entries()].filter(([id, n]) => n >= minReacts * 2 && active.has(id)).map(([id, n]) => [id, round((given.get(id) ?? 0) / n, 2)] as [string, number]),
    true,
  );
  timedAward(
    'quick_draw',
    [...speed.entries()].filter(([, l]) => l.length >= minReacts).map(([id, l]) => [id, median(l)] as [string, number]),
    true,
    '(median time to react)',
    set,
  );
  const tricks = [...emojiBy.entries()]
    .filter(([id]) => (given.get(id) ?? 0) >= minReacts * 2)
    .map(([id, e]) => {
      const [emoji, n] = [...e.entries()].sort((a, b) => b[1] - a[1])[0];
      return { id, emoji, share: round((n * 100) / given.get(id)!, 1) };
    })
    .sort((a, b) => b.share - a.share || (names[a.id] ?? '').localeCompare(names[b.id] ?? ''));
  if (tricks.length >= 2 && tricks[0].share >= 50) {
    set(
      'one_trick_pony',
      tricks.map((t) => [t.id, t.share] as [string, number]),
      false,
      { ...AWARD_DEFS.one_trick_pony, suffix: `% of their reactions were ${tricks[0].emoji}` },
    );
  }
  set('self_reactor', [...self.entries()]);

  // Writing style: one pass over message text.
  const questions = new Map<string, number>();
  const caps = new Map<string, number>();
  const laughs = new Map<string, number>();
  const links = new Map<string, number>();
  const emojis = new Map<string, number>();
  const longestLaugh = new Map<string, number>();
  const typos = new Map<string, number>();
  // Per person: letters typed, punctuation marks, and capitals among letters that have a case.
  const style = new Map<string, { letters: number; punct: number; cased: number; upper: number }>();
  const bump = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
  const stmt = db.prepare(`SELECT m.author_id, m.body FROM message m WHERE ${s.sql} AND m.kind != 'deleted' AND m.body IS NOT NULL AND m.body != ''`);
  try {
    stmt.bind(s.params);
    while (stmt.step()) {
      const [id, body] = stmt.get() as [string, string];
      if (body.includes('?')) bump(questions, id);
      const letters = body.replace(/[^\p{L}]/gu, '');
      if (letters.length >= 5 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) bump(caps, id);
      const l = body.match(LAUGH_RE)?.length ?? 0;
      if (l) bump(laughs, id, l);
      if (LINK_RE.test(body)) bump(links, id);
      const e = body.match(EMOJI_RE)?.length ?? 0;
      if (e) bump(emojis, id, e);
      for (const m of body.match(LONG_LAUGH_RE) ?? []) longestLaugh.set(id, Math.max(longestLaugh.get(id) ?? 0, m.length));
      if (TYPO_RE.test(body.trim())) bump(typos, id);
      const text = body.replace(URL_RE, ' ');
      let st = style.get(id);
      if (!st) style.set(id, (st = { letters: 0, punct: 0, cased: 0, upper: 0 }));
      st.letters += text.match(/\p{L}/gu)?.length ?? 0;
      st.punct += text.match(/\p{P}/gu)?.length ?? 0;
      const upper = text.match(/\p{Lu}/gu)?.length ?? 0;
      st.upper += upper;
      st.cased += upper + (text.match(/\p{Ll}/gu)?.length ?? 0);
    }
  } finally {
    stmt.free();
  }
  set('interrogator', [...questions.entries()]);
  set('caps_lock', [...caps.entries()]);
  set('laugh_track', [...laughs.entries()]);
  set('link_dumper', [...links.entries()]);
  set('hieroglyphics', [...emojis.entries()]);
  set('longest_laugh', [...longestLaugh.entries()].filter(([, n]) => n >= 8));
  set('typo_patrol', [...typos.entries()]);
  const styled = [...style.entries()].filter(([id]) => active.has(id));
  set(
    'no_punctuation',
    styled.filter(([, x]) => x.letters >= MIN_STYLE_LETTERS).map(([id, x]) => [id, round((x.punct * 100) / x.letters, 1)] as [string, number]),
    true,
  );
  set(
    'low_talker',
    styled.filter(([, x]) => x.cased >= MIN_STYLE_LETTERS).map(([id, x]) => [id, round((x.upper * 100) / x.cased, 1)] as [string, number]),
    true,
  );
  set(
    'evidence_destroyer',
    all<{ id: string; n: number }>(db, `SELECT m.author_id AS id, COUNT(*) AS n FROM message m WHERE ${s.sql} AND m.kind = 'deleted' GROUP BY m.author_id`, s.params).map(
      (r) => [r.id, r.n] as [string, number],
    ),
  );
  set(
    'on_the_clock',
    all<{ id: string; n: number; work: number }>(
      db,
      `SELECT m.author_id AS id, COUNT(*) AS n,
              SUM(local_dow(m.sent_at, ?, m.author_id) BETWEEN 1 AND 5 AND local_hour(m.sent_at, ?, m.author_id) BETWEEN 9 AND 16) AS work
       FROM message m WHERE ${s.sql} GROUP BY m.author_id`,
      [zoneSpec(f), zoneSpec(f), ...s.params],
    )
      .filter((r) => r.n >= minMsgs)
      .map((r) => [r.id, round((r.work * 100) / r.n, 1)] as [string, number]),
  );
}

/**
 * Every whole-word use of any of `words` ("mate" but not "mates"), in any letter case. Overlapping entries
 * count once, as the longest: "Bernie Sanders" is one use, not one of it plus one of "Bernie".
 */
const wordsRegex = (words: string[]) => {
  const alts = [...new Set(words.map((w) => w.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return alts.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alts.join('|')})(?![\\p{L}\\p{N}_])`, 'giu') : null;
};

/**
 * A 'points' custom award: each rule adds `points` per match, and people are ranked by points per 100
 * messages they sent. Only people with at least `minMsgs` messages are ranked. Links are ignored.
 */
function pointsAward(
  db: Database,
  f: Filters,
  rawRules: PointRule[],
  reactions: ReactionRow[],
  msgsBy: Map<string, number>,
  minMsgs: number,
): [string, number][] {
  const rules = rawRules.filter((r) => Number.isFinite(r.points) && r.points !== 0);
  const score = new Map<string, number>();
  const add = (id: string, n: number) => {
    if (n) score.set(id, (score.get(id) ?? 0) + n);
  };
  const words = rules.map((r) => wordsRegex(r.words ?? []));
  const marks = rules.map((r) => (r.marks ?? []).filter(Boolean));
  const perMessage = rules.some(
    (r, i) => words[i] || marks[i].length || r.hours || r.weekend || r.maxWords != null || r.minWords != null || r.emoji,
  );
  if (perMessage) {
    const s = messageScope(f);
    const stmt = db.prepare(
      `SELECT m.author_id, m.body, local_hour(m.sent_at, ?, m.author_id), local_dow(m.sent_at, ?, m.author_id) FROM message m
       WHERE ${s.sql} AND m.author_id IS NOT NULL AND m.kind != 'deleted'`,
    );
    try {
      stmt.bind([zoneSpec(f), zoneSpec(f), ...s.params]);
      while (stmt.step()) {
        const [id, body, hour, dow] = stmt.get() as [string, string | null, number, number];
        const text = (body ?? '').replace(URL_RE, ' ');
        const wordCount = text.match(/[\p{L}\p{N}']+/gu)?.length ?? 0;
        rules.forEach((r, i) => {
          let n = 0;
          const re = words[i];
          if (re) n = text.match(re)?.length ?? 0;
          else if (marks[i].length) n = marks[i].reduce((sum, mk) => sum + text.split(mk).length - 1, 0);
          else if (r.hours) {
            const [from, to] = r.hours;
            n = (from <= to ? hour >= from && hour < to : hour >= from || hour < to) ? 1 : 0;
          } else if (r.weekend) n = dow === 0 || dow === 6 ? 1 : 0;
          else if (r.maxWords != null) n = wordCount > 0 && wordCount <= r.maxWords ? 1 : 0;
          else if (r.minWords != null) n = wordCount >= r.minWords ? 1 : 0;
          else if (r.emoji) n = text.match(EMOJI_RE)?.length ?? 0;
          add(id, n * r.points);
        });
      }
    } finally {
      stmt.free();
    }
  }
  const given = rules.map((r) => new Set((r.reactionsGiven ?? []).map(emojiKey)));
  const received = rules.map((r) => new Set((r.reactionsReceived ?? []).map(emojiKey)));
  if (given.some((g) => g.size) || received.some((g) => g.size)) {
    for (const r of reactions) {
      if (r.author === r.reactor) continue;
      const k = emojiKey(r.emoji);
      rules.forEach((rule, i) => {
        if (given[i].has(k)) add(r.reactor, rule.points);
        if (received[i].has(k)) add(r.author, rule.points);
      });
    }
  }
  return [...score.entries()]
    .filter(([id]) => (msgsBy.get(id) ?? 0) >= minMsgs)
    .map(([id, p]) => [id, round((p * 100) / msgsBy.get(id)!, 1)] as [string, number]);
}

function computeAwards(
  db: Database,
  f: Filters,
  stats: AuthorStats[],
  reactions: ReactionRow[],
  names: Record<string, string>,
  customAwards: CustomAwardDef[],
): Record<string, Award> {
  const awards: Record<string, Award> = {};
  const totalMessages = stats.reduce((a, s) => a + s.n, 0);
  // Ratio awards need enough messages to be meaningful; scale the bar down for small datasets.
  const minMsgs = Math.min(50, Math.max(5, Math.floor(totalMessages * 0.01)));
  const msgsBy = new Map(stats.map((s) => [s.id, s.n]));

  const set = (key: string, entries: [string, number][], pickLowest = false, def?: AwardDef) => {
    const ranked = entries
      .filter(([, v]) => Number.isFinite(v) && (pickLowest || v > 0))
      .sort((a, b) => (pickLowest ? a[1] - b[1] : b[1] - a[1]) || (names[a[0]] ?? '').localeCompare(names[b[0]] ?? ''));
    if (!ranked.length) return;
    const [winnerId, count] = ranked[0];
    const d = def ?? AWARD_DEFS[key];
    awards[key] = { winner: names[winnerId] ?? 'Unknown', winnerId, count, title: d.title, suffix: d.suffix, description: d.description };
  };
  const from = (pick: (s: AuthorStats) => number, eligible: (s: AuthorStats) => boolean = () => true) =>
    stats.filter(eligible).map((s) => [s.id, pick(s)] as [string, number]);

  const given = new Map<string, number>();
  const receivedBy = new Map<string, number>();
  const uniqueEmoji = new Map<string, Set<string>>();
  for (const r of reactions) {
    given.set(r.reactor, (given.get(r.reactor) ?? 0) + 1);
    if (r.author !== r.reactor) receivedBy.set(r.author, (receivedBy.get(r.author) ?? 0) + 1);
    let u = uniqueEmoji.get(r.reactor);
    if (!u) uniqueEmoji.set(r.reactor, (u = new Set()));
    u.add(emojiKey(r.emoji));
  }

  set('most_messages_sent', from((s) => s.n));
  set('most_reactions_given', [...given.entries()]);
  set('most_reactions_received', [...receivedBy.entries()]);

  const s = messageScope(f);
  const counts = (sql: string, params: SqlValue[]) =>
    all<{ id: string; n: number }>(db, sql, params).map((r) => [r.id, r.n] as [string, number]);
  set(
    'most_mentioned',
    counts(`SELECT mn.person_id AS id, COUNT(*) AS n FROM mention mn JOIN message m ON m.id = mn.message_id WHERE ${s.sql} GROUP BY mn.person_id`, s.params),
  );
  set(
    'most_mentions_made',
    counts(`SELECT m.author_id AS id, COUNT(*) AS n FROM mention mn JOIN message m ON m.id = mn.message_id WHERE ${s.sql} GROUP BY m.author_id`, s.params),
  );
  set(
    'most_quoted',
    counts(
      `SELECT m.quote_author_id AS id, COUNT(*) AS n FROM message m
       WHERE ${s.sql} AND m.quote_author_id IS NOT NULL AND m.quote_author_id != m.author_id GROUP BY m.quote_author_id`,
      s.params,
    ),
  );
  set(
    'conversation_starter',
    counts(
      `SELECT id, COUNT(*) AS n FROM (
         SELECT m.author_id AS id, m.sent_at - LAG(m.sent_at) OVER (PARTITION BY m.conversation_id ORDER BY m.sent_at) AS gap
         FROM message m WHERE ${s.sql}
       ) WHERE gap >= 4 * 3600 * 1000 GROUP BY id`,
      s.params,
    ),
  );
  set('most_media_sent', from((x) => x.withAttachments));
  // Podcaster by minutes when the source recorded durations, otherwise by count.
  if (stats.some((x) => x.voiceSec > 0)) {
    set('most_voice_notes', from((x) => round(x.voiceSec / 60, 1)));
    set('longest_voice_note', from((x) => Math.round(x.longestVoice ?? 0)));
  } else {
    set('most_voice_notes', from((x) => x.voice), false, { title: 'Podcaster', suffix: 'voice notes', description: 'Sent the most voice notes' });
  }
  set('pollster', from((x) => x.polls));
  conversationFlowAwards(db, f, minMsgs, set);
  habitAwards(db, f, stats, reactions, minMsgs, names, set);
  eventAwards(db, f, set);
  pairAwards(reactions, names, awards);
  messageRecordAwards(db, f, minMsgs, set);
  set(
    'never_misses',
    all<{ id: string; n: number; hit: number }>(
      db,
      `SELECT m.author_id AS id, COUNT(*) AS n,
              SUM(EXISTS (SELECT 1 FROM reaction r WHERE r.message_id = m.id AND r.reactor_id != m.author_id)) AS hit
       FROM message m WHERE ${s.sql} GROUP BY m.author_id`,
      s.params,
    )
      .filter((r) => r.n >= minMsgs)
      .map((r) => [r.id, round((r.hit * 100) / r.n, 1)] as [string, number]),
  );
  set('most_gifs', from((x) => x.gifs));
  set('most_stickers', from((x) => x.stickers));
  set('most_edits', from((x) => x.edits));
  set('most_night_owl', from((x) => round((x.night * 100) / x.n, 1), (x) => x.n >= minMsgs));
  set('most_early_bird', from((x) => round((x.early * 100) / x.n, 1), (x) => x.n >= minMsgs));
  set('longest_avg_message', from((x) => Math.round(x.avgLen ?? 0), (x) => x.textN >= Math.min(10, minMsgs)));

  // Hottest newbie: first-ever message in these conversations falls inside the range, and comes well
  // after the start of the available history (otherwise everyone looks "new" in a partial export).
  if (f.startMs != null) {
    const scopeAll = messageScope(f, 'm', { ignoreDates: true });
    const firsts = all<{ id: string; first: number }>(
      db,
      `SELECT m.author_id AS id, MIN(m.sent_at) AS first FROM message m WHERE ${scopeAll.sql} GROUP BY m.author_id`,
      scopeAll.params,
    );
    const historyStart = Math.min(...firsts.map((r) => r.first));
    const graceMs = 30 * 86_400_000;
    const lastInRange = all<{ id: string; last: number }>(
      db,
      `SELECT m.author_id AS id, MAX(m.sent_at) AS last FROM message m WHERE ${s.sql} GROUP BY m.author_id`,
      s.params,
    );
    const lastBy = new Map(lastInRange.map((r) => [r.id, r.last]));
    const newbies = firsts
      .filter((r) => r.first >= f.startMs! && r.first >= historyStart + graceMs && msgsBy.has(r.id))
      .map((r) => {
        const days = Math.max(1, ((lastBy.get(r.id) ?? r.first) - r.first) / 86_400_000);
        return [r.id, round((msgsBy.get(r.id) ?? 0) / days)] as [string, number];
      });
    set('hottest_newbie', newbies);
  }

  set(
    'lurker',
    [...given.entries()].filter(([, g]) => g >= 5).map(([id, g]) => [id, round(g / ((msgsBy.get(id) ?? 0) + 1))] as [string, number]),
  );
  set('most_unique_emojis', [...uniqueEmoji.entries()].map(([id, u]) => [id, u.size] as [string, number]));
  set('quiet_guy', from((x) => x.n), true);
  set(
    'emotion_freak',
    stats.filter((x) => x.n >= minMsgs).map((x) => [x.id, given.get(x.id) ?? 0] as [string, number]),
    true,
  );

  // Custom awards (configurable in-jokes; nothing group-specific is hardcoded in the engine).
  for (const def of customAwards) {
    if (def.type === 'keyword') {
      const kws = def.keywords.map((k) => k.trim()).filter(Boolean);
      if (!kws.length) continue;
      const d: AwardDef = {
        title: def.title,
        suffix: def.suffix ?? 'times',
        description: def.description ?? `Said ${kws.map((k) => `"${k}"`).join(' or ')} the most`,
      };
      // Every use counts, as a whole word ("mate" but not "mates"), in any letter case.
      const likes = kws.map(() => `m.body LIKE ? ESCAPE '\\'`).join(' OR ');
      const kwParams = kws.map((k) => `%${k.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
      const re = wordsRegex(kws)!;
      const uses = new Map<string, number>();
      for (const row of all<{ id: string; body: string }>(
        db,
        `SELECT m.author_id AS id, m.body AS body FROM message m WHERE ${s.sql} AND m.author_id IS NOT NULL AND (${likes})`,
        [...s.params, ...kwParams],
      )) {
        const n = row.body.match(re)?.length ?? 0;
        if (n) uses.set(row.id, (uses.get(row.id) ?? 0) + n);
      }
      set(`custom:${def.id}`, [...uses.entries()], false, d);
    } else if (def.type === 'points') {
      set(`custom:${def.id}`, pointsAward(db, f, def.rules, reactions, msgsBy, minMsgs), false, {
        title: def.title,
        suffix: def.suffix ?? 'points per 100 messages',
        description: def.description ?? 'Scored highest on a very scientific formula',
      });
    } else {
      const d: AwardDef = { title: def.title, suffix: def.suffix ?? '', description: def.description ?? '' };
      const keys = new Set(def.emojis.map(emojiKey));
      const c = new Map<string, number>();
      for (const r of reactions) {
        if (!keys.has(emojiKey(r.emoji))) continue;
        const who = def.type === 'reaction_given' ? r.reactor : r.author;
        if (def.type === 'reaction_received' && r.author === r.reactor) continue;
        c.set(who, (c.get(who) ?? 0) + 1);
      }
      set(`custom:${def.id}`, [...c.entries()], false, d);
    }
  }
  return awards;
}

// ---------------------------------------------------------------------------------------------
// Main analytics

export function computeAnalytics(db: Database, f: Filters, opts: { customAwards?: CustomAwardDef[] } = {}): AnalyticsData {
  const names = personNames(db);
  const s = messageScope(f);

  const conversations = listConversations(db, f);
  const active = conversations.filter((c) => (c.messageCount ?? 0) > 0);

  const span = one<{ n: number; first: number | null; last: number | null }>(
    db,
    `SELECT COUNT(*) AS n, MIN(m.sent_at) AS first, MAX(m.sent_at) AS last FROM message m WHERE ${s.sql}`,
    s.params,
  )!;

  const byDay: Record<string, number> = {};
  for (const r of all<{ d: string; n: number }>(
    db,
    `SELECT local_day(m.sent_at, ?, m.author_id) AS d, COUNT(*) AS n FROM message m WHERE ${s.sql} GROUP BY d ORDER BY d`,
    [zoneSpec(f), ...s.params],
  )) {
    byDay[r.d] = r.n;
  }
  const byHour: Record<string, number> = {};
  for (const r of all<{ h: number; n: number }>(
    db,
    `SELECT local_hour(m.sent_at, ?, m.author_id) AS h, COUNT(*) AS n FROM message m WHERE ${s.sql} GROUP BY h ORDER BY h`,
    [zoneSpec(f), ...s.params],
  )) {
    byHour[String(r.h).padStart(2, '0')] = r.n;
  }

  const memberIds = active.map((c) => c.id);
  const totalMembers = memberIds.length
    ? Number(
        one<{ n: number }>(
          db,
          `SELECT COUNT(DISTINCT person_id) AS n FROM conversation_member WHERE conversation_id IN ${placeholders(memberIds.length)}`,
          memberIds,
        )?.n ?? 0,
      )
    : 0;

  const stats = authorStats(db, f);
  const msgsBy = new Map(stats.map((x) => [x.id, x.n]));
  const reactions = loadReactions(db, f);

  const emojiCounts = new Map<string, number>();
  const byAuthor = new Map<string, Map<string, number>>();
  const givenBy = new Map<string, number>();
  for (const r of reactions) {
    emojiCounts.set(r.emoji, (emojiCounts.get(r.emoji) ?? 0) + 1);
    let m = byAuthor.get(r.reactor);
    if (!m) byAuthor.set(r.reactor, (m = new Map()));
    m.set(r.emoji, (m.get(r.emoji) ?? 0) + 1);
    givenBy.set(r.reactor, (givenBy.get(r.reactor) ?? 0) + 1);
  }
  const toList = (m: Map<string, number>) => [...m.entries()].map(([emoji, count]) => ({ emoji, count }));
  const topEmojisByAuthor: Record<string, { emoji: string; count: number }[]> = {};
  for (const [id, m] of byAuthor) topEmojisByAuthor[names[id] ?? 'Unknown'] = mergeEmojiCounts(toList(m)).slice(0, 3);

  const userNamesById: Record<string, string> = {};
  for (const id of new Set([...msgsBy.keys(), ...givenBy.keys()])) userNamesById[id] = names[id] ?? 'Unknown';

  const top = (m: Map<string, number>) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id, count]) => ({ name: names[id] ?? 'Unknown', count }));

  return {
    meta: { timeZone: f.timeZone, startMs: f.startMs, endMs: f.endMs, hourBuckets: 'local', generatedAt: Date.now() },
    all_conversations: conversations,
    message_counts: { by_day: byDay, by_hour: byHour },
    top_conversations: active.slice(0, 5).map((c) => ({ name: c.name, count: c.messageCount ?? 0 })),
    kpis: {
      total_messages: span.n,
      total_conversations: active.length,
      avg_messages_per_day: span.n && span.first != null && span.last != null ? round(span.n / daysSpanned(span.first, span.last, f.timeZone), 1) : 0,
      total_members: totalMembers,
    },
    reactions: {
      total_reactions: reactions.length,
      top_emojis: mergeEmojiCounts(toList(emojiCounts)).slice(0, 10),
      top_emojis_by_author: topEmojisByAuthor,
    },
    awards: computeAwards(db, f, stats, reactions, names, opts.customAwards ?? []),
    ...emotionRankings(reactions, msgsBy, names),
    topUsersByMessageCount: top(msgsBy),
    topUsersByReactionCount: top(givenBy),
    userNamesById,
  };
}

// ---------------------------------------------------------------------------------------------
// People

export function listUsers(db: Database, f: Filters): User[] {
  const s = messageScope(f);
  const r = reactionScope(f);
  return all<{ id: string; name: string; isSelf: number }>(
    db,
    `SELECT p.id, p.display_name AS name, p.is_self AS isSelf FROM person p
     WHERE p.id IN (SELECT m.author_id FROM message m WHERE ${s.sql})
        OR p.id IN (SELECT r.reactor_id FROM reaction r JOIN message m ON m.id = r.message_id WHERE ${r.sql})
     ORDER BY p.display_name COLLATE NOCASE`,
    [...s.params, ...r.params],
  ).map((u) => ({ id: u.id, name: u.name, isSelf: !!u.isSelf }));
}

export function computeIndividualStats(db: Database, userId: string, f: Filters): IndividualStatsData {
  const names = personNames(db);
  const name = (id: string) => names[id] ?? 'Unknown';
  const s = messageScope(f);
  const r = reactionScope(f);

  const totalMessagesSent = Number(
    one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM message m WHERE ${s.sql} AND m.author_id = ?`, [...s.params, userId])?.n ?? 0,
  );
  const dow = all<{ d: number; n: number }>(
    db,
    `SELECT local_dow(m.sent_at, ?, m.author_id) AS d, COUNT(*) AS n FROM message m WHERE ${s.sql} AND m.author_id = ? GROUP BY d ORDER BY n DESC, d LIMIT 1`,
    [zoneSpec(f), ...s.params, userId],
  )[0];

  const given = all<{ target: string; emoji: string }>(
    db,
    `SELECT m.author_id AS target, r.emoji FROM reaction r JOIN message m ON m.id = r.message_id
     WHERE ${r.sql} AND r.reactor_id = ?`,
    [...r.params, userId],
  );
  const received = all<{ reactor: string; emoji: string }>(
    db,
    `SELECT r.reactor_id AS reactor, r.emoji FROM reaction r JOIN message m ON m.id = r.message_id
     WHERE ${r.sql} AND m.author_id = ? AND r.reactor_id != ?`,
    [...r.params, userId, userId],
  );

  const topPartner = (rows: { who: string; emoji: string }[]) => {
    const by = new Map<string, Map<string, number>>();
    for (const x of rows) {
      let m = by.get(x.who);
      if (!m) by.set(x.who, (m = new Map()));
      m.set(x.emoji, (m.get(x.emoji) ?? 0) + 1);
    }
    let best: { name: string; count: number; emoji: string } | null = null;
    for (const [who, m] of by) {
      const count = [...m.values()].reduce((a, b) => a + b, 0);
      if (!best || count > best.count) {
        best = { name: name(who), count, emoji: mergeEmojiCounts([...m.entries()].map(([emoji, c]) => ({ emoji, count: c })))[0].emoji };
      }
    }
    return best;
  };

  const popular = one<{ id: string; body: string | null; n: number }>(
    db,
    `SELECT m.id, m.body, COUNT(r.reactor_id) AS n FROM message m JOIN reaction r ON r.message_id = m.id
     WHERE ${s.sql} AND m.author_id = ? AND m.body IS NOT NULL AND r.reactor_id != m.author_id
     GROUP BY m.id ORDER BY n DESC, m.sent_at LIMIT 1`,
    [...s.params, userId],
  );
  let mostPopularMessage: IndividualStatsData['mostPopularMessage'] = null;
  if (popular) {
    const rs = all<{ emoji: string; reactor: string }>(
      db,
      `SELECT emoji, reactor_id AS reactor FROM reaction WHERE message_id = ? ORDER BY reacted_at`,
      [popular.id],
    );
    mostPopularMessage = {
      text: popular.body,
      reactionCount: popular.n,
      reactions: rs.map((x) => ({ emoji: x.emoji, sender: name(x.reactor) })),
    };
  }

  return {
    totalMessagesSent,
    mostPopularDay: dow ? DAY_NAMES[dow.d] : 'N/A',
    totalReactionsSent: given.length,
    reactedToMost: topPartner(given.map((g) => ({ who: g.target, emoji: g.emoji }))),
    receivedMostReactionsFrom: topPartner(received.map((g) => ({ who: g.reactor, emoji: g.emoji }))),
    mostPopularMessage,
    uniqueReactions: mergeEmojiCounts(given.map((g) => ({ emoji: g.emoji, count: 1 }))).map((e) => e.emoji),
  };
}

export function computeDirectChatStats(db: Database, conversationId: string, f: Filters): DirectChatStats {
  const scoped: Filters = { ...f, conversationIds: [conversationId] };
  const names = personNames(db);
  const s = messageScope(scoped);
  const span = one<{ n: number; first: number | null; last: number | null }>(
    db,
    `SELECT COUNT(*) AS n, MIN(m.sent_at) AS first, MAX(m.sent_at) AS last FROM message m WHERE ${s.sql}`,
    s.params,
  )!;
  const dow = one<{ d: number }>(
    db,
    `SELECT local_dow(m.sent_at, ?, m.author_id) AS d FROM message m WHERE ${s.sql} GROUP BY d ORDER BY COUNT(*) DESC, d LIMIT 1`,
    [zoneSpec(f), ...s.params],
  );
  const hour = one<{ h: number }>(
    db,
    `SELECT local_hour(m.sent_at, ?, m.author_id) AS h FROM message m WHERE ${s.sql} GROUP BY h ORDER BY COUNT(*) DESC, h LIMIT 1`,
    [zoneSpec(f), ...s.params],
  );
  const members = all<{ id: string }>(db, `SELECT person_id AS id FROM conversation_member WHERE conversation_id = ?`, [conversationId]);
  const sent = new Map(
    all<{ id: string; n: number }>(db, `SELECT m.author_id AS id, COUNT(*) AS n FROM message m WHERE ${s.sql} GROUP BY m.author_id`, s.params).map(
      (x) => [x.id, x.n],
    ),
  );
  const reactions = loadReactions(db, scoped);
  const ids = [...new Set([...members.map((m) => m.id), ...sent.keys()])];
  return {
    totalMessages: span.n,
    avgMessagesPerDay: span.n && span.first != null && span.last != null ? round(span.n / daysSpanned(span.first, span.last, f.timeZone), 1) : 0,
    mostActiveDay: dow ? DAY_NAMES[dow.d] : null,
    mostActiveHour: hour ? hour.h : null,
    participants: ids.map((id) => {
      const mine = reactions.filter((r) => r.reactor === id);
      const merged = mergeEmojiCounts(mine.map((r) => ({ emoji: r.emoji, count: 1 })));
      return {
        id,
        name: names[id] ?? 'Unknown',
        messagesSent: sent.get(id) ?? 0,
        reactionsSent: mine.length,
        uniqueReactions: merged.map((e) => e.emoji),
        topReaction: merged[0] ?? null,
      };
    }),
  };
}

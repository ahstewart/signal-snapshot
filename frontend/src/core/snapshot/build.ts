/**
 * Build a SnapshotBundle from the canonical database for a set of conversations and a date range.
 * Pure TS over sql.js: runs in the worker and in tests.
 */
import type { Database, SqlValue } from 'sql.js';
import { mergeEmojiCounts } from '../emoji';
import { computeAnalytics, computeIndividualStats, messageScope, zoneSpec } from '../metrics';
import { all, placeholders } from '../sql';
import { signatureWords, tokenize } from '../words';
import type { CustomAwardDef, Filters, IndividualStatsData } from '../types';
import { withoutPeople } from './exclude';
import { featuredAwards } from './featured';
import { SNAPSHOT_SCHEMA_VERSION, type SnapshotBundle, type SnapshotCube, type SnapshotPerson } from './types';

export interface SnapshotOptions {
  filters: Filters;
  title: string;
  subtitle?: string;
  customAwards?: CustomAwardDef[];
  /** Award keys to leave out. */
  disabledAwards?: string[];
  /** Award keys to feature in the story (max 10). Default: see defaultFeaturedAwards. */
  featuredAwards?: string[];
  /** Award key -> new title and/or description for this snapshot. Blank values keep the default. */
  awardOverrides?: Record<string, { title?: string; description?: string }>;
  /** Real person id (ACI) -> name to show in the snapshot. */
  nameOverrides?: Record<string, string>;
  /** Real person ids to leave out completely, as if they had never been in the chat. */
  excludedPeople?: string[];
  /** Include each person's most-reacted-to message as a quote. Off by default. */
  includePopularMessages?: boolean;
  /** Real person ids whose popular message must be left out even when quotes are included. */
  excludedPopularMessages?: string[];
  /** Real person id -> blurb text. */
  blurbs?: Record<string, string>;
  /** Include each person's signature words. Off by default. */
  includeSignatureWords?: boolean;
  /** Words to leave out of everyone's signature words (lower case). */
  excludedWords?: string[];
  /** Title of the quiz score card. */
  quizTitle?: string;
  /**
   * Pairs like ["Bonnie", "Clyde"]: each person gets the next one, in people order, so their partner in
   * crime reads "the Clyde to <name>'s Bonnie". Repeats only when there are more people than pairs.
   */
  duos?: [string, string][];
}

/** The snapshot plus the mapping back to real ids (kept by the builder UI, never exported). */
export interface BuiltSnapshot {
  bundle: SnapshotBundle;
  realIdByPersonId: Record<string, string>;
}

export function buildSnapshot(db: Database, opts: SnapshotOptions): BuiltSnapshot {
  const f = opts.filters;
  if (!f.conversationIds?.length) throw new Error('Pick at least one conversation for the snapshot.');

  // Apply name overrides inside a savepoint so every metric sees them, then roll back.
  db.run('SAVEPOINT snapshot_names');
  try {
    for (const [id, name] of Object.entries(opts.nameOverrides ?? {})) {
      if (name.trim()) db.run('UPDATE person SET display_name = ? WHERE id = ?', [name.trim(), id]);
    }
    return withoutPeople(db, opts.excludedPeople, () => build(db, opts));
  } finally {
    db.run('ROLLBACK TO snapshot_names');
    db.run('RELEASE snapshot_names');
  }
}

function build(db: Database, opts: SnapshotOptions): BuiltSnapshot {
  const f = opts.filters;
  const s = messageScope(f);

  // People in scope: anyone who sent a message or reacted, ordered by messages sent.
  const people = all<{ id: string; name: string; messages: number; given: number; received: number }>(
    db,
    `WITH scoped AS (SELECT m.* FROM message m WHERE ${s.sql}),
          rx AS (
            SELECT r.reactor_id, m.author_id FROM reaction r JOIN message m ON m.id = r.message_id
            WHERE m.conversation_id IN ${placeholders(f.conversationIds!.length)}
              ${f.startMs != null ? 'AND r.reacted_at >= ?' : ''} ${f.endMs != null ? 'AND r.reacted_at <= ?' : ''}
          )
     SELECT p.id, p.display_name AS name,
            (SELECT COUNT(*) FROM scoped WHERE author_id = p.id) AS messages,
            (SELECT COUNT(*) FROM rx WHERE reactor_id = p.id) AS given,
            (SELECT COUNT(*) FROM rx WHERE author_id = p.id AND reactor_id != p.id) AS received
     FROM person p
     WHERE p.id IN (SELECT author_id FROM scoped) OR p.id IN (SELECT reactor_id FROM rx)
     ORDER BY messages DESC, given DESC, p.display_name`,
    [...s.params, ...f.conversationIds!, ...(f.startMs != null ? [f.startMs] : []), ...(f.endMs != null ? [f.endMs] : [])],
  );
  const pid = new Map<string, string>();
  const snapshotPeople: SnapshotPerson[] = people.map((p, i) => {
    pid.set(p.id, `p${i + 1}`);
    return { id: `p${i + 1}`, name: p.name, messages: p.messages, reactionsGiven: p.given, reactionsReceived: p.received };
  });
  const realIdByPersonId = Object.fromEntries([...pid.entries()].map(([real, p]) => [p, real]));
  const index = new Map(people.map((p, i) => [p.id, i]));

  // Analytics, sanitised: pseudonymous ids only.
  const analytics = computeAnalytics(db, f, { customAwards: opts.customAwards });
  const cid = new Map<string, string>();
  analytics.all_conversations = analytics.all_conversations.map((c, i) => {
    cid.set(c.id, `c${i + 1}`);
    return { ...c, id: `c${i + 1}` };
  });
  analytics.userNamesById = Object.fromEntries(snapshotPeople.map((p) => [p.id, p.name]));
  for (const key of opts.disabledAwards ?? []) delete analytics.awards[key];
  for (const [key, o] of Object.entries(opts.awardOverrides ?? {})) {
    const award = analytics.awards[key];
    if (!award) continue;
    if (o.title?.trim()) award.title = o.title.trim();
    if (o.description?.trim()) award.description = o.description.trim();
  }
  for (const award of Object.values(analytics.awards)) {
    award.winnerId = award.winnerId ? pid.get(award.winnerId) ?? null : null;
    if (award.coWinnerId !== undefined) award.coWinnerId = award.coWinnerId ? pid.get(award.coWinnerId) ?? null : null;
  }

  // Individual stats (quotes only when opted in and not excluded).
  const excluded = new Set(opts.excludedPopularMessages ?? []);
  const individual: Record<string, IndividualStatsData> = {};
  for (const p of people) {
    const stats = computeIndividualStats(db, p.id, f);
    if (!opts.includePopularMessages || excluded.has(p.id)) stats.mostPopularMessage = null;
    individual[pid.get(p.id)!] = stats;
  }

  const blurbs: Record<string, string> = {};
  for (const [real, text] of Object.entries(opts.blurbs ?? {})) {
    if (pid.has(real) && text.trim()) blurbs[pid.get(real)!] = text.trim();
  }

  const duos = (opts.duos ?? []).filter((d) => Array.isArray(d) && d.length === 2 && d[0]?.trim() && d[1]?.trim()).map(([x, y]) => [x.trim(), y.trim()] as [string, string]);
  const personTimeZones: Record<string, string> = {};
  for (const [real, zone] of Object.entries(f.personTimeZones ?? {})) {
    if (pid.has(real) && zone && zone !== f.timeZone) personTimeZones[pid.get(real)!] = zone;
  }

  const conversations = all<{ id: string; name: string; members: number }>(
    db,
    `SELECT c.id, c.name, (SELECT COUNT(*) FROM conversation_member cm WHERE cm.conversation_id = c.id) AS members
     FROM conversation c WHERE c.id IN ${placeholders(f.conversationIds!.length)}`,
    f.conversationIds!,
  );

  const bundle: SnapshotBundle = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    generator: 'signal-snapshot',
    meta: {
      title: opts.title.trim() || 'Our Year in Signal',
      ...(opts.subtitle?.trim() ? { subtitle: opts.subtitle.trim() } : {}),
      startMs: f.startMs ?? null,
      endMs: f.endMs ?? null,
      timeZone: f.timeZone,
      ...(Object.keys(personTimeZones).length ? { personTimeZones } : {}),
      createdAt: Date.now(),
      conversations: conversations.map((c) => ({ id: cid.get(c.id) ?? c.id, name: c.name, memberCount: c.members })),
      featuredAwards: featuredAwards(analytics.awards, opts.featuredAwards),
      ...(opts.quizTitle?.trim() ? { quizTitle: opts.quizTitle.trim() } : {}),
    },
    people: snapshotPeople,
    analytics,
    cube: buildCube(db, f, index, pid),
    individual,
    blurbs,
    ...(duos.length ? { duos: Object.fromEntries(snapshotPeople.map((p, i) => [p.id, duos[i % duos.length]])) } : {}),
    ...(opts.includeSignatureWords ? { words: buildWords(db, f, pid, opts.excludedWords ?? []) } : {}),
  };
  return { bundle, realIdByPersonId };
}

function buildCube(db: Database, f: Filters, index: Map<string, number>, pid: Map<string, string>): SnapshotCube {
  const s = messageScope(f);
  const rows = all<{ author: string; d: string; dh: number; n: number }>(
    db,
    `SELECT m.author_id AS author, local_day(m.sent_at, ?, m.author_id) AS d, local_dow(m.sent_at, ?, m.author_id) * 24 + local_hour(m.sent_at, ?, m.author_id) AS dh, COUNT(*) AS n
     FROM message m WHERE ${s.sql} GROUP BY author, d, dh`,
    [zoneSpec(f), zoneSpec(f), zoneSpec(f), ...s.params],
  );
  const days = [...new Set(rows.map((r) => r.d))].sort();
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  const byPersonDay = new Map<string, number>();
  const hourWeekday: Record<string, number[]> = {};
  for (const r of rows) {
    const pi = index.get(r.author);
    if (pi === undefined) continue;
    const key = `${pi},${dayIndex.get(r.d)}`;
    byPersonDay.set(key, (byPersonDay.get(key) ?? 0) + r.n);
    const p = pid.get(r.author)!;
    (hourWeekday[p] ??= new Array(168).fill(0))[r.dh] += r.n;
  }

  const rParams: SqlValue[] = [...f.conversationIds!];
  let dateSql = '';
  if (f.startMs != null) {
    dateSql += ' AND r.reacted_at >= ?';
    rParams.push(f.startMs);
  }
  if (f.endMs != null) {
    dateSql += ' AND r.reacted_at <= ?';
    rParams.push(f.endMs);
  }
  const reactions = all<{ reactor: string; author: string; emoji: string; n: number }>(
    db,
    `SELECT r.reactor_id AS reactor, m.author_id AS author, r.emoji, COUNT(*) AS n
     FROM reaction r JOIN message m ON m.id = r.message_id
     WHERE m.conversation_id IN ${placeholders(f.conversationIds!.length)}${dateSql}
     GROUP BY reactor, author, r.emoji`,
    rParams,
  );
  // Replies: the previous message in the same chat was by someone else, less than 10 minutes earlier.
  const replyRows = all<{ author: string; prev: string; n: number }>(
    db,
    `WITH seq AS (
       SELECT m.author_id AS author, m.sent_at,
              LAG(m.author_id) OVER w AS prev, LAG(m.sent_at) OVER w AS prev_at
       FROM message m WHERE ${s.sql}
       WINDOW w AS (PARTITION BY m.conversation_id ORDER BY m.sent_at)
     )
     SELECT author, prev, COUNT(*) AS n FROM seq
     WHERE prev IS NOT NULL AND prev != author AND sent_at - prev_at <= 600000
     GROUP BY author, prev`,
    s.params,
  );
  const replies: [number, number, number][] = [];
  for (const r of replyRows) {
    const a = index.get(r.author);
    const b = index.get(r.prev);
    if (a !== undefined && b !== undefined) replies.push([a, b, r.n]);
  }

  const pair = new Map<string, number>();
  const given = new Map<string, { emoji: string; count: number }[]>();
  const received = new Map<string, { emoji: string; count: number }[]>();
  for (const r of reactions) {
    const a = index.get(r.reactor);
    const b = index.get(r.author);
    if (a === undefined || b === undefined) continue;
    const key = `${a},${b}`;
    pair.set(key, (pair.get(key) ?? 0) + r.n);
    const gp = pid.get(r.reactor)!;
    (given.get(gp) ?? given.set(gp, []).get(gp)!).push({ emoji: r.emoji, count: r.n });
    if (r.reactor !== r.author) {
      const rp = pid.get(r.author)!;
      (received.get(rp) ?? received.set(rp, []).get(rp)!).push({ emoji: r.emoji, count: r.n });
    }
  }
  const top = (m: Map<string, { emoji: string; count: number }[]>) =>
    Object.fromEntries([...m.entries()].map(([k, v]) => [k, mergeEmojiCounts(v).slice(0, 10)]));

  return {
    days,
    messagesByPersonDay: [...byPersonDay.entries()].map(([k, n]) => {
      const [p, d] = k.split(',').map(Number);
      return [p, d, n] as [number, number, number];
    }),
    hourWeekday,
    reactions: [...pair.entries()].map(([k, n]) => {
      const [a, b] = k.split(',').map(Number);
      return [a, b, n] as [number, number, number];
    }),
    topEmojiGiven: top(given),
    topEmojiReceived: top(received),
    replies,
  };
}

function buildWords(db: Database, f: Filters, pid: Map<string, string>, excluded: string[]): Record<string, { word: string; count: number }[]> {
  const s = messageScope(f);
  const counts = new Map<string, Map<string, number>>();
  const stmt = db.prepare(`SELECT m.author_id, m.body FROM message m WHERE ${s.sql} AND m.body IS NOT NULL AND m.body != ''`);
  try {
    stmt.bind(s.params);
    while (stmt.step()) {
      const [author, body] = stmt.get() as [string, string];
      if (!pid.has(author)) continue;
      const m = counts.get(author) ?? counts.set(author, new Map()).get(author)!;
      for (const w of tokenize(body)) m.set(w, (m.get(w) ?? 0) + 1);
    }
  } finally {
    stmt.free();
  }
  const top = signatureWords(counts, { exclude: new Set(excluded.map((w) => w.trim().toLowerCase()).filter(Boolean)) });
  const out: Record<string, { word: string; count: number }[]> = {};
  for (const [real, words] of top) if (words.length) out[pid.get(real)!] = words;
  return out;
}

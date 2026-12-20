/**
 * Matching and merging group conversations across sources.
 *
 * Direct chats need no matching: their id is `direct:<ACI>` in every source. Groups do, because the
 * JSON export carries no group id. Evidence, strongest first:
 *   1. Shared messages: the same (author ACI, sent_at) in both conversations. A message is identified
 *      by exactly that pair in the Signal protocol, so one shared message proves the match.
 *   2. Member-set similarity (Jaccard over member ACIs).
 *   3. Same title (weakest: groups get renamed).
 * Exports from different devices may not overlap in time at all (see docs/signal-export-format.md),
 * so 2 and 3 produce suggestions the user confirms; only 1 merges automatically.
 */
import type { Database } from 'sql.js';
import { all, placeholders, transaction } from './sql';

export interface MergeCandidate {
  fromId: string;
  fromName: string;
  intoId: string;
  intoName: string;
  sharedMessages: number;
  memberSimilarity: number;
  sameTitle: boolean;
  fromRange: [number | null, number | null];
  intoRange: [number | null, number | null];
  /** True when shared messages prove it's the same chat. */
  certain: boolean;
}

const norm = (s: string) => s.trim().toLocaleLowerCase();

export function findMergeCandidates(db: Database, sourceId: number): MergeCandidate[] {
  const bit = 2 ** sourceId;
  type G = { id: string; name: string; onlyNew: number; anyNew: number; first: number | null; last: number | null };
  const groups = all<G>(
    db,
    `SELECT c.id, c.name,
            MIN(m.sources = ?) AS onlyNew, MAX((m.sources & ?) != 0) AS anyNew,
            MIN(m.sent_at) AS first, MAX(m.sent_at) AS last
     FROM conversation c JOIN message m ON m.conversation_id = c.id
     WHERE c.kind = 'group' GROUP BY c.id`,
    [bit, bit],
  );
  const from = groups.filter((g) => g.onlyNew === 1);
  const into = groups.filter((g) => g.anyNew === 0);
  if (!from.length || !into.length) return [];

  const members = new Map<string, Set<string>>();
  const ids = [...from, ...into].map((g) => g.id);
  for (const r of all<{ c: string; p: string }>(
    db,
    `SELECT conversation_id AS c, person_id AS p FROM conversation_member WHERE conversation_id IN ${placeholders(ids.length)}`,
    ids,
  )) {
    let s = members.get(r.c);
    if (!s) members.set(r.c, (s = new Set()));
    s.add(r.p);
  }
  const shared = new Map<string, number>();
  for (const r of all<{ f: string; t: string; n: number }>(
    db,
    `SELECT a.conversation_id AS f, b.conversation_id AS t, COUNT(*) AS n
     FROM message a JOIN message b ON b.author_id = a.author_id AND b.sent_at = a.sent_at AND b.conversation_id != a.conversation_id
     WHERE a.conversation_id IN ${placeholders(from.length)} AND b.conversation_id IN ${placeholders(into.length)}
     GROUP BY a.conversation_id, b.conversation_id`,
    [...from.map((g) => g.id), ...into.map((g) => g.id)],
  )) {
    shared.set(`${r.f}\n${r.t}`, r.n);
  }

  const jaccard = (a?: Set<string>, b?: Set<string>) => {
    if (!a?.size || !b?.size) return 0;
    let inter = 0;
    for (const x of a) if (b.has(x)) inter++;
    return inter / (a.size + b.size - inter);
  };

  const candidates: MergeCandidate[] = [];
  for (const f of from) {
    let best: MergeCandidate | null = null;
    for (const t of into) {
      const n = shared.get(`${f.id}\n${t.id}`) ?? 0;
      const sim = jaccard(members.get(f.id), members.get(t.id));
      const sameTitle = norm(f.name) === norm(t.name) && norm(f.name) !== 'unnamed group';
      if (!(n > 0 || sim >= 0.6 || (sameTitle && sim >= 0.3))) continue;
      const c: MergeCandidate = {
        fromId: f.id,
        fromName: f.name,
        intoId: t.id,
        intoName: t.name,
        sharedMessages: n,
        memberSimilarity: Math.round(sim * 100) / 100,
        sameTitle,
        fromRange: [f.first, f.last],
        intoRange: [t.first, t.last],
        certain: n > 0,
      };
      const score = (x: MergeCandidate) => x.sharedMessages * 10 + x.memberSimilarity + (x.sameTitle ? 0.5 : 0);
      if (!best || score(c) > score(best)) best = c;
    }
    if (best) candidates.push(best);
  }
  // One suggestion per target: keep the strongest.
  const byInto = new Map<string, MergeCandidate>();
  for (const c of candidates) {
    const prev = byInto.get(c.intoId);
    if (!prev || c.sharedMessages > prev.sharedMessages || (c.sharedMessages === prev.sharedMessages && c.memberSimilarity > prev.memberSimilarity)) {
      byInto.set(c.intoId, c);
    }
  }
  return [...byInto.values()];
}

/** Move everything from conversation `fromId` into `intoId`, merging duplicate messages. */
export function mergeConversations(db: Database, fromId: string, intoId: string) {
  if (fromId === intoId) return;
  const start = fromId.length + 2; // 1-based position just after "<fromId>|"
  const prefix = `${fromId}|`;
  transaction(db, () => {
    db.run(
      `INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, attachment_count, media_count,
                            gif_count, voice_count, voice_seconds, quote_author_id, quote_sent_at, edited, sources)
       SELECT ? || '|' || substr(id, ?), ?, author_id, sent_at, kind, body, body_length, attachment_count, media_count,
              gif_count, voice_count, voice_seconds, quote_author_id, quote_sent_at, edited, sources
       FROM message WHERE conversation_id = ?
       ON CONFLICT(id) DO UPDATE SET
         sources = message.sources | excluded.sources,
         body = COALESCE(message.body, excluded.body),
         body_length = MAX(message.body_length, excluded.body_length),
         attachment_count = MAX(message.attachment_count, excluded.attachment_count),
         media_count = MAX(message.media_count, excluded.media_count),
         gif_count = MAX(message.gif_count, excluded.gif_count),
         voice_count = MAX(message.voice_count, excluded.voice_count),
         voice_seconds = MAX(message.voice_seconds, excluded.voice_seconds),
         quote_author_id = COALESCE(message.quote_author_id, excluded.quote_author_id),
         quote_sent_at = COALESCE(message.quote_sent_at, excluded.quote_sent_at),
         edited = MAX(message.edited, excluded.edited)`,
      [intoId, start, intoId, fromId],
    );
    db.run(
      `INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at)
       SELECT ? || '|' || substr(message_id, ?), reactor_id, emoji, reacted_at FROM reaction WHERE substr(message_id, 1, ?) = ?
       ON CONFLICT(message_id, reactor_id) DO UPDATE SET emoji = excluded.emoji, reacted_at = excluded.reacted_at
       WHERE excluded.reacted_at > reaction.reacted_at`,
      [intoId, start, prefix.length, prefix],
    );
    db.run(
      `INSERT OR IGNORE INTO mention (message_id, person_id)
       SELECT ? || '|' || substr(message_id, ?), person_id FROM mention WHERE substr(message_id, 1, ?) = ?`,
      [intoId, start, prefix.length, prefix],
    );
    db.run(`DELETE FROM reaction WHERE substr(message_id, 1, ?) = ?`, [prefix.length, prefix]);
    db.run(`DELETE FROM mention WHERE substr(message_id, 1, ?) = ?`, [prefix.length, prefix]);
    db.run(
      `INSERT INTO event (id, conversation_id, person_id, target_id, kind, at, sources)
       SELECT ? || substr(id, ?), ?, person_id, target_id, kind, at, sources FROM event WHERE conversation_id = ?
       ON CONFLICT(id) DO UPDATE SET sources = event.sources | excluded.sources`,
      [intoId, fromId.length + 1, intoId, fromId],
    );
    db.run(`DELETE FROM event WHERE conversation_id = ?`, [fromId]);
    db.run(`DELETE FROM message WHERE conversation_id = ?`, [fromId]);
    db.run(
      `INSERT OR IGNORE INTO conversation_member (conversation_id, person_id) SELECT ?, person_id FROM conversation_member WHERE conversation_id = ?`,
      [intoId, fromId],
    );
    db.run(`DELETE FROM conversation_member WHERE conversation_id = ?`, [fromId]);
    db.run(
      `UPDATE conversation SET name = (SELECT name FROM conversation WHERE id = ?) WHERE id = ? AND name = 'Unnamed group'`,
      [fromId, intoId],
    );
    db.run(`DELETE FROM conversation WHERE id = ?`, [fromId]);
  });
}

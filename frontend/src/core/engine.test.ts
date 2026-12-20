import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { EncryptedDatabaseError } from './importers/signalDesktopSqlite';
import { all } from './sql';
import { loadSql, SignalDbBuilder } from './testing/signalDb';
import type { SqlJsStatic } from 'sql.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.join(here, '..', '..');
const FIXTURE = path.join(FRONTEND, 'test-fixtures', 'synthetic-signal.sqlite');

const UTC = { timeZone: 'UTC' };
const day = (y: number, m: number, d: number, h = 12) => Date.UTC(y, m - 1, d, h);

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await loadSql();
});

/** A small hand-built dataset where every expected number is known. */
async function buildSmall() {
  const b = new SignalDbBuilder(SQL);
  const me = b.person('Me Myself');
  const ann = b.person('Ann');
  const bob = b.person('Bob');
  const cat = b.person('Cat');
  const g = b.group('Test Group', [me, ann, bob, cat], 'gid-1');

  const m1 = b.message(g, me, day(2026, 1, 10), { outgoing: true, body: 'happy new year' });
  const m2 = b.message(g, ann, day(2026, 1, 10, 13), { body: 'thanks!' });
  const m3 = b.message(g, ann, day(2026, 2, 1, 3), { body: 'up late', json: { quote: { authorAci: me.aci, id: day(2026, 1, 10) } } });
  const m4 = b.message(g, bob, day(2026, 3, 1), { body: null });
  b.attachment(m4, g, day(2026, 3, 1), { contentType: 'audio/aac', flags: 1, duration: 12.5 });
  const m5 = b.message(g, bob, day(2026, 3, 2), { body: null });
  b.attachment(m5, g, day(2026, 3, 2), { contentType: 'video/mp4', flags: 8 });
  b.attachment(m5, g, day(2026, 3, 2), { contentType: 'image/jpeg' });
  const m6 = b.message(g, cat, day(2026, 4, 1), { body: 'edited text' });
  b.edited(m6, g, day(2026, 4, 1));
  b.message(g, cat, day(2026, 4, 2), { body: null, isErased: 1 });
  // Excluded: story reply, system message, message outside the year.
  b.message(g, ann, day(2026, 4, 3), { body: 'story reply', storyId: 'story-1' });
  b.message(g, ann, day(2026, 4, 4), { type: 'group-v2-change', body: null });
  b.message(g, ann, day(2025, 12, 31), { body: 'last year' });

  b.mention(m2, me);
  b.reaction(m1, g, ann, '❤️', day(2026, 1, 10, 14));
  b.reaction(m1, g, bob, '❤', day(2026, 1, 10, 15)); // same emoji without variation selector
  b.reaction(m1, g, cat, '🔥', day(2026, 1, 12));
  b.reaction(m2, g, me, '😂', day(2026, 1, 11));
  b.reaction(m3, g, me, '👍🏽', day(2026, 2, 1, 4));
  // Reaction made in 2027 to a 2026 message: must be excluded from a 2026 range (dated by `timestamp`).
  b.reaction(m4, g, ann, '😮', day(2027, 1, 2), day(2026, 3, 1));

  // A 1:1 chat.
  const d = b.message(ann.convoId, ann, day(2026, 5, 1), { body: 'hi me' });
  b.message(ann.convoId, me, day(2026, 5, 1, 13), { outgoing: true, body: 'hi ann' });
  b.reaction(d, ann.convoId, me, '🔥', day(2026, 5, 1, 14));

  return { bytes: b.bytes(), me, ann, bob, cat };
}

describe('Signal Desktop importer', () => {
  it('rejects encrypted (non-SQLite) files', () => {
    const engine = new Engine(SQL);
    expect(() => engine.importSignalDesktopDb(new Uint8Array(4096).fill(7), 'x')).toThrow(EncryptedDatabaseError);
  });

  it('imports people, conversations and messages into the canonical model', async () => {
    const { bytes, me, ann } = await buildSmall();
    const engine = new Engine(SQL);
    const res = engine.importSignalDesktopDb(bytes, 'small');
    expect(res.selfId).toBe(me.aci);
    expect(res.messages).toBe(10); // 7 group (2026) + 1 group (2025) + 2 direct; story reply & system msg skipped

    const people = all<{ id: string; display_name: string; is_self: number }>(engine.db, 'SELECT * FROM person ORDER BY display_name');
    expect(people.map((p) => p.display_name)).toEqual(['Ann', 'Bob', 'Cat', 'Me Myself']);
    expect(people.find((p) => p.is_self)?.id).toBe(me.aci);

    const convos = engine.conversations(UTC);
    expect(convos.map((c) => c.id).sort()).toEqual(['direct:' + ann.aci, 'group:gid-1']);
    expect(convos.find((c) => c.id === 'group:gid-1')?.memberCount).toBe(4);

    const kinds = all<{ kind: string; n: number }>(engine.db, 'SELECT kind, COUNT(*) AS n FROM message GROUP BY kind ORDER BY kind');
    expect(kinds).toEqual([
      { kind: 'deleted', n: 1 },
      { kind: 'media', n: 2 },
      { kind: 'text', n: 7 },
    ]);
    const voice = all<{ voice_count: number; voice_seconds: number; gif_count: number; media_count: number }>(
      engine.db,
      'SELECT SUM(voice_count) AS voice_count, SUM(voice_seconds) AS voice_seconds, SUM(gif_count) AS gif_count, SUM(media_count) AS media_count FROM message',
    )[0];
    expect(voice).toEqual({ voice_count: 1, voice_seconds: 12.5, gif_count: 1, media_count: 2 });
  });

  it('merges a re-import of the same data instead of duplicating it', async () => {
    const { bytes } = await buildSmall();
    const engine = new Engine(SQL);
    engine.importSignalDesktopDb(bytes, 'first');
    engine.importSignalDesktopDb(bytes, 'second');
    expect(all(engine.db, 'SELECT id FROM message').length).toBe(10);
    expect(all(engine.db, 'SELECT 1 FROM reaction').length).toBe(7);
    const sources = all<{ sources: number }>(engine.db, 'SELECT DISTINCT sources FROM message');
    expect(sources).toEqual([{ sources: 0b11 }]);
    expect(engine.sources().map((s) => s.label)).toEqual(['first', 'second']);
  });
});

describe('metrics', () => {
  let engine: Engine;
  let ids: Awaited<ReturnType<typeof buildSmall>>;
  const year2026 = { ...UTC, startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2027, 0, 1) - 1 };

  beforeAll(async () => {
    ids = await buildSmall();
    engine = new Engine(SQL);
    engine.importSignalDesktopDb(ids.bytes, 'small');
  });

  it('respects conversation and date filters', () => {
    const a = engine.analytics({ ...year2026, conversationIds: ['group:gid-1'] });
    expect(a.kpis.total_messages).toBe(7);
    expect(a.kpis.total_conversations).toBe(1);
    expect(a.kpis.total_members).toBe(4);
    expect(engine.analytics(UTC).kpis.total_messages).toBe(10);
    expect(engine.analytics(year2026).kpis.total_messages).toBe(9);
  });

  it('dates reactions by when they were made, and merges emoji variants', () => {
    const a = engine.analytics({ ...year2026, conversationIds: ['group:gid-1'] });
    expect(a.reactions.total_reactions).toBe(5); // the 2027 reaction is out of range
    expect(a.reactions.top_emojis[0]).toEqual({ emoji: '❤️', count: 2 });
    const all2 = engine.analytics({ ...UTC, conversationIds: ['group:gid-1'] });
    expect(all2.reactions.total_reactions).toBe(6);
  });

  it('buckets hours in the requested time zone', () => {
    const f = { conversationIds: ['group:gid-1'], startMs: day(2026, 2, 1, 0), endMs: day(2026, 2, 1, 23) };
    expect(engine.analytics({ ...f, timeZone: 'UTC' }).message_counts.by_hour).toEqual({ '03': 1 });
    // 03:00 UTC on Feb 1 is 19:00 PST on Jan 31.
    const la = engine.analytics({ ...f, timeZone: 'America/Los_Angeles' });
    expect(la.message_counts.by_hour).toEqual({ '19': 1 });
    expect(la.message_counts.by_day).toEqual({ '2026-01-31': 1 });
    expect(la.meta?.hourBuckets).toBe('local');
  });

  it('computes awards with titles', () => {
    const a = engine.analytics({ ...year2026, conversationIds: ['group:gid-1'] });
    expect(a.awards.most_voice_notes).toMatchObject({ winner: 'Bob', count: 0.2, title: 'Podcaster', suffix: 'minutes of voice notes' });
    expect(a.awards.longest_voice_note).toMatchObject({ winner: 'Bob', count: 13 }); // 12.5 s, rounded
    expect(a.awards.most_gifs).toMatchObject({ winner: 'Bob', count: 1 });
    expect(a.awards.most_edits).toMatchObject({ winner: 'Cat', count: 1 });
    expect(a.awards.most_mentioned).toMatchObject({ winner: 'Me Myself', count: 1 });
    expect(a.awards.most_quoted).toMatchObject({ winner: 'Me Myself', count: 1 });
    expect(a.awards.most_reactions_received).toMatchObject({ winner: 'Me Myself', count: 3 });
    expect(a.awards.most_unique_emojis).toMatchObject({ winner: 'Me Myself', count: 2 });
    expect(a.awards.gayest).toBeUndefined();
  });

  it('supports configurable custom awards', () => {
    const a = engine.analytics(
      { ...year2026, conversationIds: ['group:gid-1'] },
      {
        customAwards: [
          { id: 'new-year', title: 'Party Starter', type: 'keyword', keywords: ['NEW YEAR'] },
          { id: 'hearts', title: 'Heartthrob', type: 'reaction_received', emojis: ['❤️'] },
        ],
      },
    );
    expect(a.awards['custom:new-year']).toMatchObject({ winner: 'Me Myself', count: 1, title: 'Party Starter' });
    expect(a.awards['custom:hearts']).toMatchObject({ winner: 'Me Myself', count: 2 });
  });

  it('computes individual stats', () => {
    const s = engine.individualStats(ids.me.aci, year2026);
    expect(s.totalMessagesSent).toBe(2);
    expect(s.totalReactionsSent).toBe(3);
    expect(s.mostPopularMessage).toMatchObject({ text: 'happy new year', reactionCount: 3 });
    expect(s.receivedMostReactionsFrom?.count).toBe(1);
    expect(s.uniqueReactions.sort()).toEqual(['👍🏽', '😂', '🔥'].sort());
  });

  it('lists users and direct-chat stats', () => {
    expect(engine.users({ ...year2026, conversationIds: ['direct:' + ids.ann.aci] }).map((u) => u.name)).toEqual(['Ann', 'Me Myself']);
    const d = engine.directChatStats('direct:' + ids.ann.aci, year2026);
    expect(d.totalMessages).toBe(2);
    expect(d.participants.find((p) => p.name === 'Me Myself')).toMatchObject({ messagesSent: 1, reactionsSent: 1 });
  });
});

describe('synthetic fixture', () => {
  beforeAll(() => {
    if (!fs.existsSync(FIXTURE)) execFileSync(process.execPath, [path.join(FRONTEND, 'scripts', 'make-fixture-db.cjs')]);
  });

  it('imports and analyses the full fixture', () => {
    const engine = new Engine(SQL);
    const res = engine.importSignalDesktopDb(new Uint8Array(fs.readFileSync(FIXTURE)), 'fixture');
    expect(res.messages).toBe(3100);
    expect(res.conversations).toBe(2);
    const a = engine.analytics({ timeZone: 'America/Los_Angeles' });
    expect(a.kpis.total_messages).toBe(3100);
    expect(Object.values(a.message_counts.by_hour).reduce((x, y) => x + y, 0)).toBe(3100);
    expect(a.awards.most_messages_sent.winner).toBeTruthy();
    expect(engine.users({ timeZone: 'UTC' }).length).toBe(8);

    const y = engine.analytics({ timeZone: 'UTC', startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2027, 0, 1) - 1 });
    expect(y.kpis.total_messages).toBeGreaterThan(0);
    expect(y.kpis.total_messages).toBeLessThan(3100);
    expect(Object.keys(y.message_counts.by_day).every((d) => d.startsWith('2026-'))).toBe(true);
  });
});

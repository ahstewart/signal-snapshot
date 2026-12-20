import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics } from './metrics';
import { buildSnapshot } from './snapshot/build';
import { loadSql } from './testing/signalDb';

/** New Wrapped awards, on hand-built canonical rows so every expected number is known. */
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g', 'group:h'] };
const H = 3_600_000;

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['c', 'Cat'], ['d', 'Dan']]) db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [id, name]);
  db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:g', 'group', 'G'), ('group:h', 'group', 'H')`);
  let n = 0;
  const msg = (conv: string, author: string, at: number, extra: { kind?: string; voice?: number } = {}) => {
    const id = `${conv}|${author}|${at}|${n++}`;
    db.run(
      `INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, voice_count, voice_seconds, sources)
       VALUES (?, ?, ?, ?, ?, 'hi', 2, ?, ?, 1)`,
      [id, conv, author, at, extra.kind ?? 'text', extra.voice ? 1 : 0, extra.voice ?? 0],
    );
    return id;
  };
  let t = Date.UTC(2026, 2, 1);
  const cats: string[] = [];
  // Six rounds: Ann opens, Bob replies in 10s, Cat in 2 min, Ann in 30s, Dan in 30 min. Then 7h of silence.
  for (let r = 0; r < 6; r++) {
    msg('group:g', 'a', t);
    msg('group:g', 'b', (t += 10_000));
    cats.push(msg('group:g', 'c', (t += 120_000)));
    msg('group:g', 'a', (t += 30_000));
    msg('group:g', 'd', (t += 1_800_000));
    t += 7 * H;
  }
  // Ann double-texts twice (7, then 5 in a row); Cat once (5).
  for (let i = 0; i < 7; i++) msg('group:g', 'a', (t += 1000));
  msg('group:g', 'b', (t += 1000));
  for (let i = 0; i < 5; i++) msg('group:g', 'a', (t += 1000));
  for (let i = 0; i < 5; i++) cats.push(msg('group:g', 'c', (t += 1000)));
  // Every Cat message gets a reaction from Bob.
  for (const id of cats) db.run(`INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, 'b', '😂', ?)`, [id, t]);
  // Another chat: a poll and voice notes.
  t += 24 * H;
  msg('group:h', 'b', t, { kind: 'poll' });
  msg('group:h', 'c', (t += 48 * H), { kind: 'media', voice: 100 });
  msg('group:h', 'c', (t += 10_000), { kind: 'media', voice: 100 });
  msg('group:h', 'd', (t += 48 * H), { kind: 'media', voice: 300 });
});

describe('conversation-flow and media awards', () => {
  const awards = () => computeAnalytics(engine.db, filters).awards;
  const w = (key: string) => {
    const a = awards()[key];
    return a ? [a.winner, a.count] : null;
  };

  it('finds who ends conversations', () => expect(w('conversation_killer')).toEqual(['Dan', 6]));
  it('finds the fastest and slowest repliers', () => {
    expect(w('speed_demon')).toEqual(['Bob', 10]);
    expect(w('left_on_read')).toEqual(['Dan', 30]);
    expect(awards().speed_demon.suffix).toBe('seconds (median reply time)');
    expect(awards().left_on_read.suffix).toBe('minutes (median reply time)');
  });
  it('counts runs of messages in a row', () => {
    expect(w('double_texter')).toEqual(['Ann', 2]);
    expect(w('longest_monologue')).toEqual(['Ann', 7]);
  });
  it('rewards a high reaction hit rate', () => expect(w('never_misses')).toEqual(['Cat', 84.6])); // 11 of 13
  it('measures voice notes in minutes and finds the longest', () => {
    expect(w('most_voice_notes')).toEqual(['Dan', 5]);
    expect(w('longest_voice_note')).toEqual(['Dan', 300]);
  });
  it('finds the pollster', () => expect(w('pollster')).toEqual(['Bob', 1]));

  it('respects the date range', () => {
    const early = computeAnalytics(engine.db, { ...filters, endMs: Date.UTC(2026, 2, 1, 1) }).awards;
    expect(early.conversation_killer).toBeUndefined();
    expect(early.pollster).toBeUndefined();
  });

  it('lets a Wrapped rename awards without touching the defaults', () => {
    const { bundle } = buildSnapshot(engine.db, {
      filters,
      title: 'x',
      awardOverrides: { speed_demon: { title: '  Fastest Thumbs ', description: 'Replies before you finish typing' }, pollster: { title: '' } },
    });
    expect(bundle.analytics.awards.speed_demon).toMatchObject({ title: 'Fastest Thumbs', description: 'Replies before you finish typing', winner: 'Bob' });
    expect(bundle.analytics.awards.pollster.title).toBe('The Pollster');
    expect(awards().speed_demon.title).toBe('Speed Demon');
  });
});

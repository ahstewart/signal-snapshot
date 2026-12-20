import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics } from './metrics';
import { loadSql } from './testing/signalDb';

/** Presence, reaction-style and writing-style awards, on hand-built canonical rows. */
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g'] };
const at = (day: number, hour: number) => Date.UTC(2026, 2, day, hour); // March 2026; the 1st is a Sunday

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['c', 'Cat'], ['d', 'Dan']]) db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [id, name]);
  db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:g', 'group', 'G')`);
  const msg = (author: string, sentAt: number, body: string | null, kind = 'text') => {
    const id = `group:g|${author}|${sentAt}`;
    db.run(
      `INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, sources) VALUES (?, 'group:g', ?, ?, ?, ?, ?, 1)`,
      [id, author, sentAt, kind, body, body?.length ?? 0],
    );
    return { id, sentAt };
  };
  const react = (m: { id: string; sentAt: number }, who: string, emoji: string, afterMs: number) =>
    db.run('INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, ?, ?, ?)', [m.id, who, emoji, m.sentAt + afterMs]);

  // Ann: every evening, 20 days; asks three questions.
  const ann = Array.from({ length: 20 }, (_, i) => msg('a', at(i + 1, 20), i < 3 ? 'what time?' : 'hi'));
  // Bob: even days at 11:00 (8 of 10 are weekdays); yells and laughs.
  for (let d = 2; d <= 20; d += 2) msg('b', at(d, 11), d <= 4 ? 'HAHAHA THAT IS GREAT' : d === 6 ? 'lol lmao' : 'ok');
  // Cat: days 1–10 in the evening; shares links.
  const cat = Array.from({ length: 10 }, (_, i) => msg('c', at(i + 1, 20) + 60_000, i < 2 ? 'see https://x.com' : 'hey'));
  // Dan: day 1, then gone until day 15, where he also deletes a message.
  msg('d', at(1, 21), 'hi');
  msg('d', at(15, 21), 'back');
  msg('d', at(15, 22), null, 'deleted');

  // Bob reacts 👍 to almost everything of Ann's, within 30s; Cat is slower and varied, and loves her own messages.
  ann.slice(0, 12).forEach((m) => react(m, 'b', '👍', 30_000));
  react(ann[12], 'b', '❤️', 30_000);
  ann.slice(0, 5).forEach((m) => react(m, 'c', '😂', 600_000));
  ann.slice(5, 10).forEach((m) => react(m, 'c', '❤️', 600_000));
  cat.slice(0, 2).forEach((m) => react(m, 'c', '🔥', 1000));
});

describe('habit awards', () => {
  const awards = () => computeAnalytics(engine.db, filters).awards;
  const w = (key: string) => {
    const a = awards()[key];
    return a ? [a.winner, a.count] : null;
  };

  it('rewards showing up, and coming back', () => {
    expect(w('most_consistent')).toEqual(['Ann', 20]);
    expect(w('comeback_kid')).toEqual(['Dan', 13]);
  });
  it('reads reaction style', () => {
    expect(w('quick_draw')).toEqual(['Bob', 30]);
    expect(awards().quick_draw.suffix).toBe('seconds (median time to react)');
    expect(w('one_trick_pony')).toEqual(['Bob', 92.3]);
    expect(awards().one_trick_pony.suffix).toBe('% of their reactions were 👍');
    expect(w('tough_crowd')).toEqual(['Ann', 0]);
    expect(w('self_reactor')).toEqual(['Cat', 2]);
  });
  it('reads writing style', () => {
    expect(w('interrogator')).toEqual(['Ann', 3]);
    expect(w('caps_lock')).toEqual(['Bob', 2]);
    expect(w('laugh_track')).toEqual(['Bob', 4]);
    expect(w('link_dumper')).toEqual(['Cat', 2]);
    expect(w('evidence_destroyer')).toEqual(['Dan', 1]);
    expect(w('on_the_clock')).toEqual(['Bob', 80]);
  });
  it('respects the date range', () => {
    const early = computeAnalytics(engine.db, { ...filters, endMs: at(10, 23) }).awards;
    expect(early.comeback_kid).toBeUndefined();
    expect(early.evidence_destroyer).toBeUndefined();
  });
});

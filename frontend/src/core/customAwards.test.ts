import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics } from './metrics';
import { loadSql } from './testing/signalDb';
import type { PointRule } from './types';

/** Keyword awards count every whole-word use, in any letter case. */
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g'] };

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob']]) db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [id, name]);
  db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:g', 'group', 'G')`);
  let t = Date.UTC(2026, 2, 1);
  const msg = (author: string, body: string) => {
    t += 60_000;
    db.run(`INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, sources) VALUES (?, 'group:g', ?, ?, 'text', ?, ?, 1)`, [
      `group:g|${author}|${t}`,
      author,
      t,
      body,
      body.length,
    ]);
  };
  // Ann: one message, three uses. Bob: two messages, but "mates" and "matey" aren't "mate".
  msg('a', 'Mate. MATE. mate!');
  msg('b', 'mate where is my car');
  msg('b', 'hey mates, nice matey');
});

describe('keyword awards', () => {
  const award = (keywords: string[]) =>
    computeAnalytics(engine.db, filters, { customAwards: [{ id: 'k', title: 'Best Mate', type: 'keyword', keywords }] }).awards['custom:k'];

  it('counts every whole-word use', () => {
    expect(award(['mate'])).toMatchObject({ winner: 'Ann', count: 3, suffix: 'times', description: 'Said "mate" the most' });
  });
  it('adds up several keywords', () => {
    expect(award(['mates', 'matey'])).toMatchObject({ winner: 'Bob', count: 2, description: 'Said "mates" or "matey" the most' });
  });
});

describe('points awards', () => {
  // A second, separate chat so the keyword tests above keep their numbers.
  const pf = { timeZone: 'UTC', conversationIds: ['group:p'] };
  beforeAll(() => {
    const db = engine.db;
    db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:p', 'group', 'P')`);
    const msg = (author: string, at: number, body: string) =>
      db.run(`INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, sources) VALUES (?, 'group:p', ?, ?, 'text', ?, ?, 1)`, [
        `group:p|${author}|${at}`,
        author,
        at,
        body,
        body.length,
      ]);
    // Saturday 7 March 2026, 5 messages each (the fewest an award counts here). Ann: up early, short messages,
    // three "steak"s. Bob: up late, one long message, "!!!", emoji, and a link full of "!" and "steak".
    const d = (h: number, m = 0) => Date.UTC(2026, 2, 7, h, m);
    msg('a', d(5), 'steak');
    msg('a', d(6), 'ok');
    msg('a', d(12), 'Steak again, the steak was good');
    msg('a', d(13), 'yes');
    msg('a', d(18), 'sure thing pal');
    msg('b', d(1), 'cannot sleep');
    msg('b', d(14), 'Honestly this is the best day of my whole entire life so far!!!');
    msg('b', d(15), 'look at this https://example.com/!!steak');
    msg('b', d(16), 'great 🎉🎉');
    msg('b', d(23), 'night');
    for (const [target, reactor, emoji] of [
      [`group:p|a|${d(5)}`, 'b', '❤️'],
      [`group:p|b|${d(14)}`, 'a', '👍'],
      [`group:p|b|${d(14)}`, 'b', '❤️'],
    ])
      db.run(`INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, ?, ?, ?)`, [target, reactor, emoji, d(17)]);
  });
  const scores = (rules: PointRule[]) => {
    const aw = computeAnalytics(engine.db, pf, { customAwards: [{ id: 'p', title: 'Pointy', type: 'points', rules }] }).awards['custom:p'];
    return aw && { winner: aw.winner, count: aw.count, suffix: aw.suffix };
  };

  it('ranks by points per 100 messages', () => {
    expect(scores([{ points: 2, words: ['steak'] }])).toEqual({ winner: 'Ann', count: 120, suffix: 'points per 100 messages' });
  });
  it('counts overlapping words once, as the longest', () => {
    expect(scores([{ points: 1, words: ['steak', 'the steak', 'steak again'] }])).toMatchObject({ winner: 'Ann', count: 60 });
  });
  it('ignores links', () => {
    expect(scores([{ points: 1, marks: ['!'] }])).toMatchObject({ winner: 'Bob', count: 60 });
  });
  it('counts hours, wrapping past midnight, and the weekend', () => {
    expect(scores([{ points: 1, hours: [4, 7] }])).toMatchObject({ winner: 'Ann', count: 40 });
    expect(scores([{ points: 1, hours: [22, 2] }])).toMatchObject({ winner: 'Bob', count: 40 });
    expect(scores([{ points: 1, weekend: true }])).toMatchObject({ count: 100 });
  });
  it('counts short and long messages, and typed emoji', () => {
    expect(scores([{ points: 1, maxWords: 1 }])).toMatchObject({ winner: 'Ann', count: 60 });
    expect(scores([{ points: 1, minWords: 10 }])).toMatchObject({ winner: 'Bob', count: 20 });
    expect(scores([{ points: 1, emoji: true }])).toMatchObject({ winner: 'Bob', count: 40 });
  });
  it('counts reactions to other people only', () => {
    expect(scores([{ points: 4, reactionsGiven: ['❤️'] }])).toMatchObject({ winner: 'Bob', count: 80 });
    expect(scores([{ points: 4, reactionsReceived: ['❤️'] }])).toMatchObject({ winner: 'Ann', count: 80 });
  });
  it('adds rules together, and negative points can cancel them out', () => {
    expect(scores([{ points: 2, words: ['steak'] }, { points: 1, marks: ['!'] }])).toMatchObject({ winner: 'Ann', count: 120 });
    expect(scores([{ points: 1, words: ['steak'] }, { points: -1, maxWords: 1 }])).toBeUndefined();
  });
});

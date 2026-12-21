import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics } from './metrics';
import { loadSql } from './testing/signalDb';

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

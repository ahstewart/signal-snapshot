import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics, RANKING_MIN_MESSAGES } from './metrics';
import { loadSql } from './testing/signalDb';

/** Reaction rankings: raw rates, only for people with at least RANKING_MIN_MESSAGES messages. */
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g'] };

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['l', 'Lou'], ['r', 'Rex']]) db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [id, name]);
  db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:g', 'group', 'G')`);
  let t = Date.UTC(2026, 2, 1);
  const msg = (author: string) => {
    t += 60_000;
    const id = `group:g|${author}|${t}`;
    db.run(`INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, sources) VALUES (?, 'group:g', ?, ?, 'text', 'x', 1, 1)`, [id, author, t]);
    return id;
  };
  const react = (messageId: string, who: string, emoji: string) => {
    t += 1000;
    db.run('INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, ?, ?, ?)', [messageId, who, emoji, t]);
  };

  // Ann: 400 messages; 120 get a heart from Rex, 100 get a laugh from Bob.
  const ann = Array.from({ length: 400 }, () => msg('a'));
  ann.slice(0, 120).forEach((m) => react(m, 'r', '❤️'));
  ann.slice(0, 100).forEach((m) => react(m, 'b', '😂'));
  // Bob: exactly the minimum; 20 hearts (a higher rate than Ann's) and one message that three people laughed at.
  const bob = Array.from({ length: RANKING_MIN_MESSAGES }, () => msg('b'));
  bob.slice(0, 20).forEach((m) => react(m, 'r', '❤️'));
  for (const who of ['a', 'l', 'r']) react(bob[30], who, '😂');
  // Lou the lurker: one message short of the minimum, every message hearted.
  const lou = Array.from({ length: RANKING_MIN_MESSAGES - 1 }, () => msg('l'));
  lou.forEach((m) => react(m, 'r', '❤️'));
  // Rex: 100 messages; hearts his own message (never counts) and hands out eggplants to Ann.
  const rex = Array.from({ length: 100 }, () => msg('r'));
  react(rex[0], 'r', '❤️');
  ann.slice(200, 210).forEach((m) => react(m, 'r', '🍆'));
});

describe('reaction rankings', () => {
  const data = () => computeAnalytics(engine.db, filters);

  it('ranks by reactions per message sent, leaving out people under the minimum', () => {
    const loved = data().mostLovedUsers;
    expect(loved.map((u) => [u.name, u.totalReacts, u.rankRate])).toEqual([
      ['Bob', 20, 0.4],
      ['Ann', 120, 0.3],
    ]);
    expect(loved[0].score).toBe(0.4);
  });

  it('ranks Funniest by laughs per laughed-at message', () => {
    const funny = data().funniestUsers;
    expect(funny.map((u) => [u.name, u.totalReacts, u.rankRate])).toEqual([
      ['Bob', 3, 3],
      ['Ann', 100, 1],
    ]);
    expect(funny[1].rawRate).toBe(0.25);
  });

  it('ranks Most randy by eggplants given to others per message sent', () => {
    expect(data().mostRandyUsers.map((u) => [u.name, u.rankRate])).toEqual([['Rex', 0.1]]);
  });
});

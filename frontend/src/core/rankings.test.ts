import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics } from './metrics';
import { loadSql } from './testing/signalDb';

/**
 * Reaction rankings. Funniest, Most loved and Most shocking: the average on messages that got at least one.
 * The rest: rate × log10(messages + 1), so regulars weigh a little more than lurkers.
 */
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g'] };

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['d', 'Dee'], ['l', 'Lou'], ['r', 'Rex']]) db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [id, name]);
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

  // Ann: 999 messages, 250 hearted and thumbed down (25%). Lou: 9 messages, 3 of each (33%).
  const ann = Array.from({ length: 999 }, () => msg('a'));
  ann.slice(0, 250).forEach((m) => (react(m, 'r', '❤️'), react(m, 'd', '👎')));
  const lou = Array.from({ length: 9 }, () => msg('l'));
  lou.slice(0, 3).forEach((m) => (react(m, 'r', '❤️'), react(m, 'd', '👎')));
  // Bob: 99 messages, 60 of each (61%): a high rate beats a regular's lower one.
  const bob = Array.from({ length: 99 }, () => msg('b'));
  bob.slice(0, 60).forEach((m) => (react(m, 'r', '❤️'), react(m, 'd', '👎')));
  // One of Bob's messages got a second heart, from Dee.
  react(bob[70], 'd', '❤️');
  react(bob[70], 'a', '❤️');
  // Laughs: one of Lou's messages got three; Ann's first 100 got one each.
  for (const who of ['a', 'b', 'r']) react(lou[5], who, '😂');
  ann.slice(300, 400).forEach((m) => react(m, 'b', '😂'));
  // Rex: hearts his own message (never counts) and gives Ann 10 eggplants.
  const rex = Array.from({ length: 9 }, () => msg('r'));
  react(rex[0], 'r', '❤️');
  react(rex[1], 'r', '🍆');
  ann.slice(500, 510).forEach((m) => react(m, 'r', '🍆'));
});

describe('reaction rankings', () => {
  const data = () => computeAnalytics(engine.db, filters);

  it('weighs the rate by log10(messages + 1)', () => {
    const disliked = data().mostDislikedUsers;
    expect(disliked.map((u) => u.name)).toEqual(['Bob', 'Ann', 'Lou']);
    const ann = disliked[1];
    expect(ann.rate).toBeCloseTo(250 / 999);
    expect(ann.score).toBeCloseTo((250 / 999) * 3);
    // Lou's rate is higher than Ann's, but 9 messages weigh a third of 999.
    expect(disliked[2].rate).toBeGreaterThan(ann.rate);
    expect(disliked[2].score).toBeCloseTo((3 / 9) * 1);
  });

  it('ranks Funniest by laughs per laughed-at message', () => {
    const funny = data().funniestUsers;
    expect(funny.map((u) => [u.name, u.rate, u.totalReacts])).toEqual([
      ['Lou', 3, 3],
      ['Ann', 1, 100],
    ]);
    expect(funny[0].rawRate).toBeCloseTo(3 / 9);
  });

  it('ranks Most loved by hearts per hearted message, ties to the bigger total', () => {
    const loved = data().mostLovedUsers;
    expect(loved.map((u) => u.name)).toEqual(['Bob', 'Ann', 'Lou']);
    // Bob: 62 hearts on 61 messages. Ann and Lou: one each, so Ann's 250 beat Lou's 3.
    expect(loved[0].rate).toBeCloseTo(62 / 61);
    expect(loved[1].rate).toBe(1);
  });

  it('counts eggplants given to other people only', () => {
    const randy = data().mostRandyUsers;
    expect(randy.map((u) => [u.name, u.totalReacts])).toEqual([['Rex', 10]]);
    expect(randy[0].score).toBeCloseTo((10 / 9) * 1);
  });
});

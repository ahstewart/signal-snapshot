import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics, RANKING_PRIOR_LAUGHED_MESSAGES, RANKING_PRIOR_MESSAGES, shrunkRate } from './metrics';
import { loadSql } from './testing/signalDb';

/** The reaction rankings pull small samples toward the group average. */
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

  // Ann: 400 messages, 120 of them get one heart from Rex, and 100 get a laugh from Bob.
  const ann = Array.from({ length: 400 }, () => msg('a'));
  ann.slice(0, 120).forEach((m) => react(m, 'r', '❤️'));
  ann.slice(0, 100).forEach((m) => react(m, 'b', '😂'));
  // Bob: 200 messages, no hearts.
  Array.from({ length: 200 }, () => msg('b'));
  // Lou the lurker: 4 messages, 3 hearts (a 75% hit rate) and one message laughed at by three people.
  const lou = Array.from({ length: 4 }, () => msg('l'));
  lou.slice(0, 3).forEach((m) => react(m, 'r', '❤️'));
  for (const who of ['a', 'b', 'r']) react(lou[3], who, '😂');
  // Rex: 100 messages; he hearts his own message, which never counts.
  const rex = Array.from({ length: 100 }, () => msg('r'));
  react(rex[0], 'r', '❤️');
});

describe('reaction rankings', () => {
  const data = () => computeAnalytics(engine.db, filters);

  it('pulls a lucky lurker toward the group average', () => {
    const loved = data().mostLovedUsers;
    expect(loved.map((u) => u.name)).toEqual(['Ann', 'Lou']);
    const mean = 123 / 704;
    expect(loved[0].adjustedRate).toBeCloseTo(shrunkRate(120, 400, mean, RANKING_PRIOR_MESSAGES));
    expect(loved[1].adjustedRate).toBeCloseTo(shrunkRate(3, 4, mean, RANKING_PRIOR_MESSAGES));
    expect(loved[1].rate).toBe(0.75); // the raw rate is still higher than Ann's
    expect(loved[0].score).toBe(loved[0].adjustedRate);
  });

  it('ranks Funniest by laughs per laughed-at message, pulled the same way', () => {
    const funny = data().funniestUsers;
    // Lou's one message got 3 laughs, Ann's 100 laughed-at messages got 1 each; the group average is 103 / 101.
    const mean = 103 / 101;
    const lou = funny.find((u) => u.name === 'Lou')!;
    const ann = funny.find((u) => u.name === 'Ann')!;
    expect(lou.adjustedRate).toBeCloseTo(shrunkRate(3, 1, mean, RANKING_PRIOR_LAUGHED_MESSAGES));
    expect(ann.adjustedRate).toBeCloseTo(shrunkRate(100, 100, mean, RANKING_PRIOR_LAUGHED_MESSAGES));
    expect(funny[0].name).toBe('Lou'); // three people laughing at one message still beats one laugh every time
    expect(ann.rawRate).toBe(0.25);
  });

  it('counts eggplants given to other people only', () => {
    expect(data().mostRandyUsers).toEqual([]);
  });
});

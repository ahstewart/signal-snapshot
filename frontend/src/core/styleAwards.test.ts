import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics } from './metrics';
import { loadSql } from './testing/signalDb';

/** Least punctuation and fewest capitals, measured per letter typed. */
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g'] };

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['c', 'Cat'], ['l', 'Lou']]) db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [id, name]);
  db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:g', 'group', 'G')`);
  let t = Date.UTC(2026, 2, 1);
  const say = (author: string, body: string, times: number) => {
    for (let i = 0; i < times; i++) {
      t += 60_000;
      db.run(`INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, sources) VALUES (?, 'group:g', ?, ?, 'text', ?, ?, 1)`, [
        `group:g|${author}|${t}`,
        author,
        t,
        body,
        body.length,
      ]);
    }
  };
  // Ann writes properly. Bob drops the punctuation but keeps capitals (and his links don't count).
  // Cat punctuates but never capitalises. Lou is the least punctuated of all, but typed too little.
  say('a', "Hi, I'm here. Are you coming tonight?", 10);
  say('b', 'Okay See You There Tomorrow Then https://example.com/a.b?c=d', 10);
  say('c', "ok, i'll be there soon. bring snacks!", 10);
  say('l', 'yes', 10);
});

describe('writing style awards', () => {
  const awards = () => computeAnalytics(engine.db, filters).awards;

  it('finds who uses the least punctuation for how much they type', () => {
    expect(awards().no_punctuation).toMatchObject({ winner: 'Bob', count: 0, title: 'Aprostrophe? Never Met Her', suffix: 'punctuation marks per 100 letters' });
  });
  it('finds who uses the fewest capital letters', () => {
    expect(awards().low_talker).toMatchObject({ winner: 'Cat', count: 0, title: 'Low Talker', suffix: '% of letters were capitals' });
  });
});

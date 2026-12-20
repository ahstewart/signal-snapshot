import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { computeAnalytics } from './metrics';
import { buildSnapshot } from './snapshot/build';
import { loadSql } from './testing/signalDb';

/** Pair awards, single-message records and writing habits, on hand-built canonical rows. */
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g'] };
const DAY = 86_400_000;

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['c', 'Cat'], ['d', 'Dee']]) db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [id, name]);
  db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:g', 'group', 'G')`);
  let t = Date.UTC(2026, 2, 2, 12); // a Monday
  const msg = (author: string, body: string, opts: { at?: number; quote?: [string, number] } = {}) => {
    const at = opts.at ?? (t += 60_000);
    const id = `group:g|${author}|${at}`;
    db.run(
      `INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, quote_author_id, quote_sent_at, sources)
       VALUES (?, 'group:g', ?, ?, 'text', ?, ?, ?, ?, 1)`,
      [id, author, at, body, [...body].length, opts.quote?.[0] ?? null, opts.quote?.[1] ?? null],
    );
    return { id, at };
  };
  const react = (m: { id: string; at: number }, who: string) =>
    db.run(`INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, ?, '❤️', ?)`, [m.id, who, m.at + 1000]);

  const first = msg('a', 'kick-off');
  const ann = Array.from({ length: 8 }, () => msg('a', 'ok'));
  const bob = Array.from({ length: 6 }, () => msg('b', 'sure 🎉🎉'));
  const cat = Array.from({ length: 3 }, () => msg('c', 'yo'));
  // Cat is Ann's biggest fan (8 one-way); Ann and Bob react to each other (6 + 5).
  ann.forEach((m) => react(m, 'c'));
  bob.forEach((m) => react(m, 'a'));
  ann.slice(0, 5).forEach((m) => react(m, 'b'));
  // Main character: Cat's message gets three reactions (everyone else's messages get at most two).
  react(cat[0], 'a');
  react(cat[0], 'b');
  react(cat[0], 'd');
  msg('b', 'x'.repeat(500)); // the essay
  msg('c', 'HAHAHAHAHAHA'); // 12-letter laugh
  msg('a', 'hahaha'); // too short to count
  msg('a', 'teh plan');
  msg('a', '*the');
  msg('b', 'agreed', { quote: ['a', first.at] }); // a reply, but recent
  msg('c', 'about that', { quote: ['a', first.at], at: first.at + 9 * DAY }); // necro (also a Tuesday)
  msg('c', 'weekend!', { at: first.at + 5 * DAY }); // Saturday
});

describe('record and pair awards', () => {
  const awards = () => computeAnalytics(engine.db, filters).awards;
  const w = (key: string) => {
    const a = awards()[key];
    return a ? [a.winner, a.count] : null;
  };

  it('finds pairs', () => {
    expect(w('biggest_fan')).toEqual(['Cat', 8]);
    expect(awards().biggest_fan.suffix).toBe("reactions to Ann's messages");
    expect(w('mutual_admiration')).toEqual(['Ann & Bob', 11]);
  });
  it('finds single-message records', () => {
    expect(w('main_character')).toEqual(['Cat', 3]);
    expect(w('essayist')).toEqual(['Bob', 500]);
    expect(w('longest_laugh')).toEqual(['Cat', 12]);
  });
  it('reads replies and writing habits', () => {
    expect(w('reply_guy')).toEqual(['Bob', 1]); // Bob and Cat tie on 1; ties go alphabetically
    expect(w('weekend_warrior')).toEqual(['Cat', 16.7]); // 1 of 6
  });
  it('counts emojis typed, typo fixes, necro-replies and weekends', () => {
    expect(w('hieroglyphics')).toEqual(['Bob', 12]);
    expect(w('typo_patrol')).toEqual(['Ann', 1]);
    expect(w('necromancer')).toEqual(['Cat', 1]);
  });
  it('maps both pair winners to pseudonymous ids in a snapshot', () => {
    const { bundle } = buildSnapshot(engine.db, { filters, title: 'x' });
    const ids = Object.fromEntries(bundle.people.map((p) => [p.name, p.id]));
    expect(bundle.analytics.awards.mutual_admiration).toMatchObject({ winnerId: ids.Ann, coWinnerId: ids.Bob });
    expect(bundle.analytics.awards.biggest_fan).toMatchObject({ winnerId: ids.Cat, coWinnerId: ids.Ann });
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from '../engine';
import { loadSql, SignalDbBuilder } from '../testing/signalDb';
import { signatureWords, tokenize } from '../words';
import { buildSnapshot } from './build';

const t0 = Date.UTC(2026, 5, 1, 12);
const MIN = 60_000;
let engine: Engine;
const filters = { timeZone: 'UTC', conversationIds: ['group:g'] };

beforeAll(async () => {
  const SQL = await loadSql();
  const b = new SignalDbBuilder(SQL);
  const me = b.person('Me', '11111111-1111-4111-8111-111111111111');
  const ann = b.person('Ann', '22222222-2222-4222-8222-222222222222');
  const bob = b.person('Bob', '33333333-3333-4333-8333-333333333333');
  const g = b.group('G', [me, ann, bob], 'g');
  let t = t0;
  // Ann and Bob ping-pong about pickleball; Me chimes in once about tacos, then much later.
  for (let i = 0; i < 6; i++) {
    b.message(g, ann, (t += MIN), { body: 'pickleball tonight? https://example.com/court' });
    b.message(g, bob, (t += MIN), { body: 'Pickleball! the courts are free' });
  }
  b.message(g, me, (t += MIN), { outgoing: true, body: 'tacos tacos tacos after?' });
  b.message(g, ann, (t += 60 * MIN), { body: 'the end' }); // over 10 min later: not a reply
  engine = new Engine(SQL);
  engine.importSignalDesktopDb(b.bytes(), 'test');
});

describe('snapshot extras', () => {
  it('counts replies within 10 minutes between different people', () => {
    const { bundle } = buildSnapshot(engine.db, { filters, title: 'x' });
    const name = (i: number) => bundle.people[i].name;
    const r = Object.fromEntries((bundle.cube.replies ?? []).map(([a, b, n]) => [`${name(a)}>${name(b)}`, n]));
    expect(r).toEqual({ 'Bob>Ann': 6, 'Ann>Bob': 5, 'Me>Bob': 1 });
  });

  it('includes signature words only when opted in, minus excluded words', () => {
    expect(buildSnapshot(engine.db, { filters, title: 'x' }).bundle.words).toBeUndefined();
    const { bundle } = buildSnapshot(engine.db, { filters, title: 'x', includeSignatureWords: true });
    const byName = Object.fromEntries(bundle.people.map((p) => [p.name, (bundle.words?.[p.id] ?? []).map((w) => w.word)]));
    expect(byName.Me).toEqual(['tacos']);
    expect(byName.Ann).toContain('tonight');
    expect(JSON.stringify(bundle.words)).not.toContain('example');
    const excluded = buildSnapshot(engine.db, { filters, title: 'x', includeSignatureWords: true, excludedWords: ['Tacos'] }).bundle;
    expect(JSON.stringify(excluded.words)).not.toContain('tacos');
  });
});

describe('words', () => {
  it('tokenizes without URLs, numbers, stopwords or apostrophes', () => {
    expect(tokenize("Don't go to https://x.io/abc — it's 2026, Café time!! 42nd")).toEqual(['café', 'time', '42nd']);
  });

  it('prefers frequent, distinctive words', () => {
    const c = new Map([
      ['a', new Map([['shared', 50], ['mine', 10], ['rare', 3]])],
      ['b', new Map([['shared', 100], ['other', 26]])],
    ]);
    const top = signatureWords(c);
    // Equally common for both ("shared") is never a signature word; frequent beats rare.
    expect(top.get('a')![0].word).toBe('mine');
    expect(top.get('a')!.map((w) => w.word)).not.toContain('shared');
    expect(top.get('b')!.map((w) => w.word)).toEqual(['other']);
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlJsStatic } from 'sql.js';
import { Engine } from '../engine';
import { loadSql, SignalDbBuilder } from '../testing/signalDb';
import { buildSnapshot } from './build';
import { decodeSnapshotFile, decryptSnapshot, encodeSnapshotFile, encryptSnapshot, fromBase64Url, newSnapshotId, SnapshotFormatError, toBase64Url } from './codec';

const day = (y: number, m: number, d: number, h = 12) => Date.UTC(y, m - 1, d, h);
const ACI = {
  me: '11111111-1111-4111-8111-111111111111',
  ann: '22222222-2222-4222-8222-222222222222',
  bob: '33333333-3333-4333-8333-333333333333',
  out: '44444444-4444-4444-8444-444444444444',
};

let SQL: SqlJsStatic;
let engine: Engine;
const GROUP = 'group:the-group';
const filters = { timeZone: 'UTC', conversationIds: [GROUP], startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2027, 0, 1) - 1 };

beforeAll(async () => {
  SQL = await loadSql();
  const b = new SignalDbBuilder(SQL);
  const me = b.person('Me', ACI.me);
  const ann = b.person('Ann', ACI.ann);
  const bob = b.person('Bob', ACI.bob);
  const outsider = b.person('Outsider', ACI.out);
  const g = b.group('The Group', [me, ann, bob], 'the-group');
  const m1 = b.message(g, ann, day(2026, 3, 1, 9), { body: 'secret plans for friday' });
  b.reaction(m1, g, bob, '😂', day(2026, 3, 1, 10));
  b.reaction(m1, g, me, '😂', day(2026, 3, 1, 11));
  b.message(g, ann, day(2026, 3, 2), { body: 'second' });
  const m3 = b.message(g, me, day(2026, 4, 1), { outgoing: true, body: 'hello all' });
  b.reaction(m3, g, ann, '❤️', day(2026, 4, 1, 13));
  b.message(g, bob, day(2025, 12, 31), { body: 'last year, out of range' });
  // A different chat that must not leak into the snapshot.
  b.message(outsider.convoId, outsider, day(2026, 5, 1), { body: 'private dm' });
  engine = new Engine(SQL);
  engine.importSignalDesktopDb(b.bytes(), 'test');
});

describe('buildSnapshot', () => {
  it('counts a person with their own time zone in it, keyed by pseudonymous id', () => {
    const own = { ...filters, personTimeZones: { [ACI.ann]: 'America/New_York', [ACI.me]: 'UTC' } };
    const { bundle } = buildSnapshot(engine.db, { filters: own, title: 't' });
    // Ann's 09:00 UTC message on Sunday 1 March is 04:00 in New York (UTC-5 before DST).
    expect(bundle.cube.hourWeekday.p1[4]).toBe(1);
    expect(bundle.cube.hourWeekday.p1[9]).toBe(0);
    expect(bundle.analytics.message_counts.by_hour['04']).toBe(1);
    // Only real differences from the Wrapped's zone are kept.
    expect(bundle.meta.personTimeZones).toEqual({ p1: 'America/New_York' });
    expect(JSON.stringify(bundle)).not.toContain(ACI.ann);

    const plain = buildSnapshot(engine.db, { filters, title: 't' }).bundle;
    expect(plain.cube.hourWeekday.p1[9]).toBe(1);
    expect(plain.meta.personTimeZones).toBeUndefined();
  });

  it('contains aggregates with pseudonymous ids only', () => {
    const { bundle, realIdByPersonId } = buildSnapshot(engine.db, { filters, title: 'Wrapped 2026' });
    expect(bundle.people.map((p) => [p.id, p.name, p.messages])).toEqual([
      ['p1', 'Ann', 2],
      ['p2', 'Me', 1],
      ['p3', 'Bob', 0],
    ]);
    expect(realIdByPersonId.p1).toBe(ACI.ann);
    expect(bundle.analytics.kpis.total_messages).toBe(3);
    expect(bundle.meta.conversations).toEqual([{ id: 'c1', name: 'The Group', memberCount: 3 }]);

    const json = JSON.stringify(bundle);
    for (const aci of Object.values(ACI)) expect(json).not.toContain(aci);
    expect(json).not.toContain('the-group');
    expect(json).not.toContain('Outsider');
    expect(json).not.toContain('private dm');
    expect(json).not.toContain('secret plans'); // quotes are opt-in
    expect(json).not.toContain('last year, out of range');
  });

  it('builds a consistent explore cube', () => {
    const { bundle } = buildSnapshot(engine.db, { filters, title: 't' });
    const total = bundle.cube.messagesByPersonDay.reduce((a, [, , n]) => a + n, 0);
    expect(total).toBe(3);
    expect(bundle.cube.days).toEqual(['2026-03-01', '2026-03-02', '2026-04-01']);
    expect(bundle.cube.hourWeekday.p1.reduce((a, b) => a + b, 0)).toBe(2);
    expect(bundle.cube.hourWeekday.p1[0 * 24 + 9]).toBe(1); // 2026-03-01 is a Sunday, 09:00 UTC
    expect(bundle.cube.reactions).toContainEqual([2, 0, 1]); // Bob -> Ann
    expect(bundle.cube.topEmojiReceived.p1).toEqual([{ emoji: '😂', count: 2 }]);
  });

  it('applies name overrides everywhere and rolls them back afterwards', () => {
    const { bundle } = buildSnapshot(engine.db, { filters, title: 't', nameOverrides: { [ACI.ann]: 'Annie' } });
    const json = JSON.stringify(bundle);
    expect(json).toContain('Annie');
    expect(json).not.toMatch(/"Ann"/);
    expect(bundle.analytics.awards.most_messages_sent).toMatchObject({ winner: 'Annie', winnerId: 'p1' });
    expect(engine.users({ timeZone: 'UTC' }).map((u) => u.name)).toContain('Ann'); // not persisted
  });

  it('includes quotes, blurbs and custom awards only when asked', () => {
    const { bundle } = buildSnapshot(engine.db, {
      filters,
      title: 't',
      includePopularMessages: true,
      excludedPopularMessages: [ACI.me],
      blurbs: { [ACI.ann]: 'Ann is the funniest.', [ACI.out]: 'not in this snapshot' },
      customAwards: [{ id: 'plans', title: 'The Planner', type: 'keyword', keywords: ['plans'] }],
      disabledAwards: ['quiet_guy'],
    });
    expect(bundle.individual.p1.mostPopularMessage?.text).toBe('secret plans for friday');
    expect(bundle.individual.p2.mostPopularMessage).toBeNull();
    expect(bundle.blurbs).toEqual({ p1: 'Ann is the funniest.' });
    expect(bundle.analytics.awards['custom:plans']).toMatchObject({ title: 'The Planner', winner: 'Ann', winnerId: 'p1' });
    expect(bundle.analytics.awards.quiet_guy).toBeUndefined();
  });

  it('leaves an excluded person out completely, then restores the data', () => {
    const opts = { filters, title: 'Wrapped 2026', includePopularMessages: true, blurbs: { [ACI.ann]: 'Ann blurb' }, excludedPeople: [ACI.ann] };
    const { bundle, realIdByPersonId } = buildSnapshot(engine.db, opts);
    // Bob's only 2026 activity was reacting to Ann, so he has nothing left in the period either.
    expect(bundle.people.map((p) => p.name)).toEqual(['Me']);
    expect(Object.values(realIdByPersonId)).not.toContain(ACI.ann);
    expect(bundle.analytics.kpis.total_messages).toBe(1);
    expect(bundle.analytics.reactions.total_reactions).toBe(0); // the only remaining message's reaction came from Ann
    expect(bundle.meta.conversations[0].memberCount).toBe(2);
    const json = JSON.stringify(bundle);
    for (const leak of ['Ann', 'secret plans', 'second']) expect(json).not.toContain(leak);

    // Nothing was actually deleted.
    expect(buildSnapshot(engine.db, { filters, title: 'x' }).bundle.analytics.kpis.total_messages).toBe(3);
    expect(engine.analytics(filters).awards.most_messages_sent?.winner).toBe('Ann');
  });

  it("drops quotes of an excluded person's messages, and the analytics preview honours exclusions", () => {
    const quoting = `${GROUP}|${ACI.bob}|${day(2026, 6, 1)}`;
    engine.db.run(
      `INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, quote_author_id, quote_sent_at, sources) VALUES (?, ?, ?, ?, 'text', 'replying', 8, ?, ?, 1)`,
      [quoting, GROUP, ACI.bob, day(2026, 6, 1), ACI.ann, day(2026, 3, 1, 9)],
    );
    try {
      expect(engine.analytics(filters).awards.most_quoted?.winner).toBe('Ann');
      const without = engine.analytics(filters, { excludedPeople: [ACI.ann] });
      expect(without.awards.most_quoted?.winner ?? null).toBeNull();
      expect(JSON.stringify(without)).not.toContain('Ann');
      expect(engine.analytics(filters).awards.most_quoted?.winner).toBe('Ann');
    } finally {
      engine.db.run('DELETE FROM message WHERE id = ?', [quoting]);
    }
  });

  it('requires at least one conversation', () => {
    expect(() => buildSnapshot(engine.db, { filters: { timeZone: 'UTC' }, title: 't' })).toThrow(/at least one conversation/);
  });
});

describe('snapshot codec', () => {
  it('round-trips through encryption and the plain file format', async () => {
    const { bundle } = buildSnapshot(engine.db, { filters, title: 'Round trip' });
    const { bytes, key } = await encryptSnapshot(bundle);
    expect(fromBase64Url(key)).toHaveLength(32);
    expect(new TextDecoder().decode(bytes)).not.toContain('Round trip');
    expect(await decryptSnapshot(bytes, key)).toEqual(bundle);
    expect(await decodeSnapshotFile(await encodeSnapshotFile(bundle))).toEqual(bundle);
  });

  it('rejects wrong keys, tampering and foreign files with clear errors', async () => {
    const { bundle } = buildSnapshot(engine.db, { filters, title: 't' });
    const { bytes, key } = await encryptSnapshot(bundle);
    const other = (await encryptSnapshot(bundle)).key;
    await expect(decryptSnapshot(bytes, other)).rejects.toThrow(/key doesn't match/);
    const tampered = bytes.slice();
    tampered[tampered.length - 1] ^= 1;
    await expect(decryptSnapshot(tampered, key)).rejects.toThrow(SnapshotFormatError);
    await expect(decryptSnapshot(bytes, key.slice(0, 10))).rejects.toThrow(/wrong length/);
    await expect(decodeSnapshotFile(bytes)).rejects.toThrow(/encrypted/);
    await expect(decodeSnapshotFile(new TextEncoder().encode('hello'))).rejects.toThrow(/not a Signal Snapshot/);
  });

  it('makes URL-safe ids and keys', () => {
    const id = newSnapshotId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const bytes = new Uint8Array([251, 255, 0, 62, 63]);
    expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
  });
});

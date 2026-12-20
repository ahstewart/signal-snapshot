import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlJsStatic } from 'sql.js';
import { Engine } from './engine';
import { all } from './sql';
import { JsonExportBuilder, uuidToB64 } from './testing/jsonExport';
import { loadSql } from './testing/signalDb';

/** Group/profile events from the JSON export: imported as who/when only, merged across sources, awarded. */
const ACI = {
  me: '11111111-1111-4111-8111-111111111111',
  ann: '22222222-2222-4222-8222-222222222222',
  bob: '33333333-3333-4333-8333-333333333333',
};
const t0 = Date.UTC(2026, 5, 1, 12);
const UTC = { timeZone: 'UTC' };
let SQL: SqlJsStatic;

beforeAll(async () => {
  SQL = await loadSql();
});

function exportWithEvents() {
  const b = new JsonExportBuilder(ACI.me);
  const ann = b.contact(ACI.ann, 'Ann');
  const bob = b.contact(ACI.bob, 'Bob');
  const g = b.group('G', [b.self, ann, bob]);
  b.message(g, ann, t0, { body: 'hi' });
  let t = t0;
  const update = (author: { recipientId: string }, updateMessage: object) =>
    b.raw({ chatId: g, authorId: author.recipientId, dateSent: String((t += 1000)), directionless: {}, updateMessage });
  const gc = (u: object) => ({ groupChange: { updates: [u] } });
  update(ann, { profileChange: { previousName: 'Secret Old Name', newName: 'Secret New Name' } });
  update(bob, gc({ groupNameUpdate: { updaterAci: uuidToB64(ACI.bob), newGroupName: 'Secret Group Name' } }));
  update(ann, gc({ groupMemberLeftUpdate: { aci: uuidToB64(ACI.ann) } }));
  update(b.self, gc({ groupMemberAddedUpdate: { updaterAci: uuidToB64(ACI.me), newMemberAci: uuidToB64(ACI.ann) } }));
  update(ann, gc({ groupMemberLeftUpdate: { aci: uuidToB64(ACI.ann) } }));
  update(bob, gc({ groupMemberRemovedUpdate: { removerAci: uuidToB64(ACI.bob), removedAci: uuidToB64(ACI.ann) } }));
  update(bob, gc({ groupExpirationTimerUpdate: { updaterAci: uuidToB64(ACI.bob), expiresInMs: '604800000' } }));
  update(ann, { simpleUpdate: { type: 'IDENTITY_UPDATE' } });
  return b.lines();
}

describe('group and profile events', () => {
  it('imports who and when, never names or values', async () => {
    const engine = new Engine(SQL);
    await engine.importSignalJsonExport(exportWithEvents(), 'export');
    const kinds = all<{ kind: string; n: number }>(engine.db, 'SELECT kind, COUNT(*) AS n FROM event GROUP BY kind ORDER BY kind');
    expect(kinds).toEqual([
      { kind: 'group_rename', n: 1 },
      { kind: 'member_added', n: 1 },
      { kind: 'member_left', n: 2 },
      { kind: 'member_removed', n: 1 },
      { kind: 'profile_change', n: 1 },
      { kind: 'timer_change', n: 1 },
    ]);
    const everything = JSON.stringify(['person', 'conversation', 'message', 'event'].map((t) => all(engine.db, `SELECT * FROM ${t}`)));
    expect(everything).not.toContain('Secret');
    expect(everything).not.toContain('604800000');
    expect(all(engine.db, 'SELECT COUNT(*) AS n FROM message')).toEqual([{ n: 1 }]); // events aren't messages
  });

  it('turns events into awards', async () => {
    const engine = new Engine(SQL);
    await engine.importSignalJsonExport(exportWithEvents(), 'export');
    const groups = engine.conversations(UTC).filter((c) => c.type === 'group').map((c) => c.id);
    const a = engine.analytics({ ...UTC, conversationIds: groups }).awards;
    const w = (k: string) => [a[k]?.winnerId, a[k]?.count];
    expect(w('identity_crisis')).toEqual([ACI.ann, 1]);
    expect(w('rebrander')).toEqual([ACI.bob, 1]);
    expect(w('rage_quitter')).toEqual([ACI.ann, 2]);
    expect(w('bouncer')).toEqual([ACI.bob, 1]);
    expect(w('recruiter')).toEqual([ACI.me, 1]);
    expect(w('timelord')).toEqual([ACI.bob, 1]);
    const before = engine.analytics({ ...UTC, conversationIds: groups, endMs: t0 + 1500 }).awards;
    expect(before.rage_quitter).toBeUndefined();
  });

  it('dedupes events when the same chat comes from two sources', async () => {
    const engine = new Engine(SQL);
    await engine.importSignalJsonExport(exportWithEvents(), 'desktop');
    const res = await engine.importSignalJsonExport(exportWithEvents(), 'phone');
    expect(engine.reconcile(res.sourceId).autoMerged).toHaveLength(1);
    expect(all(engine.db, 'SELECT COUNT(*) AS n, MIN(sources) AS s FROM event')).toEqual([{ n: 7, s: 2 ** 0 + 2 ** 1 }]);
    expect(all(engine.db, 'SELECT COUNT(DISTINCT conversation_id) AS n FROM event')).toEqual([{ n: 1 }]);
  });
});

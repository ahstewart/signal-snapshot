import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlJsStatic } from 'sql.js';
import { Engine } from './engine';
import { b64ToUuid, linesFromChunks, NotASignalExportError } from './importers/signalJsonExport';
import { all } from './sql';
import { JsonExportBuilder, uuidToB64 } from './testing/jsonExport';
import { loadSql, SignalDbBuilder } from './testing/signalDb';

const day = (y: number, m: number, d: number, h = 12) => Date.UTC(y, m - 1, d, h);
const UTC = { timeZone: 'UTC' };

const ACI = {
  me: '11111111-1111-4111-8111-111111111111',
  ann: '22222222-2222-4222-8222-222222222222',
  bob: '33333333-3333-4333-8333-333333333333',
  cat: '44444444-4444-4444-8444-444444444444',
};

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await loadSql();
});

function smallExport() {
  const b = new JsonExportBuilder(ACI.me);
  const ann = b.contact(ACI.ann, 'Ann', 'Lee', { system: 'Annie From Work' });
  const bob = b.contact(ACI.bob, 'Bob');
  const cat = b.contact(ACI.cat, 'Cat');
  const noAci = b.contact(null, 'Phone Only');
  const g = b.group('Test Group', [b.self, ann, bob, cat]);
  const d = b.direct(ann);

  b.message(g, b.self, day(2026, 6, 1), { body: 'happy new year', reactions: [{ from: ann, emoji: '❤️', at: day(2026, 6, 1, 13) }] });
  b.message(g, ann, day(2026, 6, 2), { body: '￼ hi', mentions: [b.self], quote: { author: b.self, sentAt: day(2026, 6, 1) } });
  b.message(g, bob, day(2026, 6, 3), { attachments: [{ contentType: 'audio/aac', flag: 'VOICE_MESSAGE', seconds: 7 }] });
  b.message(g, cat, day(2026, 6, 4), { attachments: [{ contentType: 'image/gif', flag: 'GIF' }, { contentType: 'image/jpeg' }] });
  b.message(g, cat, day(2026, 6, 5), { body: 'fixed typo', revisions: 2 });
  b.raw({ chatId: g, authorId: ann.recipientId, dateSent: String(day(2026, 6, 6)), incoming: {}, remoteDeletedMessage: {} });
  b.raw({ chatId: g, authorId: ann.recipientId, dateSent: String(day(2026, 6, 7)), directionless: {}, updateMessage: { groupChange: { updates: [] } } });
  b.message(d, ann, day(2026, 7, 1), { body: 'hey' });
  b.message(d, b.self, day(2026, 7, 1, 13), { body: 'hello', reactions: [{ from: ann, emoji: '👍', at: day(2026, 7, 2) }] });
  void noAci;
  return b;
}

describe('JSON export importer', () => {
  it('decodes base64 ACIs', () => {
    expect(b64ToUuid(uuidToB64(ACI.ann))).toBe(ACI.ann);
    expect(b64ToUuid('not base64!')).toBeNull();
    expect(b64ToUuid(btoa('short'))).toBeNull();
  });

  it('splits chunked text into lines', async () => {
    const out: string[] = [];
    for await (const l of linesFromChunks(['a\nb', 'c\n', 'd'])) out.push(l);
    expect(out).toEqual(['a', 'bc', 'd']);
  });

  it('rejects files that are not exports', async () => {
    const engine = new Engine(SQL);
    await expect(engine.importSignalJsonExport(['{"hello": 1}'], 'x')).rejects.toThrow(NotASignalExportError);
    await expect(engine.importSignalJsonExport(['nope'], 'x')).rejects.toThrow(NotASignalExportError);
    expect(engine.sources()).toEqual([]);
  });

  it('imports messages, reactions, mentions, attachments and edits', async () => {
    const engine = new Engine(SQL);
    const res = await engine.importSignalJsonExport(smallExport().lines(), 'export');
    expect(res.selfId).toBe(ACI.me); // inferred from group membership
    expect(res.messages).toBe(8); // update event skipped

    const people = all<{ id: string; display_name: string; is_self: number }>(engine.db, 'SELECT * FROM person ORDER BY display_name');
    // Profile names win over the exporter's address-book name; phone numbers are never stored.
    // The exporter is called by their own profile name (account frame), never "You".
    expect(people.map((p) => p.display_name)).toEqual(['Ann Lee', 'Bob', 'Cat', 'Robin Park']);
    expect(people.find((p) => p.is_self)?.display_name).toBe('Robin Park');
    expect(JSON.stringify(all(engine.db, 'SELECT * FROM person'))).not.toContain('1555');

    const kinds = all<{ kind: string; n: number }>(engine.db, 'SELECT kind, COUNT(*) AS n FROM message GROUP BY kind ORDER BY kind');
    expect(kinds).toEqual([
      { kind: 'deleted', n: 1 },
      { kind: 'media', n: 2 },
      { kind: 'text', n: 5 },
    ]);

    const a = engine.analytics({ ...UTC, conversationIds: engine.conversations(UTC).filter((c) => c.type === 'group').map((c) => c.id) });
    expect(a.kpis.total_messages).toBe(6);
    expect(a.kpis.total_members).toBe(4);
    expect(a.awards.most_voice_notes).toMatchObject({ winner: 'Bob', count: 0.1 } );
    expect(a.awards.most_gifs).toMatchObject({ winner: 'Cat', count: 1 });
    expect(a.awards.most_edits).toMatchObject({ winner: 'Cat', count: 1 });
    expect(a.awards.most_mentioned).toMatchObject({ winner: 'Robin Park', count: 1 });
    expect(a.awards.most_quoted).toMatchObject({ winner: 'Robin Park', count: 1 });
    expect(a.reactions.total_reactions).toBe(1);

    const direct = engine.directChatStats(`direct:${ACI.ann}`, UTC);
    expect(direct.totalMessages).toBe(2);
    expect(direct.participants.find((p) => p.name === 'Ann Lee')?.reactionsSent).toBe(1);
  });
});

/** Same group in a Desktop DB and in a JSON export. */
function desktopDb(range: [number, number]) {
  const b = new SignalDbBuilder(SQL);
  const me = b.person('Me', ACI.me);
  const ann = b.person('Ann Lee', ACI.ann);
  const bob = b.person('Bob', ACI.bob);
  const cat = b.person('Cat', ACI.cat);
  const g = b.group('Test Group', [me, ann, bob, cat], 'real-group-id');
  for (let d = range[0]; d <= range[1]; d++) {
    const id = b.message(g, d % 2 ? ann : me, day(2026, 5, d), { body: `day ${d}`, outgoing: d % 2 === 0 });
    b.reaction(id, g, bob, '😂', day(2026, 5, d, 14));
  }
  return b.bytes();
}

function jsonExport(range: [number, number], title = 'Test Group') {
  const b = new JsonExportBuilder(ACI.me);
  const ann = b.contact(ACI.ann, 'Ann', 'Lee');
  const bob = b.contact(ACI.bob, 'Bob');
  const cat = b.contact(ACI.cat, 'Cat');
  const g = b.group(title, [b.self, ann, bob, cat]);
  for (let d = range[0]; d <= range[1]; d++) {
    b.message(g, d % 2 ? ann : b.self, day(2026, 5, d), { body: `day ${d}`, reactions: [{ from: bob, emoji: '😂', at: day(2026, 5, d, 14) }] });
  }
  return b.lines();
}

describe('multi-source merge', () => {
  it('auto-merges groups that share messages and dedupes them', async () => {
    const engine = new Engine(SQL);
    engine.importSignalDesktopDb(desktopDb([1, 10]), 'desktop');
    const res = await engine.importSignalJsonExport(jsonExport([6, 20]), 'phone');
    const { autoMerged, suggestions } = engine.reconcile(res.sourceId);
    expect(autoMerged).toHaveLength(1);
    expect(autoMerged[0]).toMatchObject({ intoId: 'group:real-group-id', sharedMessages: 5, certain: true });
    expect(suggestions).toEqual([]);

    const groups = engine.conversations(UTC).filter((c) => c.type === 'group');
    expect(groups).toHaveLength(1);
    expect(groups[0].messageCount).toBe(20); // days 1–20, overlap 6–10 counted once
    expect(all(engine.db, 'SELECT 1 FROM reaction').length).toBe(20);
    const both = all<{ n: number }>(engine.db, 'SELECT COUNT(*) AS n FROM message WHERE sources = 3')[0].n;
    expect(both).toBe(5);
  });

  it('suggests (but does not apply) a merge for non-overlapping sources, then merges on request', async () => {
    const engine = new Engine(SQL);
    engine.importSignalDesktopDb(desktopDb([1, 10]), 'desktop');
    const res = await engine.importSignalJsonExport(jsonExport([11, 20]), 'phone');
    const { autoMerged, suggestions } = engine.reconcile(res.sourceId);
    expect(autoMerged).toEqual([]);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({ intoId: 'group:real-group-id', memberSimilarity: 1, sameTitle: true, certain: false });
    expect(engine.conversations(UTC).filter((c) => c.type === 'group')).toHaveLength(2);

    engine.mergeConversations(suggestions[0].fromId, suggestions[0].intoId);
    const groups = engine.conversations(UTC).filter((c) => c.type === 'group');
    expect(groups).toEqual([expect.objectContaining({ id: 'group:real-group-id', messageCount: 20, memberCount: 4 })]);
    expect(all(engine.db, 'SELECT 1 FROM reaction').length).toBe(20);
    expect(engine.analytics({ ...UTC, conversationIds: ['group:real-group-id'] }).awards.most_reactions_given).toMatchObject({ winner: 'Bob', count: 20 });
  });

  it('does not suggest unrelated groups', async () => {
    const engine = new Engine(SQL);
    engine.importSignalDesktopDb(desktopDb([1, 10]), 'desktop');
    const b = new JsonExportBuilder(ACI.me);
    const other = b.contact('55555555-5555-4555-8555-555555555555', 'Dan');
    const g = b.group('Different', [b.self, other]);
    b.message(g, other, day(2026, 8, 1), { body: 'x' });
    const res = await engine.importSignalJsonExport(b.lines(), 'other');
    expect(engine.reconcile(res.sourceId)).toEqual({ autoMerged: [], suggestions: [] });
  });

  it('names the exporter "Export owner" only when the export has no name, and a later source fixes it', async () => {
    const engine = new Engine(SQL);
    const nameless = new JsonExportBuilder(ACI.me, null);
    const ann = nameless.contact(ACI.ann, 'Ann');
    const g = nameless.group('G', [nameless.self, ann]);
    nameless.message(g, nameless.self, day(2026, 9, 1), { body: 'hi' });
    await engine.importSignalJsonExport(nameless.lines(), 'nameless');
    const selfName = () => all<{ n: string }>(engine.db, 'SELECT display_name AS n FROM person WHERE is_self = 1')[0].n;
    expect(selfName()).toBe('Export owner');

    const named = new JsonExportBuilder(ACI.me, { given: 'Robin' });
    const ann2 = named.contact(ACI.ann, 'Ann');
    named.message(named.group('G', [named.self, ann2]), named.self, day(2026, 10, 1), { body: 'hi again' });
    await engine.importSignalJsonExport(named.lines(), 'named');
    expect(selfName()).toBe('Robin');
  });

  it('keeps self consistent across sources and merges direct chats by ACI', async () => {
    const engine = new Engine(SQL);
    engine.importSignalDesktopDb(desktopDb([1, 2]), 'desktop');
    const b = new JsonExportBuilder(ACI.me);
    const ann = b.contact(ACI.ann, 'Ann', 'Lee');
    b.message(b.direct(ann), b.self, day(2026, 9, 1), { body: 'no groups in this export' });
    const res = await engine.importSignalJsonExport(b.lines(), 'dm-only');
    expect(res.selfId).toBe(ACI.me); // no groups to infer from: falls back to the known self
    expect(all<{ n: number }>(engine.db, 'SELECT COUNT(*) AS n FROM person WHERE is_self = 1')[0].n).toBe(1);
  });
});

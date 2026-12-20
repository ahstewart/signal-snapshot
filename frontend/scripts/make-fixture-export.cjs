#!/usr/bin/env node
/*
 * Generates a SYNTHETIC Signal "Export chat history" folder from the synthetic Desktop DB
 * (test-fixtures/synthetic-signal.sqlite, see make-fixture-db.cjs). Real data must never be used.
 *
 * Contents: every message of "Book Club (fixture)" plus "Synthetic Squad" messages from 2026-06-01 on,
 * so importing the DB and then this export exercises the overlap auto-merge.
 *
 * Usage: node scripts/make-fixture-export.cjs [db] [outDir]
 */
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const root = path.join(__dirname, '..');
const dbPath = process.argv[2] || path.join(root, 'test-fixtures', 'synthetic-signal.sqlite');
const outDir = process.argv[3] || path.join(root, 'test-fixtures', 'synthetic-export');
const SQUAD_FROM = Date.UTC(2026, 5, 1);

const b64 = (uuid) => Buffer.from(uuid.replace(/-/g, ''), 'hex').toString('base64');

(async () => {
  if (!fs.existsSync(dbPath)) throw new Error(`${dbPath} missing: run npm run fixture first`);
  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.readFileSync(dbPath));
  const rows = (sql, params = []) => {
    const st = db.prepare(sql);
    st.bind(params);
    const out = [];
    while (st.step()) out.push(st.getAsObject());
    st.free();
    return out;
  };

  const selfAci = rows(`SELECT sourceServiceId AS aci FROM messages WHERE type = 'outgoing' LIMIT 1`)[0].aci;
  const frames = [{ version: '1', backupTimeMs: String(Date.UTC(2026, 11, 20)) }, { account: { givenName: 'Fixture' } }];
  let next = 1;
  const recipientByAci = new Map();
  const recipientByConvo = new Map();
  const selfRid = String(next++);
  frames.push({ recipient: { id: selfRid, self: {} } });
  recipientByAci.set(selfAci, selfRid);

  for (const p of rows(`SELECT id, serviceId, profileName, profileFamilyName FROM conversations WHERE type = 'private'`)) {
    if (p.serviceId === selfAci) {
      recipientByConvo.set(p.id, selfRid);
      continue;
    }
    const rid = String(next++);
    frames.push({
      recipient: { id: rid, contact: { aci: b64(p.serviceId), profileGivenName: p.profileName, profileFamilyName: p.profileFamilyName, registered: {} } },
    });
    recipientByAci.set(p.serviceId, rid);
    recipientByConvo.set(p.id, rid);
  }

  const chatByConvo = new Map();
  const groups = rows(`SELECT id, name, members FROM conversations WHERE type = 'group'`);
  for (const g of groups) {
    const rid = String(next++);
    frames.push({
      recipient: {
        id: rid,
        group: { snapshot: { title: { title: g.name }, members: g.members.split(' ').map((aci) => ({ userId: b64(aci), role: 'DEFAULT' })) } },
      },
    });
    const cid = String(next++);
    frames.push({ chat: { id: cid, recipientId: rid } });
    chatByConvo.set(g.id, { cid, name: g.name });
  }

  const reactions = new Map();
  for (const r of rows(`SELECT messageId, fromId, emoji, timestamp FROM reactions`)) {
    if (!reactions.has(r.messageId)) reactions.set(r.messageId, []);
    reactions.get(r.messageId).push(r);
  }
  const mentions = new Map(rows(`SELECT messageId, mentionAci FROM mentions`).map((m) => [m.messageId, m.mentionAci]));

  let count = 0;
  for (const m of rows(`SELECT id, conversationId, sent_at, body, sourceServiceId, hasAttachments FROM messages ORDER BY sent_at`)) {
    const chat = chatByConvo.get(m.conversationId);
    if (!chat) continue;
    if (chat.name === 'Synthetic Squad' && m.sent_at < SQUAD_FROM) continue;
    const outgoing = m.sourceServiceId === selfAci;
    const mention = mentions.get(m.id);
    frames.push({
      chatItem: {
        chatId: chat.cid,
        authorId: recipientByAci.get(m.sourceServiceId),
        dateSent: String(m.sent_at),
        ...(outgoing ? { outgoing: { sendStatus: [] } } : { incoming: { dateReceived: String(m.sent_at + 500) } }),
        standardMessage: {
          text: { body: m.body, ...(mention ? { bodyRanges: [{ start: 0, length: 1, mentionAci: b64(mention) }] } : {}) },
          ...(m.hasAttachments ? { attachments: [{ pointer: { contentType: 'image/jpeg' } }] } : {}),
          ...(reactions.has(m.id)
            ? {
                reactions: reactions.get(m.id).map((r, i) => ({
                  authorId: recipientByConvo.get(r.fromId),
                  emoji: r.emoji,
                  sentTimestamp: String(r.timestamp),
                  sortOrder: String(i),
                })),
              }
            : {}),
        },
      },
    });
    count++;
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'main.jsonl'), frames.map((f) => JSON.stringify(f)).join('\n') + '\n');
  fs.writeFileSync(path.join(outDir, 'metadata.json'), JSON.stringify({ version: 1 }));
  fs.writeFileSync(path.join(outDir, 'expected.json'), JSON.stringify({ messages: count }));
  console.log(`Wrote ${outDir}: ${count} messages`);
})();

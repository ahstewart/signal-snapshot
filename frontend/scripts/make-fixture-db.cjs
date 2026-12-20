#!/usr/bin/env node
/*
 * Generates a SYNTHETIC plaintext Signal Desktop database for development and tests.
 * Real chat data must never be committed or used in tests (see CLAUDE.md).
 *
 * Table definitions come verbatim from schemas/signal_desktop_schema_2026.sql (Signal user_version 1910),
 * so the fixture tracks the real schema. Content is deterministic pseudo-random (seeded).
 *
 * Usage: node scripts/make-fixture-db.cjs [out.sqlite] [--seed N]
 */
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--')) || path.join(__dirname, '..', 'test-fixtures', 'synthetic-signal.sqlite');
const seedArg = args.indexOf('--seed');
let seed = seedArg >= 0 ? Number(args[seedArg + 1]) : 42;

// Mulberry32: tiny deterministic PRNG.
function rand() {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const PET_WORDS = ['pickleball', 'kombucha', 'spreadsheet', 'sourdough', 'bouldering', 'synthwave', 'crossword', 'espresso'];
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.floor(rand() * 16);
  return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});

function loadCreateStatements(tables) {
  const schemaPath = path.join(__dirname, '..', 'schemas', 'signal_desktop_schema_2026.sql');
  const text = fs.readFileSync(schemaPath, 'utf8').replace(/\r/g, '');
  // DB Browser TSV export: rows start with "<type>\t<name>\t<tbl_name>\t<sql...>" and sql may span lines.
  const rows = text.split(/\n(?=(?:table|index|trigger|view)\t)/);
  const stmts = {};
  for (const row of rows) {
    const [type, name, , ...rest] = row.split('\t');
    if (type === 'table' && tables.includes(name)) stmts[name] = rest.join('\t').trim();
  }
  for (const t of tables) if (!stmts[t]) throw new Error(`table ${t} not found in schema`);
  return stmts;
}

const PEOPLE = [
  ['Alex', 'Rivera'], ['Blair', 'Chen'], ['Casey', 'Okafor'], ['Devon', 'Lindqvist'],
  ['Emery', 'Nakamura'], ['Finley', 'Haddad'], ['Gray', 'Moreau'], ['Harper', 'Silva'],
];
const WORDS = ('lol that is wild did you see the game tonight pizza later who is in for friday ' +
  'happy birthday congrats nice honestly no way balls deep in work coffee run movie night ' +
  'hot take ok fine maybe tomorrow the dog ate my homework weekend plans hike beach').split(' ');
const EMOJI = ['❤️', '😂', '👍', '😮', '😢', '🙏', '🔥', '👎', '🍆', '🤣', '😍'];

(async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  const stmts = loadCreateStatements(['conversations', 'messages', 'reactions', 'mentions']);
  for (const sql of Object.values(stmts)) db.run(sql);

  // --- people (private conversations). Person 0 is "self". ---
  const people = PEOPLE.map(([given, family], i) => ({
    convoId: uuid(), aci: uuid(), given, family, isSelf: i === 0,
  }));
  const insConvo = db.prepare(`INSERT INTO conversations
    (id, json, active_at, type, members, name, profileName, profileFamilyName, profileFullName, e164, serviceId, groupId)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const now = Date.UTC(2026, 11, 15);
  for (const p of people) {
    insConvo.run([p.convoId, JSON.stringify({ messageCount: 0 }), now, 'private', null, null,
      p.given, p.family, `${p.given} ${p.family}`, null, p.aci, null]);
  }

  // --- groups ---
  const groups = [
    { id: uuid(), name: 'Synthetic Squad', members: people.slice(0, 7) },
    { id: uuid(), name: 'Book Club (fixture)', members: [people[0], people[2], people[4], people[7]] },
  ];
  for (const g of groups) {
    insConvo.run([g.id, JSON.stringify({ messageCount: 0 }), now, 'group',
      g.members.map((m) => m.aci).join(' '), g.name, null, null, null, null, null, `group-${g.id}`]);
  }
  insConvo.free();

  // --- messages, reactions, mentions ---
  const insMsg = db.prepare(`INSERT INTO messages
    (id, json, sent_at, conversationId, received_at, hasAttachments, type, body, sourceServiceId, timestamp, received_at_ms)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const insReact = db.prepare(`INSERT INTO reactions
    (conversationId, emoji, fromId, messageReceivedAt, targetAuthorAci, targetTimestamp, unread, messageId, timestamp)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const insMention = db.prepare(`INSERT INTO mentions (messageId, mentionAci, start, length) VALUES (?,?,?,?)`);

  const start = Date.UTC(2025, 9, 1);   // 2025-10-01
  const end = Date.UTC(2026, 11, 15);   // 2026-12-15
  let messageCount = 0;
  const counts = {};
  for (const g of groups) {
    const n = g.members.length > 4 ? 2500 : 600;
    const times = Array.from({ length: n }, () => start + Math.floor(rand() * (end - start))).sort((a, b) => a - b);
    // Skewed activity so awards have clear winners.
    const weights = g.members.map((_, i) => 1 / (i + 1));
    const totalW = weights.reduce((a, b) => a + b, 0);
    const pickAuthor = () => { let r = rand() * totalW; for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return g.members[i]; } return g.members[0]; };
    for (const sentAt of times) {
      const author = pickAuthor();
      const id = uuid();
      const len = 1 + Math.floor(rand() * 14);
      let body = Array.from({ length: len }, () => pick(WORDS)).join(' ');
      // Everyone has a pet word (for signature words). Deterministic, so the RNG sequence and every
      // other fixture number stay the same.
      if (len % 3 === 0) body += ` ${PET_WORDS[g.members.indexOf(author) % PET_WORDS.length]}`;
      const mention = rand() < 0.05 ? pick(g.members.filter((m) => m !== author)) : null;
      if (mention) body = `￼ ${body}`;
      const hasAttachments = rand() < 0.08 ? 1 : 0;
      insMsg.run([id, JSON.stringify({ body, sourceName: author.given }), sentAt, g.id, sentAt + 500,
        hasAttachments, author.isSelf ? 'outgoing' : 'incoming', body, author.aci, sentAt, sentAt + 500]);
      if (mention) insMention.run([id, mention.aci, 0, 1]);
      const reactors = g.members.filter((m) => m !== author && rand() < 0.12);
      for (const r of reactors) {
        const reactedAt = sentAt + Math.floor(rand() * 6 * 3600 * 1000);
        insReact.run([g.id, pick(EMOJI), r.convoId, sentAt + 500, author.aci, sentAt, 0, id, reactedAt]);
      }
      messageCount++;
      counts[g.id] = (counts[g.id] || 0) + 1;
    }
  }
  insMsg.free(); insReact.free(); insMention.free();
  for (const [id, c] of Object.entries(counts)) {
    db.run('UPDATE conversations SET json = ? WHERE id = ?', [JSON.stringify({ messageCount: c }), id]);
  }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(db.export()));
  console.log(`Wrote ${out}: ${people.length} people, ${groups.length} groups, ${messageCount} messages`);
})();

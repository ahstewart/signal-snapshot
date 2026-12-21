/**
 * Importer: plaintext (already decrypted) Signal Desktop SQLite database -> canonical schema.
 *
 * Reads ONLY these tables: conversations, messages, reactions, mentions, message_attachments (explicit,
 * non-key columns), edited_messages. Never touches key material (identityKeys, sessions, preKeys,
 * senderKeys, items, ...) and never reads phone numbers (e164).
 */
import { OWNER_FALLBACK_NAME, PLACEHOLDER_SQL, UNKNOWN_NAME } from './names';
import type { Database, SqlJsStatic } from 'sql.js';
import { messageId } from '../schema';
import { all, columnsOf, tableExists, transaction } from '../sql';
import type { ProgressCallback } from '../types';

const SQLITE_HEADER = 'SQLite format 3\u0000';

export class EncryptedDatabaseError extends Error {
  constructor() {
    super(
      'This database is encrypted. Signal Desktop databases use SQLCipher; decrypt it first ' +
        '(or use the official "Export chat history" JSON), then upload the plaintext file.',
    );
    this.name = 'EncryptedDatabaseError';
  }
}

export class NotASignalDatabaseError extends Error {
  constructor(detail: string) {
    super(`This doesn't look like a Signal Desktop database (${detail}).`);
    this.name = 'NotASignalDatabaseError';
  }
}

export function isPlaintextSqlite(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  for (let i = 0; i < 16; i++) if (bytes[i] !== SQLITE_HEADER.charCodeAt(i)) return false;
  return true;
}

const normAci = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  if (v.startsWith('PNI:')) return null; // phone-number identity, not a stable account id
  return v.toLowerCase();
};

export interface ImportResult {
  sourceId: number;
  messages: number;
  reactions: number;
  conversations: number;
  people: number;
  selfId: string | null;
  minSentAt: number | null;
  maxSentAt: number | null;
}

export function importSignalDesktopSqlite(
  SQL: SqlJsStatic,
  target: Database,
  bytes: Uint8Array,
  opts: { sourceId: number; label: string; onProgress?: ProgressCallback },
): ImportResult {
  if (!isPlaintextSqlite(bytes)) throw new EncryptedDatabaseError();
  const src = new SQL.Database(bytes);
  try {
    return transaction(target, () => run(src, target, opts));
  } finally {
    src.close();
  }
}

function run(
  src: Database,
  target: Database,
  { sourceId, label, onProgress }: { sourceId: number; label: string; onProgress?: ProgressCallback },
): ImportResult {
  const progress = (p: number, m: string) => onProgress?.(p, m);
  for (const t of ['messages', 'conversations']) {
    if (!tableExists(src, t)) throw new NotASignalDatabaseError(`no "${t}" table`);
  }
  const msgCols = columnsOf(src, 'messages');
  const convCols = columnsOf(src, 'conversations');
  for (const c of ['id', 'conversationId', 'type', 'body', 'sourceServiceId']) {
    if (!msgCols.has(c)) throw new NotASignalDatabaseError(`messages.${c} missing`);
  }
  const tsCol = msgCols.has('sent_at') ? 'sent_at' : msgCols.has('timestamp') ? 'timestamp' : 'received_at';
  const sourceBit = 2 ** sourceId;

  progress(5, 'Reading contacts…');

  // ---- people (private conversations) ----
  const nameExpr = [
    convCols.has('profileFullName') ? `NULLIF(TRIM(profileFullName), '')` : null,
    convCols.has('profileName')
      ? `NULLIF(TRIM(COALESCE(profileName, '') || ' ' || COALESCE(${convCols.has('profileFamilyName') ? 'profileFamilyName' : "''"}, '')), '')`
      : null,
    convCols.has('name') ? `NULLIF(TRIM(name), '')` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const privateRows = all<{ id: string; serviceId: string | null; displayName: string | null }>(
    src,
    `SELECT id, serviceId, COALESCE(${nameExpr}, NULL) AS displayName FROM conversations WHERE type = 'private'`,
  );
  const aciByConvoId = new Map<string, string>();
  const nameByAci = new Map<string, string>();
  for (const r of privateRows) {
    const aci = normAci(r.serviceId);
    if (!aci) continue;
    aciByConvoId.set(r.id, aci);
    if (r.displayName) nameByAci.set(aci, r.displayName);
  }

  // Self: the author of outgoing messages.
  const selfRow = all<{ aci: string }>(
    src,
    `SELECT sourceServiceId AS aci FROM messages WHERE type = 'outgoing' AND sourceServiceId IS NOT NULL
     GROUP BY sourceServiceId ORDER BY COUNT(*) DESC LIMIT 1`,
  )[0];
  const selfId = normAci(selfRow?.aci) ?? null;

  // ---- conversations ----
  const convRows = all<{ id: string; type: string; name: string | null; members: string | null; groupId: string | null }>(
    src,
    `SELECT id, type, ${convCols.has('name') ? 'name' : 'NULL'} AS name,
            ${convCols.has('members') ? 'members' : 'NULL'} AS members,
            ${convCols.has('groupId') ? 'groupId' : 'NULL'} AS groupId
     FROM conversations WHERE type IN ('private', 'group')`,
  );
  const canonicalConvo = new Map<string, { id: string; kind: 'group' | 'direct'; name: string; members: string[] }>();
  for (const c of convRows) {
    if (c.type === 'group') {
      const members = (c.members ?? '').split(/\s+/).map(normAci).filter((x): x is string => !!x);
      canonicalConvo.set(c.id, {
        id: `group:${c.groupId || c.id}`,
        kind: 'group',
        name: (c.name ?? '').trim() || 'Unnamed group',
        members,
      });
    } else {
      const aci = aciByConvoId.get(c.id);
      if (!aci) continue;
      canonicalConvo.set(c.id, {
        id: `direct:${aci}`,
        kind: 'direct',
        name: nameByAci.get(aci) ?? 'Unknown',
        members: selfId && selfId !== aci ? [selfId, aci] : [aci],
      });
    }
  }

  progress(15, 'Reading messages…');

  // ---- messages ----
  const storyFilter = [
    msgCols.has('isStory') ? 'COALESCE(isStory, 0) = 0' : null,
    msgCols.has('storyId') ? 'storyId IS NULL' : null,
  ]
    .filter(Boolean)
    .map((s) => ` AND ${s}`)
    .join('');
  const msgRows = all<{
    id: string;
    conversationId: string;
    author: string | null;
    type: string;
    sentAt: number;
    body: string | null;
    isErased: number | null;
    hasAttachments: number | null;
    quoteAuthor: string | null;
    quoteId: number | null;
    isSticker: number;
    isPoll: number;
  }>(
    src,
    `SELECT id, conversationId, sourceServiceId AS author, type, ${tsCol} AS sentAt, body,
            ${msgCols.has('isErased') ? 'isErased' : '0'} AS isErased,
            ${msgCols.has('hasAttachments') ? 'hasAttachments' : '0'} AS hasAttachments,
            json_extract(json, '$.quote.authorAci') AS quoteAuthor,
            json_extract(json, '$.quote.id') AS quoteId,
            json_extract(json, '$.sticker') IS NOT NULL AS isSticker,
            json_extract(json, '$.poll') IS NOT NULL AS isPoll
     FROM messages
     WHERE type IN ('incoming', 'outgoing') AND ${tsCol} IS NOT NULL${storyFilter}`,
  );

  // Attachments (explicit, non-key columns only).
  type Att = { count: number; media: number; gif: number; voice: number; voiceSec: number; sticker: boolean };
  const attByMsg = new Map<string, Att>();
  if (tableExists(src, 'message_attachments')) {
    const attRows = all<{ messageId: string; attachmentType: string; contentType: string; flags: number | null; duration: number | null }>(
      src,
      `SELECT messageId, attachmentType, contentType, flags, duration
       FROM message_attachments
       WHERE editHistoryIndex = -1 AND attachmentType IN ('attachment', 'sticker')`,
    );
    for (const a of attRows) {
      let e = attByMsg.get(a.messageId);
      if (!e) attByMsg.set(a.messageId, (e = { count: 0, media: 0, gif: 0, voice: 0, voiceSec: 0, sticker: false }));
      if (a.attachmentType === 'sticker') {
        e.sticker = true;
        continue;
      }
      e.count++;
      const ct = (a.contentType || '').toLowerCase();
      const flags = a.flags ?? 0;
      const isGif = (flags & 8) !== 0 || ct === 'image/gif';
      const isVoice = (flags & 1) !== 0;
      if (isVoice) {
        e.voice++;
        e.voiceSec += a.duration ?? 0;
      } else if (isGif) {
        e.gif++;
        e.media++;
      } else if (ct.startsWith('image/') || ct.startsWith('video/')) {
        e.media++;
      }
    }
  }

  const editedIds = new Set<string>();
  if (tableExists(src, 'edited_messages')) {
    for (const r of all<{ messageId: string }>(src, 'SELECT DISTINCT messageId FROM edited_messages')) {
      editedIds.add(r.messageId);
    }
  }

  const insPerson = target.prepare(
    `INSERT INTO person (id, display_name, is_self) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       display_name = CASE WHEN person.display_name IN ${PLACEHOLDER_SQL} AND excluded.display_name NOT IN ${PLACEHOLDER_SQL}
                           THEN excluded.display_name ELSE person.display_name END,
       is_self = MAX(person.is_self, excluded.is_self)`,
  );
  const insConvo = target.prepare(
    `INSERT INTO conversation (id, kind, name) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = CASE WHEN conversation.name IN ('Unknown', 'Unnamed group') THEN excluded.name ELSE conversation.name END`,
  );
  const insMember = target.prepare(`INSERT OR IGNORE INTO conversation_member (conversation_id, person_id) VALUES (?, ?)`);
  const insMsg = target.prepare(
    `INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, attachment_count,
                          media_count, gif_count, voice_count, voice_seconds, quote_author_id, quote_sent_at, edited, sources)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       sources = message.sources | excluded.sources,
       body = COALESCE(message.body, excluded.body),
       body_length = MAX(message.body_length, excluded.body_length),
       attachment_count = MAX(message.attachment_count, excluded.attachment_count),
       media_count = MAX(message.media_count, excluded.media_count),
       gif_count = MAX(message.gif_count, excluded.gif_count),
       voice_count = MAX(message.voice_count, excluded.voice_count),
       voice_seconds = MAX(message.voice_seconds, excluded.voice_seconds),
       edited = MAX(message.edited, excluded.edited)`,
  );
  const insReaction = target.prepare(
    `INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(message_id, reactor_id) DO UPDATE SET emoji = excluded.emoji, reacted_at = excluded.reacted_at
     WHERE excluded.reacted_at > reaction.reacted_at`,
  );
  const insMention = target.prepare(`INSERT OR IGNORE INTO mention (message_id, person_id) VALUES (?, ?)`);

  const seenPeople = new Set<string>();
  const ensurePerson = (id: string) => {
    if (seenPeople.has(id)) return;
    seenPeople.add(id);
    const isSelf = id === selfId;
    const name = nameByAci.get(id) ?? (isSelf ? OWNER_FALLBACK_NAME : UNKNOWN_NAME);
    insPerson.run([id, name, isSelf ? 1 : 0]);
  };
  const usedConvos = new Set<string>();
  const ensureConvo = (srcConvoId: string) => {
    const c = canonicalConvo.get(srcConvoId);
    if (!c) return null;
    if (!usedConvos.has(srcConvoId)) {
      usedConvos.add(srcConvoId);
      insConvo.run([c.id, c.kind, c.name]);
      for (const m of c.members) {
        ensurePerson(m);
        insMember.run([c.id, m]);
      }
    }
    return c.id;
  };

  const msgIdMap = new Map<string, string>(); // signal message id -> canonical id
  let minSentAt: number | null = null;
  let maxSentAt: number | null = null;
  let imported = 0;

  try {
    const total = msgRows.length || 1;
    msgRows.forEach((m, i) => {
      if (i % 5000 === 0) progress(15 + Math.round((i / total) * 60), `Importing messages (${i}/${msgRows.length})…`);
      const convoId = ensureConvo(m.conversationId);
      if (!convoId) return;
      const author = normAci(m.author) ?? (m.type === 'outgoing' ? selfId : null);
      if (!author) return;
      ensurePerson(author);
      insMember.run([convoId, author]);
      const sentAt = Number(m.sentAt);
      const att = attByMsg.get(m.id);
      const attachmentCount = att ? att.count : m.hasAttachments ? 1 : 0;
      const body = m.isErased ? null : m.body || null;
      const kind = m.isErased
        ? 'deleted'
        : att?.sticker || m.isSticker
          ? 'sticker'
          : m.isPoll
            ? 'poll'
            : attachmentCount > 0 && !body
              ? 'media'
              : 'text';
      const id = messageId(convoId, author, sentAt);
      msgIdMap.set(m.id, id);
      const quoteAuthor = normAci(m.quoteAuthor);
      insMsg.run([
        id,
        convoId,
        author,
        sentAt,
        kind,
        body,
        body ? [...body].length : 0,
        attachmentCount,
        att?.media ?? 0,
        att?.gif ?? 0,
        att?.voice ?? 0,
        att?.voiceSec ?? 0,
        quoteAuthor,
        quoteAuthor && m.quoteId != null ? Number(m.quoteId) : null,
        editedIds.has(m.id) ? 1 : 0,
        sourceBit,
      ]);
      imported++;
      if (minSentAt === null || sentAt < minSentAt) minSentAt = sentAt;
      if (maxSentAt === null || sentAt > maxSentAt) maxSentAt = sentAt;
    });

    progress(80, 'Importing reactions…');
    let reactions = 0;
    if (tableExists(src, 'reactions')) {
      const rCols = columnsOf(src, 'reactions');
      const rows = all<{ messageId: string | null; fromId: string; emoji: string; ts: number | null }>(
        src,
        `SELECT ${rCols.has('messageId') ? 'messageId' : 'NULL'} AS messageId, fromId, emoji,
                COALESCE(${rCols.has('timestamp') ? 'timestamp' : 'NULL'}, messageReceivedAt) AS ts
         FROM reactions WHERE emoji IS NOT NULL AND emoji != ''`,
      );
      for (const r of rows) {
        const mid = r.messageId ? msgIdMap.get(r.messageId) : undefined;
        const reactor = aciByConvoId.get(r.fromId);
        if (!mid || !reactor) continue;
        ensurePerson(reactor);
        insReaction.run([mid, reactor, r.emoji, Number(r.ts ?? 0)]);
        reactions++;
      }
    }

    progress(90, 'Importing mentions…');
    if (tableExists(src, 'mentions')) {
      for (const r of all<{ messageId: string; mentionAci: string }>(src, 'SELECT messageId, mentionAci FROM mentions')) {
        const mid = msgIdMap.get(r.messageId);
        const who = normAci(r.mentionAci);
        if (!mid || !who) continue;
        ensurePerson(who);
        insMention.run([mid, who]);
      }
    }

    if (selfId) ensurePerson(selfId);
    target.run(
      `INSERT INTO source (id, kind, label, imported_at, message_count, min_sent_at, max_sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [sourceId, 'signal-desktop-db', label, Date.now(), imported, minSentAt, maxSentAt],
    );
    progress(100, 'Import complete');
    return {
      sourceId,
      messages: imported,
      reactions,
      conversations: usedConvos.size,
      people: seenPeople.size,
      selfId,
      minSentAt,
      maxSentAt,
    };
  } finally {
    insPerson.free();
    insConvo.free();
    insMember.free();
    insMsg.free();
    insReaction.free();
    insMention.free();
  }
}

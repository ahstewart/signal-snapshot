/**
 * Importer: Signal's official "Export chat history" (main.jsonl, Backups.proto as proto3-JSON)
 * -> canonical schema. Format: docs/signal-export-format.md.
 *
 * Streams line by line; recipients and chats precede chat items, so a single pass suffices.
 * Never stores phone numbers (e164), identity keys, CDN locators or attachment hashes.
 *
 * Identity notes:
 *  - People are keyed by ACI (contact.aci, base64 -> UUID). Contacts without an ACI get a
 *    source-local id.
 *  - The export omits the exporter's own ACI. It is inferred as the group-member ACI that matches no
 *    contact and appears in the most groups (falling back to a self already known to the engine).
 *  - Groups have no exported id, so they get a source-local id `group:x<source>:<chatId>`; the engine
 *    then matches them against conversations from other sources (see Engine.findMergeCandidates).
 */
import { OWNER_FALLBACK_NAME, PLACEHOLDER_SQL, UNKNOWN_NAME } from './names';
import type { Database } from 'sql.js';
import { messageId } from '../schema';
import { all } from '../sql';

export class NotASignalExportError extends Error {
  constructor(detail: string) {
    super(`This doesn't look like a Signal chat export (${detail}).`);
    this.name = 'NotASignalExportError';
  }
}

/** base64 (16 bytes) -> lowercase UUID string. */
export function b64ToUuid(b64: unknown): string | null {
  if (typeof b64 !== 'string' || !b64) return null;
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    return null;
  }
  if (bin.length !== 16) return null;
  let hex = '';
  for (let i = 0; i < 16; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const joinName = (...parts: unknown[]) =>
  parts
    .filter((p): p is string => typeof p === 'string' && p.trim() !== '')
    .map((p) => p.trim())
    .join(' ');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Frame = Record<string, any>;

interface RecipientInfo {
  kind: 'contact' | 'group' | 'self' | 'other';
  personId?: string; // contact/self
  displayName?: string;
  groupTitle?: string;
  groupMembers?: string[]; // ACIs
}

export interface JsonImportResult {
  sourceId: number;
  messages: number;
  reactions: number;
  conversations: number;
  people: number;
  selfId: string | null;
  minSentAt: number | null;
  maxSentAt: number | null;
}

/** Split a stream of text chunks into lines. */
export async function* linesFromChunks(chunks: AsyncIterable<string> | Iterable<string>): AsyncGenerator<string> {
  let rest = '';
  for await (const chunk of chunks) {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop() ?? '';
    for (const p of parts) yield p;
  }
  if (rest) yield rest;
}

/** Lines of a Blob/File, decoded as UTF-8, with byte-based progress. */
export async function* linesFromBlob(blob: Blob, onBytes?: (read: number) => void): AsyncGenerator<string> {
  const reader = blob.stream().getReader();
  const decoder = new TextDecoder();
  let read = 0;
  async function* chunks() {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      read += value.byteLength;
      onBytes?.(read);
      yield decoder.decode(value, { stream: true });
    }
    const tail = decoder.decode();
    if (tail) yield tail;
  }
  yield* linesFromChunks(chunks());
}

export async function importSignalJsonExport(
  target: Database,
  lines: AsyncIterable<string> | Iterable<string>,
  opts: { sourceId: number; label: string; knownSelfId?: string | null },
): Promise<JsonImportResult> {
  const { sourceId, label } = opts;
  const sourceBit = 2 ** sourceId;
  const recipients = new Map<string, RecipientInfo>();
  const chats = new Map<string, string>(); // chat id -> recipient id
  const contactAcis = new Set<string>();
  const nameByPerson = new Map<string, string>();
  const selfRecipientIds: string[] = [];
  let selfId: string | null = null;
  let selfResolved = false;
  /** The exporting account's own profile name, from the `account` frame. */
  let selfName: string | undefined;
  let sawHeader = false;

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
       quote_author_id = COALESCE(message.quote_author_id, excluded.quote_author_id),
       quote_sent_at = COALESCE(message.quote_sent_at, excluded.quote_sent_at),
       edited = MAX(message.edited, excluded.edited)`,
  );
  const insReaction = target.prepare(
    `INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(message_id, reactor_id) DO UPDATE SET emoji = excluded.emoji, reacted_at = excluded.reacted_at
     WHERE excluded.reacted_at > reaction.reacted_at`,
  );
  const insMention = target.prepare(`INSERT OR IGNORE INTO mention (message_id, person_id) VALUES (?, ?)`);
  const insEvent = target.prepare(
    `INSERT INTO event (id, conversation_id, person_id, target_id, kind, at, sources) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET sources = event.sources | excluded.sources`,
  );

  const seenPeople = new Set<string>();
  const ensurePerson = (id: string, name?: string) => {
    if (seenPeople.has(id)) return;
    seenPeople.add(id);
    const isSelf = id === selfId;
    insPerson.run([id, name || nameByPerson.get(id) || (isSelf ? selfName || OWNER_FALLBACK_NAME : UNKNOWN_NAME), isSelf ? 1 : 0]);
  };

  const resolveSelf = () => {
    if (selfResolved) return;
    selfResolved = true;
    // Candidates: group members that match no contact. Self is in (nearly) every group it exports.
    const counts = new Map<string, number>();
    let groups = 0;
    for (const r of recipients.values()) {
      if (r.kind !== 'group' || !r.groupMembers?.length) continue;
      groups++;
      for (const m of r.groupMembers) if (!contactAcis.has(m)) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const known = opts.knownSelfId ?? null;
    if (known && (counts.has(known) || groups === 0)) selfId = known;
    else if (ranked.length && ranked[0][1] >= Math.max(1, Math.ceil(groups / 2)) && (ranked.length === 1 || ranked[0][1] > ranked[1][1])) {
      selfId = ranked[0][0];
    } else selfId = known ?? `self:x${sourceId}`;
    for (const rid of selfRecipientIds) {
      const r = recipients.get(rid)!;
      r.personId = selfId;
    }
  };

  const personOf = (recipientId: unknown): string | null => {
    const r = recipients.get(String(recipientId));
    if (!r) return null;
    if (r.kind === 'self') return selfId;
    if (r.kind === 'contact') return r.personId ?? null;
    return null;
  };

  const usedConvos = new Set<string>();
  const convoOf = (chatId: unknown): string | null => {
    const rid = chats.get(String(chatId));
    if (rid == null) return null;
    const r = recipients.get(rid);
    if (!r) return null;
    let id: string;
    if (r.kind === 'group') id = `group:x${sourceId}:${chatId}`;
    else if (r.kind === 'contact' || r.kind === 'self') {
      const pid = r.kind === 'self' ? selfId : r.personId;
      if (!pid) return null;
      id = `direct:${pid}`;
    } else return null;
    if (!usedConvos.has(id)) {
      usedConvos.add(id);
      if (r.kind === 'group') {
        insConvo.run([id, 'group', r.groupTitle || 'Unnamed group']);
        for (const m of r.groupMembers ?? []) {
          ensurePerson(m);
          insMember.run([id, m]);
        }
      } else {
        const pid = r.kind === 'self' ? selfId! : r.personId!;
        ensurePerson(pid, r.displayName);
        insConvo.run([id, 'direct', r.kind === 'self' ? 'Note to Self' : r.displayName || 'Unknown']);
        insMember.run([id, pid]);
        if (selfId && selfId !== pid) {
          ensurePerson(selfId);
          insMember.run([id, selfId]);
        }
      }
    }
    return id;
  };

  let imported = 0;
  let reactions = 0;
  let minSentAt: number | null = null;
  let maxSentAt: number | null = null;
  let lineNo = 0;

  const addEvent = (convoId: string, kind: string, person: string | null, at: number, targetPerson: string | null = null) => {
    if (!person) return;
    ensurePerson(person);
    if (targetPerson) ensurePerson(targetPerson);
    insEvent.run([`${convoId}|${kind}|${person}|${at}|${targetPerson ?? ''}`, convoId, person, targetPerson, kind, at, sourceBit]);
  };
  /** Group and profile events. Only who/when is kept: never new names, descriptions or timer values. */
  const handleUpdate = (convoId: string, author: string, at: number, upd: Frame) => {
    if (upd.profileChange) addEvent(convoId, 'profile_change', author, at);
    if (!convoId.startsWith('group:')) return;
    for (const u of (upd.groupChange?.updates ?? []) as Frame[]) {
      if (u.groupNameUpdate) addEvent(convoId, 'group_rename', b64ToUuid(u.groupNameUpdate.updaterAci), at);
      if (u.groupMemberLeftUpdate) addEvent(convoId, 'member_left', b64ToUuid(u.groupMemberLeftUpdate.aci), at);
      if (u.groupMemberRemovedUpdate)
        addEvent(convoId, 'member_removed', b64ToUuid(u.groupMemberRemovedUpdate.removerAci), at, b64ToUuid(u.groupMemberRemovedUpdate.removedAci));
      if (u.groupMemberAddedUpdate)
        addEvent(convoId, 'member_added', b64ToUuid(u.groupMemberAddedUpdate.updaterAci), at, b64ToUuid(u.groupMemberAddedUpdate.newMemberAci));
      if (u.groupExpirationTimerUpdate) addEvent(convoId, 'timer_change', b64ToUuid(u.groupExpirationTimerUpdate.updaterAci), at);
    }
  };

  const handleChatItem = (item: Frame) => {
    resolveSelf();
    const convoId = convoOf(item.chatId);
    if (!convoId) return;
    const author = personOf(item.authorId);
    const sentAt = num(item.dateSent);
    if (!author || sentAt == null) return;

    const std = item.standardMessage;
    const sticker = item.stickerMessage;
    const poll = item.poll;
    const deleted = item.remoteDeletedMessage ?? item.adminDeletedMessage;
    const contactMsg = item.contactMessage;
    const viewOnce = item.viewOnceMessage;
    if (item.updateMessage) {
      handleUpdate(convoId, author, sentAt, item.updateMessage);
      return;
    }
    if (!std && !sticker && !poll && !deleted && !contactMsg && !viewOnce) return; // other events

    let body: string | null = null;
    let attachmentCount = 0;
    let media = 0;
    let gifs = 0;
    let voice = 0;
    let voiceSec = 0;
    let quoteAuthor: string | null = null;
    let quoteSentAt: number | null = null;
    const mentions: string[] = [];
    let reactionList: Frame[] = [];

    if (std) {
      body = typeof std.text?.body === 'string' && std.text.body !== '' ? std.text.body : null;
      for (const r of std.text?.bodyRanges ?? []) {
        const aci = b64ToUuid(r.mentionAci);
        if (aci) mentions.push(aci);
      }
      for (const a of std.attachments ?? []) {
        attachmentCount++;
        const ct = String(a.pointer?.contentType ?? '').toLowerCase();
        if (a.flag === 'VOICE_MESSAGE') {
          voice++;
          voiceSec += num(a.pointer?.audioDurationSeconds) ?? 0;
        } else if (a.flag === 'GIF' || ct === 'image/gif') {
          gifs++;
          media++;
        } else if (ct.startsWith('image/') || ct.startsWith('video/')) media++;
      }
      if (std.quote) {
        quoteAuthor = personOf(std.quote.authorId);
        quoteSentAt = num(std.quote.targetSentTimestamp);
        if (quoteSentAt == null) quoteAuthor = null;
      }
      reactionList = std.reactions ?? [];
    } else if (sticker) reactionList = sticker.reactions ?? [];
    else if (poll) {
      body = typeof poll.question === 'string' ? poll.question : null;
      reactionList = poll.reactions ?? [];
    } else if (contactMsg) reactionList = contactMsg.reactions ?? [];
    else if (viewOnce) {
      attachmentCount = 1;
      reactionList = viewOnce.reactions ?? [];
    }

    const kind = deleted ? 'deleted' : sticker ? 'sticker' : poll ? 'poll' : attachmentCount > 0 && !body ? 'media' : 'text';
    ensurePerson(author);
    insMember.run([convoId, author]);
    const id = messageId(convoId, author, sentAt);
    insMsg.run([
      id,
      convoId,
      author,
      sentAt,
      kind,
      body,
      body ? [...body].length : 0,
      attachmentCount,
      media,
      gifs,
      voice,
      voiceSec,
      quoteAuthor,
      quoteSentAt,
      Array.isArray(item.revisions) && item.revisions.length > 0 ? 1 : 0,
      sourceBit,
    ]);
    imported++;
    if (minSentAt === null || sentAt < minSentAt) minSentAt = sentAt;
    if (maxSentAt === null || sentAt > maxSentAt) maxSentAt = sentAt;

    for (const m of mentions) {
      ensurePerson(m);
      insMention.run([id, m]);
    }
    for (const r of reactionList) {
      const reactor = personOf(r.authorId);
      if (!reactor || typeof r.emoji !== 'string' || !r.emoji) continue;
      ensurePerson(reactor);
      insReaction.run([id, reactor, r.emoji, num(r.sentTimestamp) ?? sentAt]);
      reactions++;
    }
  };

  const handleRecipient = (rec: Frame) => {
    const rid = String(rec.id);
    if (rec.contact) {
      const c = rec.contact;
      const aci = b64ToUuid(c.aci);
      const name = joinName(c.profileGivenName, c.profileFamilyName) || joinName(c.systemGivenName, c.systemFamilyName) || undefined;
      const personId = aci ?? `local:x${sourceId}:${rid}`;
      if (aci) contactAcis.add(aci);
      if (name) nameByPerson.set(personId, name);
      recipients.set(rid, { kind: 'contact', personId, displayName: name });
    } else if (rec.group) {
      const snap = rec.group.snapshot ?? {};
      const members = (snap.members ?? []).map((m: Frame) => b64ToUuid(m.userId)).filter((x: string | null): x is string => !!x);
      recipients.set(rid, { kind: 'group', groupTitle: snap.title?.title, groupMembers: members });
    } else if (rec.self) {
      recipients.set(rid, { kind: 'self' });
      selfRecipientIds.push(rid);
    } else recipients.set(rid, { kind: 'other' });
  };

  try {
    await (async () => {
      target.run('BEGIN');
      try {
        for await (const raw of lines) {
          lineNo++;
          const line = raw.trim();
          if (!line) continue;
          let frame: Frame;
          try {
            frame = JSON.parse(line);
          } catch {
            if (lineNo === 1) throw new NotASignalExportError('first line is not JSON');
            continue;
          }
          if (lineNo === 1) {
            if (!('version' in frame) && !('backupTimeMs' in frame)) throw new NotASignalExportError('missing export header');
            sawHeader = true;
            continue;
          }
          if (frame.account) selfName = joinName(frame.account.givenName, frame.account.familyName) || undefined;
          else if (frame.recipient) handleRecipient(frame.recipient);
          else if (frame.chat) chats.set(String(frame.chat.id), String(frame.chat.recipientId));
          else if (frame.chatItem) handleChatItem(frame.chatItem);
        }
        if (!sawHeader) throw new NotASignalExportError('file is empty');
        resolveSelf();
        if (selfId) ensurePerson(selfId);
        target.run(
          `INSERT INTO source (id, kind, label, imported_at, message_count, min_sent_at, max_sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [sourceId, 'signal-json-export', label, Date.now(), imported, minSentAt, maxSentAt],
        );
        target.run('COMMIT');
      } catch (err) {
        target.run('ROLLBACK');
        throw err;
      }
    })();
  } finally {
    insPerson.free();
    insConvo.free();
    insMember.free();
    insMsg.free();
    insReaction.free();
    insMention.free();
    insEvent.free();
  }

  return { sourceId, messages: imported, reactions, conversations: usedConvos.size, people: seenPeople.size, selfId, minSentAt, maxSentAt };
}

/** The engine's current self id, if any source established one. */
export function currentSelfId(db: Database): string | null {
  return all<{ id: string }>(db, 'SELECT id FROM person WHERE is_self = 1 ORDER BY id LIMIT 1')[0]?.id ?? null;
}

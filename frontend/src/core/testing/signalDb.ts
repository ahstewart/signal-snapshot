/**
 * Test-only helper: build small SYNTHETIC Signal Desktop databases using the real 2026 table
 * definitions from schemas/signal_desktop_schema_2026.sql. Never import from app code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = path.join(here, '..', '..', '..', 'schemas', 'signal_desktop_schema_2026.sql');

let sqlPromise: Promise<SqlJsStatic> | null = null;
export const loadSql = () => (sqlPromise ??= initSqlJs());

export function signalCreateStatements(tables: string[]): string[] {
  const text = fs.readFileSync(SCHEMA, 'utf8').replace(/\r/g, '');
  const rows = text.split(/\n(?=(?:table|index|trigger|view)\t)/);
  const out: string[] = [];
  for (const t of tables) {
    const row = rows.find((r) => r.startsWith(`table\t${t}\t`));
    if (!row) throw new Error(`table ${t} not in schema dump`);
    out.push(row.split('\t').slice(3).join('\t').trim());
  }
  return out;
}

export interface Person {
  convoId: string;
  aci: string;
  name: string;
}

export class SignalDbBuilder {
  readonly db: Database;
  private n = 0;

  constructor(SQL: SqlJsStatic) {
    this.db = new SQL.Database();
    for (const sql of signalCreateStatements(['conversations', 'messages', 'reactions', 'mentions', 'message_attachments', 'edited_messages'])) {
      this.db.run(sql);
    }
  }

  private id(prefix: string) {
    return `${prefix}-${++this.n}`;
  }

  person(name: string, aci = `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`): Person {
    const convoId = this.id('conv');
    this.db.run(
      `INSERT INTO conversations (id, json, type, profileName, profileFullName, serviceId) VALUES (?, '{}', 'private', ?, ?, ?)`,
      [convoId, name, name, aci],
    );
    return { convoId, aci, name };
  }

  group(name: string, members: Person[], groupId = this.id('gid')): string {
    const id = this.id('group');
    this.db.run(`INSERT INTO conversations (id, json, type, name, members, groupId) VALUES (?, '{}', 'group', ?, ?, ?)`, [
      id,
      name,
      members.map((m) => m.aci).join(' '),
      groupId,
    ]);
    return id;
  }

  message(
    conversationId: string,
    author: Person,
    sentAt: number,
    opts: { body?: string | null; outgoing?: boolean; json?: object; type?: string; storyId?: string; isErased?: number } = {},
  ): string {
    const id = this.id('msg');
    this.db.run(
      `INSERT INTO messages (id, json, sent_at, conversationId, type, body, sourceServiceId, storyId, isErased, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        JSON.stringify(opts.json ?? {}),
        sentAt,
        conversationId,
        opts.type ?? (opts.outgoing ? 'outgoing' : 'incoming'),
        opts.body === undefined ? 'hello' : opts.body,
        author.aci,
        opts.storyId ?? null,
        opts.isErased ?? 0,
        sentAt,
      ],
    );
    return id;
  }

  reaction(messageId: string, conversationId: string, from: Person, emoji: string, timestamp: number, messageReceivedAt = 0) {
    this.db.run(
      `INSERT INTO reactions (conversationId, emoji, fromId, messageReceivedAt, targetAuthorAci, targetTimestamp, unread, messageId, timestamp)
       VALUES (?, ?, ?, ?, NULL, NULL, 0, ?, ?)`,
      [conversationId, emoji, from.convoId, messageReceivedAt, messageId, timestamp],
    );
  }

  mention(messageId: string, who: Person) {
    this.db.run(`INSERT INTO mentions (messageId, mentionAci, start, length) VALUES (?, ?, 0, 1)`, [messageId, who.aci]);
  }

  attachment(messageId: string, conversationId: string, sentAt: number, a: { contentType: string; flags?: number; duration?: number; type?: string }) {
    const order = Number(this.db.exec(`SELECT COUNT(*) FROM message_attachments WHERE messageId = '${messageId}'`)[0].values[0][0]);
    this.db.run(
      `INSERT INTO message_attachments (messageId, editHistoryIndex, attachmentType, orderInMessage, conversationId, sentAt, size, contentType, flags, duration)
       VALUES (?, -1, ?, ?, ?, ?, 100, ?, ?, ?)`,
      [messageId, a.type ?? 'attachment', order, conversationId, sentAt, a.contentType, a.flags ?? 0, a.duration ?? null],
    );
  }

  edited(messageId: string, conversationId: string, sentAt: number) {
    this.db.run(`INSERT INTO edited_messages (messageId, sentAt, readStatus, conversationId) VALUES (?, ?, 0, ?)`, [messageId, sentAt, conversationId]);
  }

  bytes(): Uint8Array {
    return this.db.export();
  }
}

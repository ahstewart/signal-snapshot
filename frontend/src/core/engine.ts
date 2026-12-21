/**
 * The analytics engine: one long-lived canonical database that any number of sources are imported
 * into, plus the metric functions over it. Pure TS: runs in the Web Worker and in Node (Vitest).
 * The sql.js module is injected so the caller decides how the WASM binary is located.
 */
import type { Database, SqlJsStatic } from 'sql.js';
import { importSignalDesktopSqlite, type ImportResult } from './importers/signalDesktopSqlite';
import { currentSelfId, importSignalJsonExport, type JsonImportResult } from './importers/signalJsonExport';
import { findMergeCandidates, mergeConversations, type MergeCandidate } from './merge';
import { computeAnalytics, computeDirectChatStats, computeIndividualStats, listConversations, listUsers, messageScope, registerTimeFunctions } from './metrics';
import { CANONICAL_SCHEMA } from './schema';
import { buildSnapshot, type BuiltSnapshot, type SnapshotOptions } from './snapshot/build';
import { withoutPeople } from './snapshot/exclude';
import { tz } from './time';
import { all, scalar } from './sql';
import type {
  AnalyticsData,
  Conversation,
  CustomAwardDef,
  DirectChatStats,
  Filters,
  IndividualStatsData,
  ProgressCallback,
  SourceInfo,
  User,
} from './types';

/** Source ids are bits in message.sources; keep well inside SQLite's 64-bit integer. */
const MAX_SOURCES = 30;

export class Engine {
  readonly db: Database;

  constructor(private readonly SQL: SqlJsStatic) {
    this.db = new SQL.Database();
    this.db.run('PRAGMA foreign_keys = OFF');
    this.db.exec(CANONICAL_SCHEMA);
    registerTimeFunctions(this.db);
  }

  private nextSourceId(): number {
    const max = scalar(this.db, 'SELECT MAX(id) FROM source');
    const next = typeof max === 'number' ? max + 1 : 0;
    if (next >= MAX_SOURCES) throw new Error(`At most ${MAX_SOURCES} sources can be loaded at once.`);
    return next;
  }

  importSignalDesktopDb(bytes: Uint8Array, label: string, onProgress?: ProgressCallback): ImportResult {
    return importSignalDesktopSqlite(this.SQL, this.db, bytes, { sourceId: this.nextSourceId(), label, onProgress });
  }

  /** Import Signal's "Export chat history" main.jsonl, given as a stream of lines. */
  importSignalJsonExport(lines: AsyncIterable<string> | Iterable<string>, label: string): Promise<JsonImportResult> {
    return importSignalJsonExport(this.db, lines, { sourceId: this.nextSourceId(), label, knownSelfId: currentSelfId(this.db) });
  }

  /**
   * After importing source `sourceId`: merge its group chats into matching ones from other sources
   * when shared messages prove they're the same chat, and return weaker matches for the user to confirm.
   */
  reconcile(sourceId: number): { autoMerged: MergeCandidate[]; suggestions: MergeCandidate[] } {
    const candidates = findMergeCandidates(this.db, sourceId);
    const autoMerged = candidates.filter((c) => c.certain);
    for (const c of autoMerged) mergeConversations(this.db, c.fromId, c.intoId);
    return { autoMerged, suggestions: candidates.filter((c) => !c.certain) };
  }

  mergeConversations(fromId: string, intoId: string) {
    mergeConversations(this.db, fromId, intoId);
  }

  sources(): SourceInfo[] {
    return all<{ id: number; kind: SourceInfo['kind']; label: string; imported_at: number; message_count: number; min_sent_at: number | null; max_sent_at: number | null }>(
      this.db,
      'SELECT * FROM source ORDER BY id',
    ).map((r) => ({
      id: r.id,
      kind: r.kind,
      label: r.label,
      importedAt: r.imported_at,
      messageCount: r.message_count,
      minSentAt: r.min_sent_at,
      maxSentAt: r.max_sent_at,
    }));
  }

  hasData(): boolean {
    return scalar(this.db, 'SELECT EXISTS (SELECT 1 FROM message)') === 1;
  }

  /** Remove every imported source and start empty. */
  reset() {
    this.db.exec('DELETE FROM reaction; DELETE FROM mention; DELETE FROM event; DELETE FROM message; DELETE FROM conversation_member; DELETE FROM conversation; DELETE FROM person; DELETE FROM source;');
  }

  /** Earliest/latest message time across all data (for date pickers). */
  dataRange(): { minSentAt: number | null; maxSentAt: number | null } {
    const r = all<{ a: number | null; b: number | null }>(this.db, 'SELECT MIN(sent_at) AS a, MAX(sent_at) AS b FROM message')[0];
    return { minSentAt: r?.a ?? null, maxSentAt: r?.b ?? null };
  }

  conversations(filters: Filters): Conversation[] {
    return listConversations(this.db, filters);
  }

  /** `excludedPeople`: compute as if they had never been in the chat (the Wrapped builder's preview). */
  analytics(filters: Filters, opts: { customAwards?: CustomAwardDef[]; excludedPeople?: string[] } = {}): AnalyticsData {
    return withoutPeople(this.db, opts.excludedPeople, () => computeAnalytics(this.db, filters, opts));
  }

  users(filters: Filters): User[] {
    return listUsers(this.db, filters);
  }

  individualStats(userId: string, filters: Filters): IndividualStatsData {
    return computeIndividualStats(this.db, userId, filters);
  }

  directChatStats(conversationId: string, filters: Filters): DirectChatStats {
    return computeDirectChatStats(this.db, conversationId, filters);
  }

  buildSnapshot(opts: SnapshotOptions): BuiltSnapshot {
    return buildSnapshot(this.db, opts);
  }

  /**
   * A person's own messages in scope as plain text, for the creator to feed to an LLM of their choice
   * outside the app (to write snapshot blurbs). Only ever returned to the UI for a local download.
   */
  personMessages(personId: string, filters: Filters): string {
    const s = messageScope(filters);
    const z = tz(filters.timeZone);
    const rows = all<{ sent_at: number; body: string; convo: string }>(
      this.db,
      `SELECT m.sent_at, m.body, c.name AS convo FROM message m JOIN conversation c ON c.id = m.conversation_id
       WHERE ${s.sql} AND m.author_id = ? AND m.body IS NOT NULL ORDER BY m.sent_at`,
      [...s.params, personId],
    );
    return rows.map((r) => `[${z.day(r.sent_at)} ${String(z.hour(r.sent_at)).padStart(2, '0')}h] ${r.body.replace(/\s+/g, ' ')}`).join('\n');
  }

  close() {
    this.db.close();
  }
}

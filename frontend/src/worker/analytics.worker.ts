/// <reference lib="webworker" />
/**
 * Analytics worker: owns the single canonical database for the session, so imports and queries
 * never block the UI and the uploaded file is parsed exactly once.
 *
 * It is started from a blob: URL (see client.ts) so it inherits the page's Content-Security-Policy.
 * It makes exactly one network request: the same-origin sql.js WASM binary.
 */
import * as Comlink from 'comlink';
import initSqlJs from 'sql.js';
import { Engine } from '../core/engine';
import { linesFromBlob } from '../core/importers/signalJsonExport';
import type { MergeCandidate } from '../core/merge';
import type { SnapshotOptions } from '../core/snapshot/build';
import type { CustomAwardDef, Filters, ProgressCallback } from '../core/types';

let enginePromise: Promise<Engine> | null = null;
let wasmUrl: string | null = null;

function engine(): Promise<Engine> {
  if (!wasmUrl) throw new Error('Worker not initialised');
  const url = wasmUrl;
  return (enginePromise ??= initSqlJs({ locateFile: () => url }).then((SQL) => new Engine(SQL)));
}

const api = {
  /** `absoluteWasmUrl` must be absolute: relative URLs can't resolve against a blob: worker. */
  async init(absoluteWasmUrl: string) {
    wasmUrl = absoluteWasmUrl;
    await engine();
  },

  /** Import a plaintext Signal Desktop database. `replace` clears all previously loaded sources. */
  async importSignalDesktopDb(file: Blob, label: string, replace: boolean, onProgress?: ProgressCallback): Promise<ImportOutcome> {
    const e = await engine();
    onProgress?.(2, 'Reading database…');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (replace) e.reset();
    const res = e.importSignalDesktopDb(bytes, label, onProgress);
    return { sourceId: res.sourceId, messages: res.messages, ...e.reconcile(res.sourceId) };
  },

  /** Import Signal's "Export chat history" main.jsonl, streamed from the File (never fully copied). */
  async importJsonExport(file: Blob, label: string, replace: boolean, onProgress?: ProgressCallback): Promise<ImportOutcome> {
    const e = await engine();
    if (replace) e.reset();
    let lastPct = -1;
    const lines = linesFromBlob(file, (read) => {
      const pct = Math.min(95, Math.floor((read / Math.max(file.size, 1)) * 95));
      if (pct !== lastPct) {
        lastPct = pct;
        onProgress?.(pct, 'Importing messages…');
      }
    });
    const res = await e.importSignalJsonExport(lines, label);
    onProgress?.(97, 'Matching chats across sources…');
    return { sourceId: res.sourceId, messages: res.messages, ...e.reconcile(res.sourceId) };
  },

  async mergeConversations(pairs: { fromId: string; intoId: string }[]) {
    const e = await engine();
    for (const p of pairs) e.mergeConversations(p.fromId, p.intoId);
  },

  async reset() {
    (await engine()).reset();
  },

  async sources() {
    return (await engine()).sources();
  },

  async dataRange() {
    return (await engine()).dataRange();
  },

  async conversations(filters: Filters) {
    return (await engine()).conversations(filters);
  },

  async analytics(filters: Filters, customAwards?: CustomAwardDef[], excludedPeople?: string[]) {
    return (await engine()).analytics(filters, { customAwards, excludedPeople });
  },

  async users(filters: Filters) {
    return (await engine()).users(filters);
  },

  async individualStats(userId: string, filters: Filters) {
    return (await engine()).individualStats(userId, filters);
  },

  async directChatStats(conversationId: string, filters: Filters) {
    return (await engine()).directChatStats(conversationId, filters);
  },

  async buildSnapshot(opts: SnapshotOptions) {
    return (await engine()).buildSnapshot(opts);
  },

  async personMessages(personId: string, filters: Filters) {
    return (await engine()).personMessages(personId, filters);
  },
};

export interface ImportOutcome {
  sourceId: number;
  messages: number;
  autoMerged: MergeCandidate[];
  suggestions: MergeCandidate[];
}

export type AnalyticsWorkerApi = typeof api;

Comlink.expose(api);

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
  async importSignalDesktopDb(bytes: ArrayBuffer, label: string, replace: boolean, onProgress?: ProgressCallback) {
    const e = await engine();
    if (replace) e.reset();
    return e.importSignalDesktopDb(new Uint8Array(bytes), label, onProgress);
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

  async analytics(filters: Filters, customAwards?: CustomAwardDef[]) {
    return (await engine()).analytics(filters, { customAwards });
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
};

export type AnalyticsWorkerApi = typeof api;

Comlink.expose(api);

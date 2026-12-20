/**
 * Main-thread handle to the analytics worker.
 *
 * Why a blob: wrapper? A worker loaded straight from a same-origin URL takes its CSP from that
 * script's HTTP response headers, and GitHub Pages sends none, so the worker would run with no
 * policy at all. A worker created from a blob: URL inherits the creating document's CSP
 * (connect-src 'self', etc.), so the "no data leaves the browser" guarantee covers it too.
 */
import * as Comlink from 'comlink';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import workerUrl from './analytics.worker.ts?worker&url';
import type { AnalyticsWorkerApi } from './analytics.worker';
import type { ProgressCallback } from '../core/types';

export type AnalyticsClient = Comlink.Remote<AnalyticsWorkerApi>;

let client: Promise<AnalyticsClient> | null = null;

const absolute = (url: string) => new URL(url, document.baseURI).href;

export function getAnalyticsClient(): Promise<AnalyticsClient> {
  return (client ??= (async () => {
    const bootstrap = new Blob([`import ${JSON.stringify(absolute(workerUrl))};`], { type: 'text/javascript' });
    const blobUrl = URL.createObjectURL(bootstrap);
    const worker = new Worker(blobUrl, { type: 'module', name: 'analytics' });
    const remote = Comlink.wrap<AnalyticsWorkerApi>(worker);
    await remote.init(absolute(wasmUrl));
    URL.revokeObjectURL(blobUrl);
    return remote;
  })());
}

/** Wrap a progress callback so the worker can call it across the boundary. */
export const progressProxy = (cb: ProgressCallback) => Comlink.proxy(cb);

/** Transfer (not copy) an ArrayBuffer to the worker. */
export const transfer = <T extends ArrayBuffer>(buf: T) => Comlink.transfer(buf, [buf]);

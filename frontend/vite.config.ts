import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Content-Security-Policy: the browser-enforced version of "no data leaves your device".
 * connect-src 'self' forbids fetch/XHR/WebSocket to any other host; there are no third-party scripts.
 * Workers are created from blob: URLs so they inherit this policy (see src/worker/client.ts).
 * Never loosen this to make a feature work - bundle the asset locally instead (see CLAUDE.md).
 */
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

// Dev only: the React Fast Refresh preamble is an inline script and HMR uses a websocket.
// connect-src still forbids every other host.
const DEV_CSP = PROD_CSP
  .replace("script-src 'self' 'wasm-unsafe-eval'", "script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'")
  .replace("connect-src 'self'", "connect-src 'self' ws://localhost:* ws://127.0.0.1:*");

function cspPlugin(): Plugin {
  let isBuild = false;
  return {
    name: 'signal-snapshot-csp',
    configResolved(config) {
      isBuild = config.command === 'build';
    },
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: isBuild ? PROD_CSP : DEV_CSP },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig({
  plugins: [react(), cspPlugin()],
  base: '/',
  build: {
    outDir: 'build',
    emptyOutDir: true,
    sourcemap: false, // never publish source maps
    chunkSizeWarningLimit: 2000,
  },
  worker: {
    format: 'es',
  },
  server: {
    port: 3000,
    strictPort: true,
  },
  preview: {
    port: 5056,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
});

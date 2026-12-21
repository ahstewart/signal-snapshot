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

// Public URL of the deployed site, for canonical/Open Graph tags only (the build itself is path-agnostic).
// Override with VITE_SITE_URL=... if the app moves. Never point this back at signalsnapshot.com (domain lost).
process.env.VITE_SITE_URL ??= 'https://ahstewart.github.io/signal-snapshot/';

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), cspPlugin()],
  define: {
    // The Wrapped builder exists only on the owner's machine: `npm start` (serve) and `npm run build:local` (mode "owner").
    // The public build (`npm run build`, used by deploy) compiles it out entirely; scripts/check-public-build.cjs
    // verifies that before every deploy.
    __WRAPPED_BUILDER__: JSON.stringify(command === 'serve' || mode === 'owner'),
  },
  // Relative asset URLs: the same build works at a domain root or under a path such as
  // https://<user>.github.io/signal-snapshot/ (routing is in the URL fragment).
  base: './',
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
}));

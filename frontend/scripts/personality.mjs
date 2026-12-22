#!/usr/bin/env node
/**
 * Launcher for scripts/personality.ts: bundles it (it uses the app's TypeScript engine) and runs it with
 * the same arguments. Works the same in PowerShell, cmd and bash:
 *
 *   node scripts/personality.mjs --export <folder> --chat "<chat name>" [options]
 *
 * (`npm run personality -- …` also works in bash and cmd, but PowerShell drops the `--`.)
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'rolldown';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'node_modules', '.cache', 'personality', 'run.mjs');
await build({
  input: path.join(here, 'personality.ts'),
  platform: 'node',
  external: ['sql.js'],
  logLevel: 'silent',
  output: { file: out, format: 'esm' },
});
await import(pathToFileURL(out).href);

#!/usr/bin/env node
/**
 * Fails if the public build contains the Wrapped builder or the spirit-unit catalogue. Runs before every
 * deploy (see "predeploy"). The builder is local-only: `npm start` or `npm run build:local`.
 *
 * Usage: node scripts/check-public-build.cjs [buildDir]
 */
const fs = require('node:fs');
const path = require('node:path');

const dir = path.resolve(process.argv[2] || 'build');
// Strings that only exist in the builder (components/SnapshotBuilder.tsx, PersonaEditor.tsx, personas.ts).
const MARKERS = ['Create Wrapped', 'Create encrypted link', 'Show assignments', 'Andre the Giant', 'consult a ham'];

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|html|css)$/.test(e.name)) files.push(p);
  }
})(dir);

if (!files.length) {
  console.error(`check-public-build: no built files in ${dir}. Run npm run build first.`);
  process.exit(1);
}
const leaks = [];
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  for (const m of MARKERS) if (text.includes(m)) leaks.push(`${path.relative(dir, f)}: "${m}"`);
}
if (leaks.length) {
  console.error('check-public-build: the Wrapped builder is in this build. Deploy with `npm run build`, never build:local.\n  ' + leaks.join('\n  '));
  process.exit(1);
}
console.log(`check-public-build: OK (${files.length} files, no Wrapped builder)`);

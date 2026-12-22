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
// Plus every string in the owner's private, gitignored defaults (src/local/*.json), e.g. renamed awards.
// Matched as whole quoted strings ("Rambler"), since a short name can occur inside an unrelated one.
const LOCAL = [];
const localDir = path.resolve(__dirname, '..', 'src', 'local');
// A custom award's "type" ("keyword"…) is structure, not content, and the public engine uses the same words;
// an "emoji" (🏆…) can appear in public code too. A points award's "rules" are scoring ingredients ("!", "❤️",
// everyday words) that public code can contain; the award's title and description are still checked.
// "disabledAwards" are award keys (rage_quitter…), which the public engine defines.
const SKIP = new Set(['type', 'emoji', 'rules', 'disabledAwards']);
const strings = (v) =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (SKIP.has(k) ? [] : strings(x))) : [];
if (fs.existsSync(localDir)) {
  for (const f of fs.readdirSync(localDir).filter((n) => n.endsWith('.json'))) {
    // One or two characters ("p") give nothing away and occur in any bundle.
    for (const t of strings(JSON.parse(fs.readFileSync(path.join(localDir, f), 'utf8')))) if (t.trim().length > 2) LOCAL.push(t);
  }
}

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
  for (const m of LOCAL) if (['"', "'", '`'].some((q) => text.includes(q + m + q))) leaks.push(`${path.relative(dir, f)}: "${m}" (src/local)`);
}
if (leaks.length) {
  console.error('check-public-build: the Wrapped builder is in this build. Deploy with `npm run build`, never build:local.\n  ' + leaks.join('\n  '));
  process.exit(1);
}
console.log(`check-public-build: OK (${files.length} files, no Wrapped builder)`);

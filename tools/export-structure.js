// Structure-only analyzer for a Signal chat export (main.jsonl + metadata.json + files/).
// PRIVACY: never prints string contents, names, numbers or IDs. It prints only:
//   - field paths, value types, occurrence counts
//   - string "shape" classes (uuid / hex64 / base64 / digits / text) and min/max LENGTH
//   - for numbers: digit counts, and min/max DATE (day precision) only when a value looks like an
//     epoch-ms timestamp
//   - enum-like values (ALL_CAPS_WITH_UNDERSCORES, must contain "_" or be a known enum-ish field),
//     skipped on any path that mentions name/title/body/text/number/e164/username/email/emoji
//   - how many hash-like strings match file names in files/ (count only)
// Usage: node export-structure.js <export dir>
//    or: node export-structure.js <main.jsonl> [metadata.json]

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const arg = process.argv[2];
if (!arg) { console.error('usage: node export-structure.js <export dir> | <main.jsonl> [metadata.json]'); process.exit(1); }
const argIsFile = fs.statSync(arg).isFile();
const dir = argIsFile ? path.dirname(arg) : arg;
const mainPath = argIsFile ? arg : path.join(dir, 'main.jsonl');
const metaPathArg = argIsFile ? process.argv[3] : path.join(dir, 'metadata.json');

// ---- file-name index (hash part only, never printed) ----
const fileHashes = new Set();
const filesDir = path.join(dir, 'files');
if (!argIsFile && fs.existsSync(filesDir)) {
  for (const sub of fs.readdirSync(filesDir)) {
    const p = path.join(filesDir, sub);
    if (!fs.statSync(p).isDirectory()) continue;
    for (const f of fs.readdirSync(p)) fileHashes.add(f.replace(/\.[^.]+$/, '').toLowerCase());
  }
}

const SENSITIVE_PATH = /name|title|body|text|number|e164|username|email|emoji|caption|query|url|description|nickname|note/i;
const stats = new Map(); // path -> stat
const frameCounts = new Map();
const MAX_ENUM = 25;

function stat(p) {
  let s = stats.get(p);
  if (!s) {
    s = { count: 0, types: {}, shapes: {}, minLen: Infinity, maxLen: 0, digits: {}, minTs: Infinity, maxTs: -Infinity,
          enums: new Map(), enumOverflow: false, fileMatches: 0, arrMax: 0, keysSeen: 0 };
    stats.set(p, s);
  }
  return s;
}

function shapeOf(str) {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str)) return 'uuid';
  if (/^[0-9a-f]{64}$/i.test(str)) return 'hex64';
  if (/^[0-9a-f]+$/i.test(str) && str.length >= 16 && str.length % 2 === 0) return 'hex';
  if (/^-?\d+$/.test(str)) return `digits(${str.replace('-', '').length})`;
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(str) && str.length >= 16 && str.length % 4 === 0) return 'base64';
  if (/^[A-Za-z0-9_-]+$/.test(str) && str.length >= 16) return 'base64url?';
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) return 'iso-date';
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(str)) return 'ENUM';
  if (/^[a-z]+\/[a-z0-9.+-]+$/i.test(str)) return 'mime-type';
  return 'text';
}

function isEpochMs(n) { return n > 1262304000000 && n < 1924992000000; } // 2010..2031
const day = ms => new Date(ms).toISOString().slice(0, 10);

function walk(v, p) {
  const s = stat(p);
  s.count++;
  const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  s.types[t] = (s.types[t] || 0) + 1;
  if (t === 'array') {
    s.arrMax = Math.max(s.arrMax, v.length);
    for (const x of v) walk(x, p + '[]');
  } else if (t === 'object') {
    const keys = Object.keys(v);
    // collapse map-like objects with dynamic keys
    if (keys.length > 40) { s.keysSeen = Math.max(s.keysSeen, keys.length); for (const k of keys) walk(v[k], p + '.{*}'); return; }
    for (const k of keys) {
      // Only print keys that look like schema field names (lowerCamel/snake). Anything else (IDs, names,
      // emoji used as map keys) is masked.
      const safeKey = /^[a-z][A-Za-z0-9_]{0,40}$/.test(k) ? k : '{key}';
      walk(v[k], p ? `${p}.${safeKey}` : safeKey);
    }
  } else if (t === 'string') {
    const sh = shapeOf(v);
    s.shapes[sh] = (s.shapes[sh] || 0) + 1;
    s.minLen = Math.min(s.minLen, v.length); s.maxLen = Math.max(s.maxLen, v.length);
    if (sh === 'ENUM' && !SENSITIVE_PATH.test(p)) {
      if (s.enums.size < MAX_ENUM || s.enums.has(v)) s.enums.set(v, (s.enums.get(v) || 0) + 1); else s.enumOverflow = true;
    }
    if (fileHashes.size) {
      let hex = null;
      if (sh === 'hex64') hex = v.toLowerCase();
      else if (sh === 'base64' || sh === 'base64url?') {
        try { const b = Buffer.from(v, sh === 'base64' ? 'base64' : 'base64url'); if (b.length === 32) hex = b.toString('hex'); } catch {}
      }
      if (hex && fileHashes.has(hex)) s.fileMatches++;
    }
    if (sh.startsWith('digits')) { const n = Number(v); if (isEpochMs(n)) { s.minTs = Math.min(s.minTs, n); s.maxTs = Math.max(s.maxTs, n); } }
  } else if (t === 'number') {
    const d = String(Math.trunc(Math.abs(v))).length;
    s.digits[d] = (s.digits[d] || 0) + 1;
    if (!Number.isInteger(v)) s.digits.float = (s.digits.float || 0) + 1;
    if (isEpochMs(v)) { s.minTs = Math.min(s.minTs, v); s.maxTs = Math.max(s.maxTs, v); }
  } else if (t === 'boolean') {
    s.shapes[String(v)] = (s.shapes[String(v)] || 0) + 1;
  }
}

function report(title) {
  const out = [`# ${title}`];
  for (const [p, s] of [...stats.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const parts = [`${p}  n=${s.count}`, `types=${JSON.stringify(s.types)}`];
    if (Object.keys(s.shapes).length) parts.push(`shapes=${JSON.stringify(s.shapes)}`);
    if (s.maxLen) parts.push(`len=${s.minLen}..${s.maxLen}`);
    if (Object.keys(s.digits).length) parts.push(`digits=${JSON.stringify(s.digits)}`);
    if (s.minTs !== Infinity) parts.push(`dateRange=${day(s.minTs)}..${day(s.maxTs)}`);
    if (s.arrMax) parts.push(`maxArrayLen=${s.arrMax}`);
    if (s.keysSeen) parts.push(`MAP(dynamic keys, max ${s.keysSeen})`);
    if (s.enums.size) parts.push(`enum=${JSON.stringify(Object.fromEntries(s.enums))}${s.enumOverflow ? '+more' : ''}`);
    if (s.fileMatches) parts.push(`matchesFilesDir=${s.fileMatches}`);
    out.push(parts.join('  '));
  }
  return out.join('\n');
}

(async () => {
  // metadata.json
  const metaPath = metaPathArg;
  if (metaPath && fs.existsSync(metaPath)) { walk(JSON.parse(fs.readFileSync(metaPath, 'utf8')), 'metadata'); }
  console.log(report('metadata.json')); stats.clear();

  const rl = readline.createInterface({ input: fs.createReadStream(mainPath), crlfDelay: Infinity });
  let lines = 0, bad = 0;
  for await (const line of rl) {
    if (!line.trim()) continue;
    lines++;
    let obj; try { obj = JSON.parse(line); } catch { bad++; continue; }
    const frame = obj && typeof obj === 'object' && !Array.isArray(obj) ? Object.keys(obj).map(k => /^[a-z][A-Za-z0-9_]{0,40}$/.test(k) ? k : '{key}').sort().join('+') : typeof obj;
    frameCounts.set(frame, (frameCounts.get(frame) || 0) + 1);
    walk(obj, '');
  }
  console.log(`\n# main.jsonl: ${lines} lines, ${bad} unparseable, files/ entries: ${fileHashes.size}`);
  console.log('# top-level keys per line (frame types):');
  for (const [k, n] of [...frameCounts.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`);
  console.log('\n' + report('main.jsonl field paths'));
})();

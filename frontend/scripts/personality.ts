/**
 * Writes a deadpan spirit unit, body part and personality summary for everyone in a group chat, using a
 * model running in Ollama on this computer. Nothing leaves the machine: the only network request goes to
 * Ollama at 127.0.0.1.
 *
 *   node scripts/personality.mjs --export <export folder or main.jsonl> [--export <another>] --chat "<chat name>"
 *
 * (`npm run personality -- …` works too in bash and cmd; PowerShell drops the `--`, so use node there.)
 *
 * Options:
 *   --export <path>    A Signal chat export (folder with main.jsonl, or the file). Repeat for several.
 *   --chat <text>      Which group: every chat whose name contains this text (case-insensitive) is used,
 *                      so the same group from two exports counts as one.
 *   --from, --to       Period, YYYY-MM-DD (local time). Default: the calendar year of the latest message.
 *   --model <name>     Ollama model for the final write-up. Default gemma4:12b.
 *   --notes-model      Ollama model for the reading pass (default: same as --model). A small model is faster.
 *   --ctx <tokens>     Context window to ask Ollama for. Default 8192.
 *   --budget <chars>   How much of each person's text to read. Default 60000 (about 15,000 tokens).
 *   --only <names>     Comma-separated names to (re)do; the others are kept from the output file.
 *   --about <text>     One line about the group, given to the model as background.
 *   --style <text>     Extra instructions for the write-up's tone, added to the built-in ones.
 *   --out <file>       Default src/local/personality.json (gitignored).
 *   --dry-run          Show who'd be analysed and how many batches each takes; no model calls.
 *   --port <n>         Ollama's port on 127.0.0.1. Default 11434.
 *
 * The output loads in Create Wrapped -> Load settings: {"blurbsByName": …, "personasByName": …}.
 * It prints progress only (names and counts), never message text or the results.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import initSqlJs from 'sql.js';
import { Engine } from '../src/core/engine';
import { all } from '../src/core/sql';

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    export: { type: 'string', multiple: true },
    chat: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    model: { type: 'string', default: 'gemma4:12b' },
    'notes-model': { type: 'string' },
    ctx: { type: 'string', default: '8192' },
    budget: { type: 'string', default: '60000' },
    only: { type: 'string' },
    about: { type: 'string' },
    style: { type: 'string' },
    out: { type: 'string', default: 'src/local/personality.json' },
    'dry-run': { type: 'boolean', default: false },
    port: { type: 'string', default: '11434' },
  },
});

const fail = (msg: string): never => {
  console.error(`personality: ${msg}`);
  process.exit(1);
};

if (positionals.length) {
  fail(
    `got "${positionals.join(' ')}" without an option name in front. If you ran it through npm in PowerShell, ` +
      'PowerShell drops the "--" and npm swallows the options. Run it with node instead:\n' +
      '  node scripts/personality.mjs --export "<export folder>" --chat "<chat name>"',
  );
}

const MODEL = args.model!;
const NOTES_MODEL = args['notes-model'] ?? MODEL;
const CTX = Number(args.ctx);
const BUDGET = Number(args.budget);
// Room for the instructions and the notes the model writes back.
const BATCH_CHARS = Math.max(4000, Math.floor(CTX * 4 * 0.6));
const PORT = Number(args.port);

/** The emoji a body part can have: common ones (Emoji 12 or older) that every phone can draw. */
const BODY_EMOJI = ['🧠', '👁️', '👂', '👃', '👄', '👅', '🦷', '🦴', '💪', '🦵', '🦶', '✋', '👍', '👣', '❤️', '🤞'];

// ---------------------------------------------------------------------------------------------
// Ollama, on this machine only

function ollama(model: string, system: string, user: string, format?: object): Promise<string> {
  const body = JSON.stringify({
    model,
    stream: false,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    options: { num_ctx: CTX, temperature: 0.8 },
    ...(format ? { format } : {}),
  });
  return new Promise((resolve, reject) => {
    // No timeout: on a laptop CPU one call can take many minutes.
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: '/api/chat', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error(`Ollama answered ${res.statusCode}: ${data.slice(0, 200)}`));
          try {
            resolve(JSON.parse(data).message?.content ?? '');
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on('error', (e) => reject(new Error(`Couldn't reach Ollama on 127.0.0.1:${PORT} (${e.message}). Is it running?`)));
    req.end(body);
  });
}

// ---------------------------------------------------------------------------------------------
// Load the exports into the canonical database

async function* linesOf(file: string) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) yield line;
}

const exportFile = (p: string) => {
  const file = fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'main.jsonl') : p;
  return fs.existsSync(file) ? file : fail(`no export at ${p} (expected a folder with main.jsonl, or the file)`);
};

const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const startOf = (day: string) => new Date(`${day}T00:00:00`).getTime();
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

interface Msg {
  text: string;
  sentAt: number;
  reactions: number;
}

/** The messages that say most about someone: well-received and longer ones, plus an even spread over time. */
function sample(msgs: Msg[], budget: number): Msg[] {
  const seen = new Set<string>();
  const pool = msgs.filter((m) => {
    const key = m.text.toLowerCase();
    if (m.text.length < 8 || m.text.split(/\s+/).length < 2 || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const size = (m: Msg) => m.text.length + 24;
  const picked = new Set<Msg>();
  let used = 0;
  const take = (m: Msg) => {
    if (picked.has(m) || used + size(m) > budget) return;
    picked.add(m);
    used += size(m);
  };
  const score = (m: Msg) => m.reactions * 4 + Math.min(m.text.split(/\s+/).length, 60) / 6;
  for (const m of [...pool].sort((a, b) => score(b) - score(a))) {
    if (used > budget * 0.5) break;
    take(m);
  }
  const rest = pool.filter((m) => !picked.has(m));
  const step = Math.max(1, Math.floor(rest.length / Math.max(1, (budget - used) / 60)));
  for (let i = 0; i < rest.length && used < budget; i += step) take(rest[i]);
  return [...picked].sort((a, b) => a.sentAt - b.sentAt);
}

function batches(msgs: Msg[]): string[] {
  const out: string[] = [];
  let cur = '';
  for (const m of msgs) {
    const line = `${fmtDay(m.sentAt)}: ${m.text}${m.reactions ? `  [${m.reactions} reaction${m.reactions === 1 ? '' : 's'}]` : ''}\n`;
    if (cur && cur.length + line.length > BATCH_CHARS) {
      out.push(cur);
      cur = '';
    }
    cur += line;
  }
  if (cur) out.push(cur);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Prompts

const SENSITIVE =
  'Leave out anything sensitive: health, relationships, money, work or family trouble, and anything that looks private or said in confidence.';

// Small models drift into corporate and engineering talk ("the critical infrastructure of the group").
const PLAIN =
  'Write like a friend roasting another friend at a bar: everyday words, short sentences, concrete and specific. ' +
  'No business-speak, no tech or engineering metaphors, no therapy-speak: never describe a person as infrastructure, a system, ' +
  'an asset, a pillar, a backbone, a catalyst, a force multiplier or a stakeholder, and never use words like leverage, bandwidth, ' +
  'synergy, engagement, dynamic, optimize, ecosystem, framework, deliverables or operational.';

/** Jargon the write-up is retried for (see PLAIN). */
const JARGON =
  /\b(infrastructure|backbone|bandwidth|leverag\w*|synerg\w*|stakeholders?|deliverables?|operational|optimi[sz]\w*|ecosystems?|framework|engagement|catalyst|force multiplier|mission[- ]critical|pillar|asset|key player|load[- ]bearing|throughput|output|metrics?|kpis?|roi|scalab\w*|core contributor|value[- ]add)\b/i;

const notesPrompt = (name: string, period: string) =>
  [
    `You are helping write a deadpan year-in-review for a group chat of friends${args.about ? ` (${args.about})` : ''}.`,
    `Below is a sample of messages written by one member, ${name}, ${period}. Each line is a date and one message; reactions from the others are in brackets.`,
    `Write private working notes about ${name}: sense of humour, recurring topics and obsessions, how they treat the others, typical tone and habits, running bits and catchphrases, what excites or annoys them.`,
    'Short bullet points, at most 150 words, in plain everyday words. Paraphrase; quote at most a few words.',
    SENSITIVE,
  ].join('\n');

const RESULT_SCHEMA = {
  type: 'object',
  properties: {
    spiritUnit: {
      type: 'object',
      properties: { name: { type: 'string' }, emoji: { type: 'string' }, why: { type: 'string' } },
      required: ['name', 'emoji', 'why'],
    },
    bodyPart: {
      type: 'object',
      properties: { name: { type: 'string' }, emoji: { type: 'string' }, why: { type: 'string' } },
      required: ['name', 'emoji', 'why'],
    },
    summary: { type: 'string' },
  },
  required: ['spiritUnit', 'bodyPart', 'summary'],
};

const finalPrompt = (name: string, takenUnits: string[], takenParts: string[]) =>
  [
    `You write entries for a group chat's year-in-review${args.about ? ` (${args.about})` : ''}. This entry is about ${name}.`,
    'Tone: deadpan and dry. Mix genuine compliments with gentle roasts. Never cruel.',
    PLAIN,
    'The flavour to aim for (about a made-up person): "Dave treats every group plan like a hostage negotiation and somehow always gets the last slice. ' +
      'Annoyingly, he is also the first to check on anyone having a bad week."',
    args.style ?? '',
    `Always call them ${name}, in the third person. Never write "you". Don't quote their messages.`,
    SENSITIVE,
    'Reply with JSON:',
    `- spiritUnit: an absurdist "unit" ${name} embodies: a person, creature, object, quantity or concept treated as a unit of measure or a force of nature (the genre: Andre the Giant, an elephant, a cubic metre of gravel, the definition of consciousness). name, one common emoji, and why: one or two deadpan sentences.`,
    `- bodyPart: if the group chat were one body, which part is ${name}? name, emoji (one of ${BODY_EMOJI.join(' ')}), and why: one or two deadpan sentences.`,
    `- summary: 3 or 4 sentences on ${name}'s personality and existence this year.`,
    takenUnits.length ? `Spirit units already taken by others, pick something else: ${takenUnits.join('; ')}.` : '',
    takenParts.length ? `Body parts already taken by others, pick a different one: ${takenParts.join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join('\n');

// ---------------------------------------------------------------------------------------------

interface Result {
  unit: { name: string; emoji: string; blurb: string };
  bodyPart: { name: string; emoji: string; blurb: string };
  summary: string;
}

const isEmoji = (s: string) => /^\p{Extended_Pictographic}/u.test(s) && [...s].length <= 3;
const tidy = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

function parseResult(raw: string): Result {
  const j = JSON.parse(raw);
  const unitEmoji = tidy(j.spiritUnit?.emoji);
  const partEmoji = tidy(j.bodyPart?.emoji);
  return {
    unit: { name: tidy(j.spiritUnit?.name), emoji: isEmoji(unitEmoji) ? unitEmoji : '🗿', blurb: tidy(j.spiritUnit?.why) },
    bodyPart: {
      name: tidy(j.bodyPart?.name),
      emoji: BODY_EMOJI.includes(partEmoji) ? partEmoji : '🦴',
      blurb: tidy(j.bodyPart?.why),
    },
    summary: tidy(j.summary),
  };
}

async function main() {
  if (!args.export?.length) fail('give at least one --export');
  if (!args.chat) fail('give --chat with (part of) the group chat name');

  const SQL = await initSqlJs();
  const engine = new Engine(SQL);
  for (const [i, p] of args.export!.entries()) {
    const res = await engine.importSignalJsonExport(linesOf(exportFile(p)), `export ${i + 1}`);
    console.log(`Loaded export ${i + 1}: ${res.messages.toLocaleString()} messages`);
  }
  const db = engine.db;

  const needle = args.chat!.toLowerCase();
  const chats = all<{ id: string; name: string }>(db, `SELECT id, name FROM conversation WHERE kind = 'group'`).filter((c) => c.name.toLowerCase().includes(needle));
  if (!chats.length) fail(`no group chat name contains "${args.chat}"`);
  const names = [...new Set(chats.map((c) => c.name))];
  if (names.length > 1) fail(`"${args.chat}" matches several different chats: ${names.join(', ')}. Be more specific.`);
  const ids = chats.map((c) => c.id);
  const inChats = `m.conversation_id IN (${ids.map(() => '?').join(',')})`;

  const latest = all<{ t: number }>(db, `SELECT MAX(m.sent_at) AS t FROM message m WHERE ${inChats}`, ids)[0]?.t ?? Date.now();
  const year = new Date(latest).getFullYear();
  const fromMs = startOf(args.from ?? `${year}-01-01`);
  const toMs = startOf(args.to ?? `${year}-12-31`) + 86_400_000 - 1;
  const scope = `${inChats} AND m.sent_at BETWEEN ? AND ?`;
  const params = [...ids, fromMs, toMs];
  const period = `from ${fmtDay(fromMs)} to ${fmtDay(toMs)} ${new Date(toMs).getFullYear()}`;

  // Everyone's messages with the number of reactions from other people.
  const rows = all<{ author: string; body: string; sent_at: number; reactions: number }>(
    db,
    `SELECT m.author_id AS author, m.body AS body, m.sent_at AS sent_at,
            (SELECT COUNT(*) FROM reaction r WHERE r.message_id = m.id AND r.reactor_id != m.author_id) AS reactions
     FROM message m WHERE ${scope} AND m.kind != 'deleted' AND m.body IS NOT NULL AND m.body != ''
     ORDER BY m.sent_at`,
    params,
  );
  const people = all<{ id: string; name: string; n: number }>(
    db,
    `SELECT p.id, p.display_name AS name, COUNT(*) AS n FROM message m JOIN person p ON p.id = m.author_id
     WHERE ${scope} GROUP BY p.id ORDER BY n DESC`,
    params,
  );
  const total = people.reduce((s, p) => s + p.n, 0);
  console.log(`${names[0]}: ${people.length} people, ${total.toLocaleString()} messages ${period}.`);

  const outFile = path.resolve(args.out!);
  const existing = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : {};
  const out = { blurbsByName: { ...(existing.blurbsByName ?? {}) }, personasByName: { ...(existing.personasByName ?? {}) } };
  const only = args.only ? new Set(args.only.split(',').map((s) => s.trim().toLowerCase())) : null;
  const todo = people.filter((p) => (only ? only.has(p.name.toLowerCase()) : !out.blurbsByName[p.name]));
  if (!todo.length) {
    console.log(`Nothing to do: everyone is already in ${path.relative(process.cwd(), outFile)}. Use --only to redo someone.`);
    return;
  }

  const save = () => {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
  };
  const takenUnits = () => Object.entries(out.personasByName).flatMap(([, v]: [string, any]) => (v?.unit?.name ? [v.unit.name] : []));
  const takenParts = () => Object.entries(out.personasByName).flatMap(([, v]: [string, any]) => (v?.bodyPart?.name ? [v.bodyPart.name] : []));

  for (const [k, p] of todo.entries()) {
    const started = Date.now();
    const msgs = rows.filter((r) => r.author === p.id).map((r) => ({ text: tidy(r.body.replace(/https?:\/\/\S+|\bwww\.\S+/gi, ' ')), sentAt: r.sent_at, reactions: r.reactions }));
    const picked = sample(msgs, BUDGET);
    const parts = batches(picked);
    const label = `[${k + 1}/${todo.length}] ${p.name}`;
    if (args['dry-run'] || !parts.length) {
      console.log(`${label}: ${p.n.toLocaleString()} messages, ${picked.length} sampled, ${parts.length} batch${parts.length === 1 ? '' : 'es'}${parts.length ? '' : ' (nothing to read: skipped)'}`);
      continue;
    }
    console.log(`${label}: ${picked.length} of ${p.n.toLocaleString()} messages in ${parts.length} batch${parts.length === 1 ? '' : 'es'}`);

    const notes: string[] = [];
    for (const [b, text] of parts.entries()) {
      process.stdout.write(`    reading batch ${b + 1}/${parts.length}… `);
      const t = Date.now();
      notes.push(await ollama(NOTES_MODEL, notesPrompt(p.name, period), text));
      console.log(`${Math.round((Date.now() - t) / 1000)}s`);
    }

    const rank = people.indexOf(p) + 1;
    const facts = [
      `${p.name} sent ${p.n.toLocaleString()} messages (${Math.round((p.n * 100) / total)}% of the chat, #${rank} of ${people.length}).`,
      `Reactions from others: ${msgs.reduce((s, m) => s + m.reactions, 0).toLocaleString()}.`,
    ].join(' ');
    process.stdout.write('    writing it up… ');
    let result: Result | null = null;
    for (let attempt = 0; attempt < 3 && !result; attempt++) {
      try {
        result = parseResult(await ollama(MODEL, finalPrompt(p.name, takenUnits(), takenParts()), `Stats: ${facts}\n\nNotes:\n${notes.join('\n\n')}`, RESULT_SCHEMA));
        if (!result.summary || !result.unit.name || !result.bodyPart.name) result = null;
        // Retry jargon, but keep the last try rather than lose the person.
        else if (attempt < 2 && JARGON.test([result.summary, result.unit.blurb, result.bodyPart.blurb].join(' '))) result = null;
      } catch {
        result = null;
      }
    }
    if (!result) {
      console.log('the model gave no usable answer; skipped (run again with --only to retry).');
      continue;
    }
    out.blurbsByName[p.name] = result.summary;
    out.personasByName[p.name] = { unit: result.unit, bodyPart: result.bodyPart };
    save();
    console.log(`done in ${Math.round((Date.now() - started) / 60000)} min`);
  }
  if (!args['dry-run']) console.log(`Saved to ${path.relative(process.cwd(), outFile)}. Load it in Create Wrapped -> Load settings.`);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));

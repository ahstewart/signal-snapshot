# CLAUDE.md

Signal Snapshot (www.signalsnapshot.com) is a client-side web app that turns a user's Signal message
history into analytics and "Wrapped"-style shareable summaries. The improvement roadmap is in
[docs/IMPROVEMENT_PLAN.md](docs/IMPROVEMENT_PLAN.md). Read it before you make structural changes.

## Hard constraints (non-negotiable)

- **No user data leaves the browser.** Do not add any network request that carries message data, names,
  IDs, keys or derived stats. No analytics SDKs, error reporters or third-party CDNs on pages that hold
  user data. The target audience is privacy-paranoid Signal users, and the claim on the welcome screen
  ("check the network tab") has to be literally true.
- **Never commit real chat data.** That covers exported JSON, snapshot payloads, user summaries/roasts,
  `.sqlite` files and screenshots. Tests use synthetic fixtures only. NOTE: the current tree breaks this
  rule: `frontend/src/utils/staticSnapshot.ts`, `userSummaries.ts`, `exportedJSON_2025_1.json`,
  `app/user_summaries.txt` and `app/merged_export_2_chats.json` contain real data, and
  `staticSnapshot.ts` is compiled into the public bundle. See Phase 0 of the plan.
- Decrypted Signal DBs also hold the user's Signal private keys (`identityKeys`, `sessions`, `preKeys`,
  `senderKeys`). Never read, display, log or export those tables.
- Don't `console.log` user data (names, message bodies, stats) outside `shouldDebugDb`-style guards.

## Commands

All frontend work happens in `frontend/`:

```bash
cd frontend
npm install
npm start            # dev server on :3000 (react-app-rewired / CRA 5)
npm run build        # production build -> frontend/build
npx tsc --noEmit     # type-check
npm run fixture      # generate the synthetic Signal DB -> test-fixtures/synthetic-signal.sqlite
npm run test:e2e     # Playwright (local Chrome, headless) against build/: run `npm run build` first
npm run deploy       # builds, then pushes build/ to gh-pages (CNAME www.signalsnapshot.com)
```

**Privacy enforcement:**
- `public/index.html` carries a strict **Content-Security-Policy** meta tag (`connect-src 'self'`, no
  third-party scripts).
- `e2e/privacy.spec.ts` fails if any request leaves the origin or the policy blocks anything.
- Never loosen the policy to make a feature work. Bundle the asset locally instead.
- Dev mode avoids `eval` source maps so the same policy holds there (`config-overrides.js`).

Debug flags (env, read at build time): `REACT_APP_DEBUG_DB`, `REACT_APP_DEBUG_EXPORT`, `REACT_APP_DEBUG_AWARDS`.

## Architecture (current state)

- **Stack:** React 18 + TypeScript, MUI 5, Recharts (plus chart.js in `UserStatsComparison.tsx`), sql.js
  (WASM SQLite), HashRouter. The build is CRA 5 via `react-app-rewired` (`config-overrides.js`).
  `config/webpack.config.override.js` is not wired in.
- **Data flow:** `App.tsx` reads the uploaded file into an `ArrayBuffer`. Effects call
  `loadUsers` / `loadDatabase` / `loadIndividualStats` in `utils/database.ts`. **Each call builds a new
  sql.js `Database` from the full buffer** and never closes it. A filter change re-parses the whole DB.
  Everything runs on the main thread.
- **`utils/database.ts`** holds every SQL query: KPIs, by-day and by-hour counts, awards
  (`awardQueries`), emotion rankings (`calculateEmotionRankings`) and individual stats. Filters are
  string-interpolated into SQL through `buildWhereClause` / `dateClauseForAlias`.
- **Decryption:** only plaintext SQLite works. `decryptDatabase()` (CryptoJS AES over the whole file)
  doesn't implement SQLCipher and can't decrypt a real Signal DB. Users get plaintext through the
  external `signal-decrypt` tool (binaries in `frontend/public/decrypt/`, key-finder source in
  `decrypt/decrypt_key.py`, Windows-only because of `win32crypt`).
- **Routes:** `/app/{summary,groupchats,oneonones,individual}` is the live app.
  `/s/:snapshotId/{groupchats,individual}` is snapshot mode, which renders `STATIC_SNAPSHOT` (hardcoded in
  `utils/staticSnapshot.ts`, merged with roasts from `utils/userSummaries.ts`). The snapshot ID isn't
  checked. `/snapshot` redirects to `HARDCODED_SNAPSHOT_ID`.
- **Export:** `utils/export.ts#createDashboardHtml` builds a standalone HTML file. The viewer is a
  hand-written duplicate of the dashboard inside a template string, compiled in the browser by Babel
  standalone. It loads React, MUI and Recharts from jsDelivr and fonts from Google, so it needs a network
  connection and doesn't share code with the main components.
- **AI:** the in-browser DistilBART summarizer was removed in Phase 0 because it fetched models from
  Hugging Face and a CDN. Per-person blurbs come from snapshot data (`userSummaries.ts`).
- **Unused or dead code:** `components/Home.tsx` (not routed). Packages `axios`, `lodash`, `node-fetch`,
  `file-saver`, `path-browserify` and `sql-wasm` aren't imported anywhere. `gh-pages` sits in
  `dependencies`.
- **`app/`** (Python) is not used by the frontend. `main.py`/`analytics.py` are an old FastAPI CSV
  prototype. `merge_dbs.py` (merges two Signal DBs, matching conversations by name), `chat_export.py`
  and `parse_by_user.py` (prepare per-user text for an external LLM) are one-off scripts with hardcoded
  paths.
- `frontend/build/` is not committed; it's deployed to the `gh-pages` branch. `.github/copilot-instructions.md`
  is outdated; trust this file over it.

## Signal Desktop schema gotchas

The schema changes between Signal versions. Check columns with `PRAGMA table_info` and don't assume
them (see `detectMessagesTimestampColumn`).

Reference dumps:
- **`frontend/schemas/signal_desktop_schema_2026.sql`**: the current one. `PRAGMA user_version` = **1910**,
  Dec 2026, 63 tables. It's a DB Browser TSV export of `sqlite_master`, one row per object.
- `frontend/schemas/decrypted_schema.sql`: 2025, UTF-16LE. Incomplete: it's missing many tables and
  includes the owner's hand-made views (`messages_clean`, `units`…). Don't diff against it to date
  features.

Tables worth using for analytics (in the 2026 schema):
- `message_attachments`: one row per attachment.
  - Useful columns: `attachmentType` ('attachment' | 'quote' | 'preview' | 'sticker' | 'long-message' |
    'contact'), `contentType`, `size`, `duration`, `flags`, `isViewOnce`.
  - `flags` follows Signal's AttachmentPointer flags: voice note = 1, GIF = 8. Verify before relying on it.
- `sticker_references` (+ `stickers.emoji`); `pinnedMessages`; `edited_messages`.
- `callsHistory`: mode, type, direction, status, `startedById`, `timestamp`, `endedTimestamp`.
- Polls live in `messages.json->'poll'`.
- `messages.isGroupLeaveEvent` marks members leaving a group.

**Key material: never read, import or export it.**
- Whole tables: `identityKeys`, `sessions`, `preKeys`, `kyberPreKeys`, `kyberPreKey_triples`,
  `signedPreKeys`, `senderKeys`, `key_transparency_account_data`, `groupSend*Endorsement`.
- `callLinks.rootKey` / `adminKey`.
- In `message_attachments`: `key`, `localKey`, `*LocalKey`, `digest`, `incrementalMac` and
  `transitCdnKey`. Select explicit columns from that table, never `*`.

- **Two ID spaces.** `conversations.id` is a local UUID. `conversations.serviceId` is the account's ACI.
  - `messages.sourceServiceId` is an **ACI**. Incoming and outgoing messages both have it; null means a
    system message.
  - `reactions.fromId` is a **conversation id**, not an ACI. `reactions.targetAuthorAci` is an **ACI**.
  - `mentions.mentionAci` is an ACI. `mentions.messageId` joins to `messages.id`.
  - Map between the two with `SELECT id, serviceId FROM conversations WHERE type='private'`.
- **Timestamps** are ms since epoch, in UTC.
  - `messages.sent_at` is the canonical send time.
  - `reactions.timestamp` is when the reaction was made. `reactions.messageReceivedAt` is when the
    *target message* arrived. Filter reactions by date on `timestamp`; current code wrongly uses
    `messageReceivedAt`.
- `json_extract(conversations.json, '$.messageCount')` is a **lifetime** count. For filtered views,
  count rows in `messages`.
- Group membership comes from `conversations.members` (space-separated). The current `memberCount`
  derives from it.
- Inserting into `messages` fires the `messages_on_insert` FTS trigger, which needs Signal's custom
  tokenizer. Drop the trigger before writing (see `app/merge_dbs.py`).

## Signal JSON export

The official "Export chat history" output is the primary ingestion target. Its format (Backups.proto as
JSONL, local integer IDs, no self ACI, no group id) is documented in
[docs/signal-export-format.md](docs/signal-export-format.md).

`node tools/export-structure.js <export-dir>` prints a structure-only summary of an export (field paths,
types, counts, no content). Use it to check format changes, and never read raw export content.

## Known analytics bugs (fix rather than copy)

- Times are shifted by a hardcoded `-7 hours` ("Pacific") in the SQL and `+7` in the `Dashboard` hourly
  chart, which ignores DST. `by_hour` is UTC.
- `hottest_newbie` hardcodes 2025 (`1735689600000`). The UI hardcodes "2025" and "Units 2025".
- `topUsersByMessageCount`, `topUsersByReactionCount` and `calculateEmotionRankings` ignore `dateRange`.
- `most_unique_emojis` ("The Fuzz") counts 📁 reactions. `gayest` and `putting_from_the_rough` are
  keyword counts. These are group in-jokes hardcoded into the general tool.
- Export passes `key = undefined`, so it only works on plaintext DBs.

## Conventions

- Keep processing client-side. Prefer bound parameters (`db.prepare(...).bind`) over string interpolation
  in any new SQL.
- New analytics should take `{conversationIds, dateRange, timezone}` and respect all three.
- Use the user's IANA timezone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) for hour and day
  bucketing. Don't hardcode offsets.
- Windows dev machine. The Bash tool is Git Bash; PowerShell is also available.

# CLAUDE.md

Signal Snapshot (https://ahstewart.github.io/signal-snapshot/; the old signalsnapshot.com domain is gone) is a client-side web app that turns a user's Signal message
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

All frontend work happens in `frontend/` (Vite 8, Vitest, Playwright):

```bash
cd frontend
npm install
npm start            # Vite dev server on :3000
npm run build        # PUBLIC build (no Wrapped builder): tsc --noEmit && vite build -> frontend/build
npm run build:local  # owner build WITH the Wrapped builder (vite --mode owner). Never deploy it.
npx tsc --noEmit     # type-check
npm test             # Vitest unit tests (src/**/*.test.ts, Node, synthetic data only;
                     #   the first run after a package.json change can flake: rerun once)
npm run fixture      # generate the synthetic Signal DB -> test-fixtures/synthetic-signal.sqlite
npm run test:e2e     # build:local, then Playwright (local Chrome, headless) against build/
npm run deploy       # public build + scripts/check-public-build.cjs, then pushes build/ to gh-pages
node scripts/personality.mjs --export <dir> [--export <dir>] --chat "<name>"  (npm run personality: PowerShell drops the --)
                     # local AI write-ups (spirit unit, body part, summary) via Ollama on 127.0.0.1 only;
                     #   writes src/local/personality.json for Create Wrapped -> Load settings.
                     #   Prints names and counts only, never message text or results. Not part of the app.
```

**Privacy enforcement:**
- `vite.config.ts` injects a strict **Content-Security-Policy** meta tag into `index.html`
  (`connect-src 'self'`, no third-party scripts). Dev uses a slightly looser policy for HMR only.
- The analytics worker is started from a `blob:` URL (`src/worker/client.ts`) so it **inherits** the
  page CSP. A worker loaded from a plain URL would get no policy on GitHub Pages. Keep it that way.
- `e2e/privacy.spec.ts` fails if any request leaves the origin, if the policy blocks anything during
  normal use, or if the worker can fetch another origin.
- Never loosen the policy to make a feature work. Bundle the asset locally instead.

Debug flags (env, read at build time): `VITE_DEBUG_DB`, `VITE_DEBUG_AWARDS`.

**Hosting:** the build is path-agnostic (`base: './'`, hash routing, URLs resolved against
`document.baseURI`), so it works at a domain root or under `/<repo>/`. `VITE_SITE_URL` (default in `vite.config.ts`) only
feeds canonical/Open Graph tags. There is no CNAME: the signalsnapshot.com domain was lost, so never re-add it
or link to it (whoever owns it now controls those links).

## Architecture (current state)

- **Stack:** React 18 + TypeScript, MUI 5, Recharts, sql.js (WASM SQLite), Comlink, HashRouter, Vite.
- **`src/core/`**: the analytics engine. Pure TS, so it runs in the worker and in Vitest.
  - `schema.ts`: the **canonical schema** (person, conversation, conversation_member, message, reaction,
    mention, event, source). Every importer writes into it, and every metric reads only from it.
    - `event` holds group/profile events (rename, leave, remove, add, timer, profile change) as who/when
      only, never the new names or values. Only the JSON importer fills it so far.
    - `person.id` = ACI.
    - `conversation.id` = `group:<groupId>` | `direct:<ACI>`.
    - `message.id` = `<conversation>|<author>|<sent_at>`, so the same message from two sources merges.
  - `importers/signalDesktopSqlite.ts`: plaintext Signal Desktop DB -> canonical. It reads only
    conversations/messages/reactions/mentions/edited_messages and explicit non-key columns of
    message_attachments.
  - `metrics.ts`: all stats. Every function takes `Filters {conversationIds, startMs, endMs, timeZone}`
    and uses bound parameters only. Local hour/day buckets come from SQL UDFs (`local_hour`, `local_day`,
    `local_dow`) backed by `time.ts`, which is DST-correct. Awards carry their own
    title/suffix/description. Group in-jokes are `customAwards` (keyword or emoji), never hardcoded.
    Reaction rankings: Funniest, Most loved and Most shocking rank by the average number of those
    reactions on a person's messages that got at least one (ties: bigger total), times a small handicap for people
    below the group's average message count, (messages / average)^`SMALL_SAMPLE_EXPONENT` (0.2), capped at 1. The others (disliked, thirsty, randy) score = reactions per message × log10(messages + 1), so regulars
    weigh a little more. No minimum. The owner tried a shrunk rate and a 50-message cut-off and preferred neither. Cards show reactions per 100 messages and call the rest "a formula".
  - `engine.ts`: one long-lived canonical DB, multiple sources (`message.sources` bitmask).
- **`src/worker/`**: `analytics.worker.ts` exposes the engine over Comlink. `client.ts` creates the
  worker (blob bootstrap) and passes the absolute WASM URL. The uploaded file is transferred once and
  parsed once. Filter changes only re-query.
- **UI:**
  - `App.tsx` holds the filters: the period comes from `FilterBar` (all time / year / custom, in the
    user's IANA zone), and conversation/person selection from the pages.
  - Pages call the worker client and ignore stale responses.
  - `AnalyticsData` keeps the legacy shape plus `meta`. `meta.hourBuckets === 'local'` distinguishes
    engine output from the legacy static snapshot, which used UTC hours shown as Pacific time.
- **Decryption:** only plaintext SQLite works. Encrypted files get a clear error. The recommended input
  is Signal's own JSON chat export (`importers/signalJsonExport.ts`); the Desktop DB route uses the
  external `signal-decrypt` tool (binaries in `frontend/public/decrypt/`). In-browser SQLCipher is deferred.
- **Multiple sources:** `ImportPanel` / `SourcesDialog` add files on top of each other. `core/merge.ts`
  merges groups automatically when sources share messages, and otherwise suggests matches (members +
  title) in `MergeDialog` for the user to confirm.
- **Routes:**
  - **Wrapped creation is local-only** (owner's decision: the Wrapped is for their group). The builder
  route, its "Create Wrapped" links and `components/{SnapshotBuilder,PersonaEditor,personas}` exist
  only when `__WRAPPED_BUILDER__` is true (`npm start`, `build:local`; set in `vite.config.ts`). The
  public build compiles them out, and `predeploy` fails if any builder string is in `build/`. Keep
  builder-only code (in-jokes, the persona catalog) out of `src/viewer/`, which ships publicly.
- **`frontend/src/local/` is gitignored** and holds the owner's private builder defaults. Today that's
  `award-names.json` (`{ awardKey: { title, description } }`), the starting `awardOverrides` for every
  Wrapped, and `custom-awards.json` (`[{ title, type, values }]`), the starting custom awards (keyword awards
  count whole-word uses in any case; `"type": "points"` awards have `rules` instead of `values`, see `PointRule` in
  `core/types.ts`, and rank by points per 100 messages). `wrapped-extras.json` (`{ quizTitle, duos: [["Bonnie", "Clyde"], …], disabledAwards: ["award_key", …] }`) sets which awards start unticked, the quiz score title and
  each person's partner-in-crime duo ("the Clyde to <name>'s Bonnie", one per person in order). Put group in-jokes there, never in tracked code. The deploy check also fails if any string from
  it shows up in the public build.
- `/app/{summary,groupchats,oneonones,individual,snapshot}` is the live app. `snapshot` is the
    Wrapped builder (`components/SnapshotBuilder.tsx`).
  - `/w/:id/:key` opens a published Wrapped: it fetches `snapshots/<id>.snap` from the same origin and
    decrypts it with the key from the URL fragment (never sent to a server).
  - `/open` opens a `.snapshot` file locally.
  - `/s/:snapshotId/{groupchats,individual}` is the legacy 2025 snapshot mode, rendering
    `STATIC_SNAPSHOT` (`utils/staticSnapshot.ts` + `utils/userSummaries.ts`).
- **Code splitting:** `main.tsx` routes `/w/...` and `/open` to a lazy viewer chunk, and everything else to a
  lazy `App`. Viewer code must not import `worker/client` or `core/engine`; an e2e test checks recipients
  never load the worker or WASM. `utils/staticSnapshot` is a dynamic import.
- **Wrapped (snapshots v2):**
  - `core/snapshot/build.ts` turns the canonical DB into a `SnapshotBundle`: pseudonymous ids (`p1`,
    `c1`), no ACIs/group ids/phone numbers, only the chosen chats and period. Quotes and signature words (`core/words.ts`) are opt-in and reviewed in the builder.
    Award titles/descriptions can be renamed per Wrapped (`awardOverrides`); the engine defaults in
    `AWARD_DEFS` stay unchanged.
    `excludedPeople` leaves people out as if they had never been in the chat (`core/snapshot/exclude.ts`:
    deletes their messages, reactions, mentions, events and quotes inside a savepoint that is always rolled
    back). The builder's award preview uses the same path (`engine.analytics(..., { excludedPeople })`).
    The story has up to 6 quizzes (`quiz` cards in `storyCards.ts`: who sent the most, busiest single day,
    chattiest duo, top reaction, top of Funniest, an award without its own card), each before the card that gives it
    away, with deterministic options. After the group cards, before "Who are you?", `quizScoreCard` shows the
    viewer's score as a shareable card (title: `meta.quizTitle`); it names nobody, since no name is picked yet. Their personal cards include a Signal Soulmate card (who they trade the most
    back-and-forths with, subtitled with their duo from `bundle.duos`) and, when the creator added one, their
    blurb ("Your year in a nutshell", `plain` so free text never parses as labels) right before their words of wisdom. Every included award shows on the Explore and People tabs; only up to 10 starred ones
    (`meta.featuredAwards`, defaults in `core/snapshot/featured.ts`) get their own story card.
    Tests in `snapshot.test.ts` check nothing else leaks; keep them passing when adding fields.
  - `core/snapshot/codec.ts`: `.snap` = AES-256-GCM(gzip(JSON)), key in the link; `.snapshot` = plain
    gzip for files shared directly.
  - `src/viewer/` renders a bundle with no worker or DB: `StoryMode` (tap-through cards; the card
    list itself is built by the pure, tested `storyCards.ts`, which must not import React/MUI),
    `CubeExplorer` (person × day × hour data), `PersonView`, `insights.ts` (streaks, badges, duos;
    pure and unit-tested), `shareCard.ts` (PNG via Canvas 2D; cards get a mini bar chart from `card.chart` and background shapes from `BLOBS` in `format.ts`, drawn the same on screen and in the PNG; `noteCollapsed` notes (ranking formulas) sit behind a "Show how this is calculated" button and are left out of the PNG; `fmtRange(meta, cube.days)` pulls the shown period in to the days that have messages), `ExploreView` (+ `CubeExplorer`
    filters) and `rankings.ts` (ranking titles/notes shared by story and Explore). `ui.tsx` holds the
    coloured `Section`/`Tiles`/`Stat` blocks both pages use. The story ends by asking "Who are you?"
    and then shows that person's cards (`buildPersonalCards`), including how they compare to everyone
    else (`compare.ts`: most extreme stats vs. the others' average, #1/#2 or last only, ties say "Joint"). Optional spirit units, animal
    doppelgängers and words of wisdom come from `components/personas.ts` (builder-only): catalogs plus
    an arbitrary-stat assignment over `viewer/personStats.ts` (`components/PersonaEditor.tsx` for edits and uploaded pictures)
    and stores resolved in `bundle.personas`. The viewer never re-assigns. Pictures are emoji or
    uploaded `data:` JPEGs, never fetched. Avoid emoji newer than Emoji 12, which Windows 10 can't
    draw. The viewer no longer uses `components/Dashboard`
    (that stays for the live app and the legacy `/s/` page). New bundle
    fields must be optional so older `.snap` files keep opening.
  - Publishing = make the Wrapped with `npm start`, drop the downloaded `.snap` into
    `frontend/public/snapshots/` and `npm run deploy`. The viewer (`/w/`, `/open`) stays public.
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
    *target message* arrived. Filter reactions by date on `timestamp`.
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

## Legacy analytics bugs (fixed in `src/core`; don't reintroduce)

The pre-2026 `utils/database.ts` (deleted) had these. The engine has tests for each one.
- A hardcoded `-7h`/`+7h` "Pacific" shift that ignored DST. Bucket with the `local_*` UDFs instead.
- Reactions dated by `messageReceivedAt`. Use `reactions.timestamp` (canonical `reaction.reacted_at`).
- Top users and emotion rankings ignored the date range.
- `hottest_newbie` hardcoded 2025.
- "Unique emojis" counted 📁 reactions.
- `gayest`/`putting_from_the_rough` were in-jokes. They're now `customAwards`.

Still legacy: snapshot mode (`/s/...`) shows "2025"/"Units 2025" titles and the old award names.
That's intentional for the 2025 static snapshot; new Wrapped use `/w/...`.

## Conventions

- Keep processing client-side. Prefer bound parameters (`db.prepare(...).bind`) over string interpolation
  in any new SQL.
- New analytics should take `{conversationIds, dateRange, timezone}` and respect all three.
- Call everyone by name, including the person who made the export: never "You"/"me". Anyone in the
  group may be reading a Wrapped. Fallback names live in `core/importers/names.ts`. The one exception
  is the card labels after a viewer picks their own name in the story ("Your spirit unit"); the
  text on those cards still uses the name, because those cards are also saved as share images.
- Use the user's IANA timezone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) for hour and day
  bucketing. Don't hardcode offsets. A Wrapped can give people who live elsewhere their own zone (`Filters.personTimeZones`):
  the `local_*` UDFs take `(ms, zoneSpec(f), m.author_id)`, and story cards that mention a time of day say which zone.
- Windows dev machine. The Bash tool is Git Bash; PowerShell is also available.

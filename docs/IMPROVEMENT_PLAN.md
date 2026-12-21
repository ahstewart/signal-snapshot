# Signal Snapshot: Analysis & Improvement Plan

_Written 2026-12-19. Companion to [CLAUDE.md](../CLAUDE.md)._

## 1. Goals (from the owner)

1. **Easy ingestion.** It should be trivial to get Signal data into the app and see rich analytics.
2. **Strictly client-side.** No user data ever reaches a server.
3. **Shareable snapshots.** Pick conversation(s) and a date range, then produce a "Wrapped"-style yearly
   summary the whole group can open, plus per-person views they can explore.
4. **Multiple sources** (nice to have). Merge several Signal DBs or exports.

## 2. Current state

### What works

- The main pipeline works end to end for a **plaintext** Signal Desktop SQLite file: upload, sql.js
  queries, MUI/Recharts dashboards (summary, group chats, 1:1s, individual stats), awards and emotion
  rankings.
- Last year's snapshot shipped and the group used it. The award and ranking ideas (funniest, most loved,
  lurker, night owl…) are good Wrapped content worth keeping.
- `tsc --noEmit` passes, and mobile responsiveness work has been done.

### Critical: privacy problems

| # | Finding | Evidence | Severity |
|---|---------|----------|----------|
| P1 | **The group's real data ships to every visitor of signalsnapshot.com.** `App.tsx` statically imports `STATIC_SNAPSHOT`, so names, message text ("most popular message") and the full per-person roasts (health, sex, workplace details about named people) are in `main.*.js`, whatever route a visitor opens. | `grep "Absolute Units" frontend/build/static/js/main.f166e292.js` matches; 9 MB sourcemaps are also published | **Critical** |
| P2 | **The same data is in git history** (`staticSnapshot.ts`, `userSummaries.ts`, `exportedJSON_2025_1.json`, `app/user_summaries.txt`, `app/merged_export_2_chats.json`, across 7 commits). If the GitHub repo is public, deleting the files isn't enough: history has to be rewritten. | `git log -- <files>` | **Critical** |
| P3 | **Google Analytics (gtag `G-MHFTP0X32S`) loads on the app page**, while the README says "No Tracking" and the welcome dialog tells users to check the network tab for requests. It sends no message data, but it's a third-party script running next to decrypted messages, and it makes the privacy claim false. | `public/index.html:59-63`, `src/gtag.ts` | High |
| P4 | Other third-party network requests: the AI model downloads from Hugging Face; the exported HTML pulls React/MUI/Recharts/Babel from jsDelivr and fonts from Google. Recipients of a snapshot make CDN requests, and a compromised CDN would run code next to the data. | `utils/ai.ts`, `utils/export.ts` | Medium |
| P5 | The recommended workflow asks users to download and run **~78 MB unsigned executables** and then keep a **fully decrypted DB on disk**. That DB includes their Signal private keys (`identityKeys`, `sessions`, `preKeys`). Paranoid users are right to refuse. | `public/decrypt/*`, schema dump | High (UX + trust) |
| P6 | Debug `console.log` of user data in snapshot mode. | `App.tsx:108-110, 249-289` | Low |

### Functional and engineering problems

- **In-browser decryption doesn't work.** `decryptDatabase()` runs CryptoJS AES over the whole file,
  using a random IV per chunk and guessing key sizes and modes. SQLCipher is page-based (see §4.2), so
  this can never succeed. The upload then uses `window.prompt` for a key, and export ignores the key
  entirely.
- **Performance.** Every `loadDatabase` / `loadUsers` / `loadIndividualStats` call builds a new sql.js
  database from the full buffer and never closes it. Changing a filter re-parses the DB; exporting N users
  copies the DB N times. All of it runs on the UI thread.
- **Analytics correctness:**
  - Hardcoded UTC-7 "Pacific" time (wrong half the year because of DST), and the hourly chart is UTC
    shifted by +7.
  - `hottest_newbie` is hardcoded to 2025, and the UI to "2025" / "Units 2025".
  - Reactions are date-filtered on `messageReceivedAt`, the target message's time, instead of
    `reactions.timestamp`. A January reaction to a December message lands in the wrong year.
  - Top-user lists and all six emotion rankings ignore the date range, so a "2026" snapshot would include
    lifetime data.
  - "Most unique emojis" actually counts 📁 reactions.
  - Group in-jokes (`gayest` = "happy", `putting_from_the_rough` = "balls", "The Fuzz") are hardcoded
    into the general-purpose tool.
  - The user list is deduped by display name, so two people with the same name collapse into one.
- **Two copies of every view.** The exported HTML holds a ~600-line hand-maintained copy of the dashboard
  inside a template string, compiled in the browser with Babel. Snapshot mode in the main app is a third
  rendering path. Every UI change has to be made in two or three places.
- **SQL built by string interpolation** everywhere. The IDs are mostly UUIDs, so this is low risk today,
  but it's fragile.
- **Tooling.** Create React App is deprecated, and `react-app-rewired` plus Node polyfills are leftovers
  from the CryptoJS/transformers era. Six unused npm deps, two chart libraries, and an unrouted
  `Home.tsx`. `frontend/build/` and 6×78 MB binaries are committed (`.git` is 276 MB). No tests.
- **Leftover server code.** The FastAPI app in `app/` contradicts the client-only story. The useful
  scripts there (`merge_dbs.py`, `chat_export.py`, `parse_by_user.py`) are one-offs with hardcoded paths,
  and they show the real workflow from last year: merge two DBs → export one chat → split by user →
  external LLM → paste roasts into source code. The new design should make that workflow a feature.
- **AI summary.** DistilBART is a news summarizer. It does poorly on chat logs and adds a large download.
  The real personality blurbs came from an external LLM and were pasted in by hand.

## 3. Key discovery: Signal now has an official chat export

Since 2026, Signal Desktop and Android include **Settings → Chats → Export chat history**, and iOS has
it since 8.35. It writes an **unencrypted, machine-readable JSON** copy of **all chats**, with media
optional. Disappearing messages are excluded, and you can't export a single chat.
([aboutsignal: JSON export on all platforms](https://aboutsignal.com/news/exporting-signal-chats-in-json-format/),
[Desktop commit c4378d9](https://github.com/signalapp/Signal-Desktop/commit/c4378d9c248f684a6c18c764fcf89995e9ff0e3d))

**This should become the primary ingestion path.** It removes key extraction, decryption, executables and
DB schema drift in one step, and it works for **phone users**, who are most group-chat members.

**Format confirmed 2026-12-19.** It is Signal's backup protobuf (`Backups.proto`) as JSON lines. It
carries reactions with their own timestamps, quotes, mentions, edits (`revisions`), deletions, polls with
voters, attachments (type, size, duration, GIF and voice-note flags), link previews and group membership
changes. See [signal-export-format.md](signal-export-format.md). Findings that affect the design:
- IDs in the export are **local integers**. People are identified by ACI. The **self ACI is not exported**
  and has to be inferred.
- **Groups have no exported id.** Match them across sources by message overlap on `(author ACI, dateSent)`,
  then by member set, then by title.
- **Coverage is per device.** The sample Desktop export covers only **2026-05-01 → ~2026-10-31** (last
  received message). A full-year Wrapped probably needs a phone export, or several sources merged.
  Multi-source import moves from "nice to have" to the **critical path**.

## 4. Target architecture

```
┌──────────────── Ingestion (Web Worker) ─────────────────┐
│ Signal JSON export (.json/.zip)  ──┐                    │
│ Desktop db.sqlite + key (SQLCipher)┼─► Importers ──► Canonical SQLite (in-memory)
│ Plaintext db.sqlite (legacy)     ──┘    (dedupe/merge)    persons, conversations,
└──────────────────────────────────────────────────────────┘ messages, reactions, mentions…
                                                    │
                     Metrics engine (registry, params: convos, dateRange, tz)
                                                    │
                ┌───────────────────────────────────┴──────────────────┐
           Live app (explore)                          Snapshot builder (curate → bundle)
                                                                       │
                                     SnapshotBundle JSON (aggregates + opt-in highlights)
                                     ├─ encrypted link   (blob on static host, key in URL #fragment)
                                     ├─ .snapshot file   (open in public viewer)
                                     └─ single-file HTML (offline, zero network)
                                     all rendered by the SAME viewer components
```

### 4.1 Canonical data model (the core change)

All importers normalize into **one schema the app owns**. Analytics only ever query this schema, so Signal
version drift is handled in importers alone, and multi-source merge comes almost free.

```sql
person(id TEXT PRIMARY KEY,          -- ACI (service id); fallback: stable hash of e164/profile key
       display_name TEXT, is_self INTEGER)
conversation(id TEXT PRIMARY KEY,    -- group id for groups, person ACI for 1:1
       kind TEXT CHECK (kind IN ('group','direct')), name TEXT)
conversation_member(conversation_id, person_id)
message(id TEXT PRIMARY KEY,         -- hash(conversation_id, author_id, sent_at)
       conversation_id, author_id, sent_at INTEGER,   -- ms UTC
       body TEXT, kind TEXT,         -- text|media|sticker|voice|gif|poll|system…
       attachment_count INTEGER, quote_author_id, quote_sent_at,
       edited INTEGER, sources INTEGER)  -- bitmask of which imports contained it
reaction(message_id, reactor_id, emoji, reacted_at INTEGER)
mention(message_id, person_id)
import_source(id INTEGER PRIMARY KEY, kind, label, imported_at, message_count)
```

**Why the merge key is reliable:** in the Signal protocol a message is identified by **(author ACI, sent
timestamp)**. Quotes and reactions reference messages exactly that way (`targetAuthorAci` +
`targetTimestamp`). Two exports of the same chat from different devices produce the same key, so
dedupe needs no heuristics. `app/merge_dbs.py`, by contrast, matched conversations by **name**, which
breaks when a group is renamed.

Explicitly **not** imported: key material, sessions, sender keys, raw attachment bytes (counts and types
only), and disappearing-message content.

### 4.2 Ingestion paths, in priority order

**A. Official JSON export (default, recommended in UI).**
1. In Signal: Settings → Chats → Export chat history, without media.
2. Drag the export onto the page.
3. A streaming parser in a worker (JSONL line-by-line, or `JSON.parse` per chunk) fills the canonical DB.

No keys and no tools. Works for exports from Android and iOS too.

**B. Encrypted Desktop DB, decrypted in-browser (power users, older history).** This replaces the 78 MB
binaries.

*Step 1: get the key.* Three cases:
- **Legacy installs.** `config.json` holds a plaintext `key`. Upload `config.json` and you're done.
- **safeStorage installs (2024+).** `config.json` holds `encryptedKey`, protected by the OS. The browser
  can't call DPAPI or the macOS Keychain, so the user runs **one short, readable command** that prints
  a secret. The browser does all remaining crypto with WebCrypto.
  - Windows (works in stock PowerShell 5.1) prints the DPAPI-unwrapped master key from `Local State`:
    ```powershell
    Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String((Get-Content "$env:APPDATA\Signal\Local State" -Raw | ConvertFrom-Json).os_crypt.encrypted_key); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b[5..($b.Length-1)],$null,'CurrentUser'))
    ```
    The browser then AES-256-GCM-decrypts `encryptedKey` (`v10` | 12-byte nonce | ciphertext | 16-byte
    tag). This is the same logic as `decrypt/decrypt_key.py`, moved to WebCrypto.
  - macOS prints the Keychain password:
    ```
    security find-generic-password -ws "Signal Safe Storage"
    ```
    The browser then runs PBKDF2-SHA1 (salt `saltysalt`, 1003 iterations, 16-byte key) and AES-128-CBC
    with an IV of 16 spaces.
  - Linux: `v10` uses the fixed password `peanuts`; `v11` needs `secret-tool lookup …`. PBKDF2 runs 1
    iteration.
  - *Verify every scheme against the current Signal-Desktop / Electron `os_crypt` source before shipping.*
    Third-party references: [bepaald/get_signal_desktop_key_mac](https://github.com/bepaald/get_signal_desktop_key_mac),
    [signalbackup-tools Windows key code](https://sources.debian.org/src/signalbackup-tools/20250313.1-1/desktopdatabase/getkeyfromencrypted_win.cc),
    [Windows walkthrough](https://stolenfootball.github.io/posts/research/2025/signal_windows_decryption).

*Step 2: decrypt the SQLCipher pages in a worker.* Signal uses SQLCipher 4 with a raw 32-byte key:
- 4096-byte pages, each with an 80-byte reserve (16-byte IV + 64-byte HMAC-SHA512).
- Page 1 starts with a 16-byte salt.
- Each page is decrypted with AES-256-CBC, no padding (e.g. `@noble/ciphers`), and the
  `SQLite format 3\0` header is restored. That yields a plaintext DB **in memory only**, ready for the
  importer.
- Wrong-key detection: check that the decrypted page-1 header fields are valid. HMAC verification is
  optional.
- Alternative: the SQLite3MultipleCiphers WASM build, which reads SQLCipher natively
  ([release notes](https://github.com/utelle/SQLite3MultipleCiphers/releases/tag/v1.8.1)). Larger and
  harder to audit, so prefer the ~150-line page decryptor.

*Step 3: file selection.* The user picks `db.sqlite` + `config.json` (+ `Local State` on Windows). Tell
users to **quit Signal first**, because recent messages sit in `db.sqlite-wal` until checkpoint. Applying
WAL frames ourselves is a later enhancement. Note that Chromium's File System Access API likely blocks
directory pickers inside `%APPDATA%`; use plain multi-file `<input>` and test it.

**C. Plaintext SQLite (legacy).** Keep it, routed through the same importer.

### 4.3 Runtime

- **One worker owns the canonical DB.** Use Comlink for typed RPC. Import once and query many times, with
  bound parameters only. The UI thread never touches SQL.
- Keep **sql.js**: it doesn't need COOP/COEP headers, which GitHub Pages can't set. The canonical DB is far
  smaller than Signal's DB (no FTS tables, keys or JSON blobs).
- Optional, opt-in **local persistence** (OPFS) so users don't have to re-import every visit. It needs a
  prominent "Forget all data" button and is off by default.
- **Content-Security-Policy meta tag:** `default-src 'self'; connect-src 'self' blob:; img-src 'self'
  blob: data:; script-src 'self' 'wasm-unsafe-eval'`. This turns "no data leaves your browser" from a
  promise into something the browser enforces, and users can verify it with view-source.
- Ship as a **PWA that works offline**, so users can load it, turn off Wi-Fi, and then import.

### 4.4 Metrics engine

- A registry of metric definitions:
  `{ id, title, description, compute(db, {conversationIds, dateRange, tz}), format }`. Awards, rankings,
  KPIs and per-person cards are all metrics. All of them respect all three filters by construction.
- **Timezone:** default to the browser's IANA zone and let the snapshot creator pick one. Bucket hours and
  weekdays in JS with `Intl` (or a SQLite UDF), not with fixed offsets.
- **Configurable "custom awards":** keyword counts, specific-emoji counts and per-group award names live in
  the **snapshot config**, not the code. Your group's in-jokes stay in your group.
- Fix the bugs listed in §2. Add golden tests per metric against synthetic fixtures.
- New Wrapped-grade analytics, mostly cheap once the canonical model exists:
  - Weekday×hour heatmap; monthly trend; busiest day ever; longest daily streak; year-over-year deltas.
  - Conversation starters (first message after ≥N hours of silence); median reply latency; "who replies
    to whom" network (quotes, mentions, adjacency).
  - Top words, phrases and emoji per person (stopword-filtered, TF-IDF "words that are *yours*").
  - Media, GIF, sticker, voice-note and poll counts; link domains shared; edits; most-quoted message.
  - Percentile badges ("top 5% night owl in the chat") so every member gets something to brag about.

## 5. Snapshots v2 (the Wrapped feature)

### 5.1 Compare delivery options

| Option | Recipient UX | Privacy | Verdict |
|---|---|---|---|
| Compile data into the site bundle (last year) | Tap link → works | **Every visitor downloads it, and it sits in git** | Retire |
| Self-contained HTML file sent in the chat | Good on desktop; **unreliable on phones** (iOS Quick Look won't run JS, Android file handling varies) | Excellent: zero network if fully inlined | Keep as the archival/offline option |
| `.snapshot` file + public viewer page | Save attachment → open signalsnapshot.com → pick file | Excellent: the file never leaves devices | Good fallback, no hosting needed |
| **Encrypted blob + key in URL fragment** | **Tap link → works**, on any device | Host stores only ciphertext. The key is in `#…`, which browsers never send to servers; you share the link inside Signal itself | **Recommended primary** |

**How the encrypted link works:**
1. The builder produces `SnapshotBundle` JSON, compresses it with gzip (`CompressionStream`), and encrypts
   it with AES-256-GCM under a random key. Output: `<id>.snap` (opaque bytes).
2. You put `<id>.snap` on any static host. The simplest is `public/snapshots/` in this repo on GitHub
   Pages: no backend, and the app itself never uploads anything.
3. The link is `https://www.signalsnapshot.com/#/s/<id>/<base64url-key>`. The route lives in the fragment
   (HashRouter), so neither GitHub nor anyone else sees the key. The viewer lazily fetches the blob and
   decrypts it locally.
4. Optional: a passphrase-wrapped key (PBKDF2) for an extra factor, plus per-person deep links
   `…/p/<person-slug>`.

### 5.2 SnapshotBundle format

A versioned JSON document (`schemaVersion`) that holds:
- `meta`: title, year/date range, timezone, conversation names, created-at, theme.
- `people`: id, display name, optional avatar color.
- `aggregates`: a small **pre-aggregated cube**:
  - message counts per person × day × conversation;
  - a reaction matrix person × person × top emoji;
  - hour×weekday per person;
  - word and emoji tops.

  This lets recipients **explore interactively** (filter by person, month or chat) in the viewer without
  any raw messages in the bundle. That covers the "customized analysis for them to look into" goal.
- `awards`, `rankings`, `cards`: precomputed metric outputs.
- `highlights`: **opt-in only**. Quoted messages such as "most popular message", each one shown in a
  review screen before export, with redact and remove controls.
- `blurbs`: per-person text (the roasts), written or imported by the creator.

### 5.3 Builder UX (in the live app)

1. Pick conversation(s) and date range. Presets: "This year", "Last year".
2. Pick a timezone and theme. Enable/disable awards; add custom keyword/emoji awards.
3. **Personality blurbs:**
   - The app generates a per-person "prompt pack" (that person's messages, local download).
   - You run it through the LLM of your choice **outside the app**, a step you take deliberately and
     outside the app's guarantee.
   - You paste the results back.
   - This replaces `chat_export.py` → `parse_by_user.py` → pasting into `userSummaries.ts`.
4. **Review screen:** "This snapshot contains: N people, aggregates, these 7 quoted messages, these
   blurbs." Every item can be toggled.
5. Export: encrypted link (+ download `.snap`), `.snapshot` file, or single-file HTML.

### 5.4 Viewer UX

- **Story mode** (mobile-first, swipeable full-screen cards, Wrapped-style): group intro → big numbers →
  awards → rankings → "pick yourself" → your personal card stack.
- **Explore mode:** the dashboard over the aggregate cube.
- **Share card as PNG** (html-to-image, local) so people can post their card back into the chat.
- **One component library** for the live app, the hosted viewer and the single-file HTML export. The HTML
  export is a separate Vite entry built with `vite-plugin-singlefile`, with the bundle JSON inlined. No
  CDNs, no Babel-in-browser.

## 6. Multiple sources

The canonical model and the (author, sent_at) key make merging a core feature rather than a stretch goal.
The import screen lists sources ("Desktop DB, Jan–Jun", "Android export, full"), shows overlap stats, and
lets the user remove a source. Typical uses:
- Desktop DB plus phone export, to recover history from before Desktop was linked.
- Two Desktop installs.
- Several members' exports, to fill gaps.

It only needs a **sources table and a dedupe upsert**, so plan it into Phase 2.

## 7. Roadmap

### Phase 0: Privacy triage. Done 2026-12-20 (branch `improvements`), except the items the owner deferred.
- [ ] *(deferred by owner)* Remove the `STATIC_SNAPSHOT` import and snapshot routes from the bundle, then
      redeploy.
- [ ] *(deferred by owner)* Remove the real-data files from the tree, and decide on a history rewrite
      (`git filter-repo` plus a force-push). The repo is public.
- [x] `.gitignore` rules for Signal data (`*.sqlite`, `*.db`, `*.jsonl`, `signal-export*/`, test fixtures).
- [x] Remove Google Analytics. Also removed the DistilBART summarizer, which fetched from Hugging Face and
      a CDN.
- [x] Stop publishing sourcemaps, and stop committing `frontend/build/`. Deploy stays `npm run deploy` →
      gh-pages.
- [x] Strict CSP meta tag. Synthetic fixture generator (`scripts/make-fixture-db.js`). Playwright privacy
      e2e test (`e2e/privacy.spec.ts`), pulled forward from Phase 1.

### Phase 1: Foundation (~1 week): done 2026-12-20
- [x] Migrate CRA → Vite (Vite 8, Vitest, Playwright). Dropped `react-app-rewired`, polyfills, CryptoJS,
      chart.js and the unused deps. Recharts is the only chart library.
- [x] Add a worker plus Comlink with a single long-lived DB (`src/worker`). The worker starts from a
      `blob:` URL so it inherits the page CSP; the e2e test proves a cross-origin fetch from it is blocked.
- [x] Canonical schema plus a plaintext Signal Desktop importer (`src/core`). Re-importing merges by
      `conversation|author|sent_at`.
- [x] Port the metrics, fixing the timezone/DST, date-range, reaction-timestamp, hardcoded-year and 📁
      bugs. The UI has a shared period filter.
  - New generic awards: voice notes, GIFs, stickers, edits, replies, icebreaker.
  - Group in-jokes are configurable `customAwards`.
- [x] Tests:
  - A synthetic fixture generator (`npm run fixture`, built from the 2026 schema).
  - Hand-built Signal DBs in Vitest (16 tests, including DST).
  - The Playwright privacy test.
- [x] CSP meta tag. Deleted `Home.tsx` and the stale copilot instructions.
  - Deferred with the data cleanup: `app/`, which still holds the owner's summaries and merged export.
  - Deferred to Phase 2: the `public/decrypt` binaries, which are still linked from onboarding.

### Phase 2: Ingestion: mostly done 2026-12-20
- [x] **Spike:** document the JSON format (Desktop export) → [signal-export-format.md](signal-export-format.md).
- [x] Repeat the structure scan on a **phone** export. The format is identical; it covers only
      2026-11-01 → 2026-12-20, with no overlap with the Desktop export. See
      [signal-export-format.md](signal-export-format.md#desktop-vs-phone-exports).
- [x] Group matching across sources:
  1. Message overlap (`author ACI, dateSent`) merges automatically.
  2. Otherwise **member-ACI Jaccard similarity + title** is suggested as "These look like the same
     chat: merge?" for the user to confirm.
- [x] JSON-export importer (streaming, in the worker).
- [ ] **Deferred:** in-browser SQLCipher decryption, plus a key wizard with per-OS one-line commands.
      The JSON export now covers every platform, and there's no safe test vector without real data.
      Retire the binaries and `window.prompt` when it lands.
- [x] Multi-source import, dedupe and the sources UI.
- [x] Onboarding: "Export from Signal → drop the file here", with the Desktop-DB route as an
      alternative.

### Phase 3: Snapshots v2: core done 2026-12-20
- [x] `SnapshotBundle` schema, builder, review screen and blurbs import (settings JSON with
      `blurbsByName`; per-person "download their messages" prompt pack for an external AI tool).
- [x] Shared viewer components: story mode, explore mode (person × month filters, hour × weekday
      heatmap, reaction partners), people.
- [x] Delivery: encrypted link (`#/w/<id>/<key>`, file in `public/snapshots/`) and `.snapshot` file.
      The old CDN-loading HTML export is removed.
- [ ] Single-file HTML export (`vite-plugin-singlefile`) for people who want a file that opens offline.
- [x] PNG share cards: every story card saves as a 1080×1920 PNG drawn with Canvas 2D (`viewer/shareCard.ts`);
      on phones it opens the OS share sheet.
- [x] Lazy-load the viewer: `/w/...` and `/open` load only the viewer chunk (~255 KB gzipped), never the
      worker, the WASM engine or the legacy snapshot data.

### Phase 4: Richer analytics and polish (ongoing)
- [x] Wrapped extras (2026-12-20): longest streak and silence, busiest month, chattiest duos (reply
      counts: next message by someone else within 10 min), ranking badges so everyone gets one, "talks
      most with", and opt-in, reviewable **signature words** (weighted log-odds vs. the rest of the group).
- [x] Story and profile polish (2026-12-20): "Welcome to your <year> Signal Snapshot for the X group
      chat" opener; reactions get their own card; chattiest duos show 4 runner-ups under a heading;
      signature words cover everyone; explanatory notes on chatters, words and rankings; an awards intro
      card, then top-10 funniest / most loved / most shocking / most disliked (total plus per 100
      messages), then at most 5 starred awards (`featuredAwards`); the rest live on Explore/People.
      No "Made with" footer. The person page is redesigned into coloured, titled sections.
      The Wrapped's Explore tab gets the same treatment (`ExploreView`): at a glance, activity filters,
      reactions, ranking cards (all six, with per-100 rates), and every award with tappable winners.
- [x] Awards batch 2 (2026-12-20): Conversation Killer, Speed Demon / Leaves You on Read (median reply
      time, adaptive units), Double Texter / The Monologue, Never Misses (reaction hit rate), Podcaster by
      minutes + Filibuster (longest voice note), The Pollster; Monthly MVPs story card; per-Wrapped award
      renaming (`awardOverrides`: title and description).
- [x] Awards batch 3 (2026-12-20): Comeback Kid (counts only days the chat was active, so gaps in the
      data don't count), Old Reliable, Tough Crowd, Quick Draw, One-Trick Pony, Self-Reactor,
      The Interrogator, CAPS LOCK, Laugh Track, Evidence Destroyer, Link Dumper, On the Clock.
      Builder gets Tick all / Untick all (about 40 awards now).
- [x] Awards batch 4 (2026-12-20): from group/profile events in the JSON export (new `event` table):
      Identity Crisis, The Rebrander, Rage Quitter, The Bouncer, The Recruiter, Timelord. Pair awards
      (`coWinnerId`): Mutual Admiration Society, Biggest Fan. Records and habits: Main Character,
      The Essayist, Longest Laugh, Reply Guy, Necromancer, Hieroglyphics, Typo Patrol, Weekend Warrior.
- [x] Personal story section (2026-12-20): after the group cards and awards, "Who are you?" lets a
      viewer pick their name, then shows their year in numbers, reactions, when they text, their trophy
      cabinet and, if the creator turned them on, a spirit unit (25), an animal doppelgänger (25) and
      words of wisdom for next year (34 lines). Each unit/animal is won on an arbitrary stat, unique per
      person, reshufflable, and fully editable in the builder (pick, name, reason, own picture).
      Also shown on the person page.
- [x] "Compared to the group" story cards (2026-12-20): the viewer's single most extreme stat as a
      headline ("6.4× the group average for ..."), then up to 5 more (#1/#2 spots, friendly "Fewest ..."
      when last, share of the chat's reactions with one emoji). Averages exclude the viewer.
- [x] Exclude people from a Wrapped (2026-12-20): untick them in the builder; the Wrapped is computed
      as if they had never been in the chat. Their name can still appear inside others' quoted text/words.
- [x] Wrapped creation made local-only (2026-12-20, owner's decision): `__WRAPPED_BUILDER__` build flag;
      the public build has no builder or persona catalog, and `predeploy` checks that. The viewer stays public.
- [ ] Not built: events from the Desktop DB importer (group-v2-change / profile-change rows), calls and
      pins (only 1 of each in 6 months of the owner's export), top link domains (opt-in).
- [ ] Remaining §4.4 metrics: median reply latency, link domains, calls/pins/polls from the Desktop DB,
      year-over-year comparison.
- [ ] PWA/offline; opt-in OPFS persistence.
- [ ] Optional: a local in-browser LLM (WebGPU, e.g. WebLLM) for blurbs. Gate it behind an explicit
      opt-in, since model weights download from a CDN (no user data is sent). Revisit when small models
      are good enough at humor.

### Fast path for the 2026 Wrapped

Last year's snapshot went out around Dec 30 to Jan 5, so you may want this year's within ~2 weeks.
Critical path:
1. **Phase 0.**
2. **Minimal Phase 1:** Vite, worker, the metric bug fixes. You can skip the canonical model at first if
   needed.
3. **Phase 3 with encrypted-link delivery only,** fed by your existing decrypt workflow, or by the JSON
   export if the spike shows it's quick.

Everything else can follow in 2027 without blocking the share.

## 8. Decisions and open questions

Decided 2026-12-19:
- The repo is **public**. Cleanup of the group's data (P1/P2) is **deferred** at the owner's request.
- Hosting **encrypted** snapshot blobs on GitHub Pages is acceptable, so the encrypted link is the primary
  delivery.
- The tool is a **public product**, but the owner's group Yearly Summary is its most important use case.
  Snapshot quality takes priority, and public onboarding still matters.

Still open:
1. Deadline for the 2026 Wrapped?
2. Keep MUI, or move to a lighter design system for the viewer? MUI is fine; this is a taste call.
Schema check (2026-12-19, Signal `user_version` 1910):
- Every table and column the current queries use still exists unchanged.
- New sources worth adding to the canonical model and metrics:
  - `message_attachments`: media types, voice-note and video durations, GIFs.
  - Stickers: `sticker_references` + `stickers.emoji`.
  - `pinnedMessages`; edits; polls (`messages.json->'poll'`).
  - `callsHistory`: who starts calls, call minutes.
  - `isGroupLeaveEvent`: member churn.

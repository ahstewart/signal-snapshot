# Signal "Export chat history" format (JSON)

_Documented 2026-12-19 from a structure-only scan of a Signal Desktop export (`tools/export-structure.js`).
The scan saw only field names, types and counts, no content. Never commit a real export._

## Layout

```
signal-export-<YYYY-MM-DD-HH-MM-SS>/
├── metadata.json     {"version": 1}
├── main.jsonl        one JSON object ("frame") per line
└── files/<00..ff>/<sha256-hex>.<ext>   only when exported "with media"
```

`main.jsonl` is Signal's backup protobuf (`Backups.proto` in Signal-Desktop / libsignal) serialized as
proto3-JSON:
- 64-bit integers (timestamps, ids) are **strings**.
- `bytes` fields (ACIs, hashes, keys) are **base64**.
- Enums are **string names**, e.g. `"GIF"`, `"VOICE_MESSAGE"`, `"NORMAL"`, `"ADMINISTRATOR"`, `"BOLD"`.
- Unset/default fields are omitted.

Generate TypeScript types from the official `.proto` rather than hand-writing them.

## Frames (in file order; recipients and chats come before chat items, so one streaming pass works)

| Frame | Count in sample | Notes |
|---|---|---|
| (header) `{version, backupTimeMs, currentAppVersion, firstAppVersion}` | 1 | First line |
| `account` | 1 | `givenName`, `accountSettings`. **No ACI, phone number or username for self.** |
| `recipient` | 177 | `id` + one of `contact`, `group`, `self`, `distributionList`, `releaseNotes` |
| `chat` | 175 | `id`, `recipientId`, `expirationTimerMs`, `muteUntilMs` |
| `chatItem` | 16,248 | Messages and update events (below) |
| `installedStickerPack`, `chatFolder` | few | Ignore |

### IDs

- `recipient.id`, `chat.id` and `chatItem.authorId` are **small integers local to one export**. They are
  not stable across exports.
- People: the stable identity is `recipient.contact.aci` (base64 of the 16-byte UUID → format it as a
  UUID string). It was present on 66 of the 88 sample contacts; the rest have only `e164` (phone number)
  or nothing.
- Self: `recipient.self` has **no ACI**. Infer it as the group-member `userId` that appears in the self's
  groups but matches no contact's `aci`. Verify that against several exports.
- Groups: **no master key or group id is exported.** A group's stable identity has to come from:
  1. **Message overlap.** Shared `(author ACI, dateSent)` pairs are proof of the same chat.
  2. Member-ACI set similarity.
  3. Title. Weakest, because groups get renamed.

### Recipient fields worth using

- `contact`:
  - `aci`, `pni`.
  - `profileGivenName`, `profileFamilyName`: the name the person set.
  - `systemGivenName`, `systemFamilyName`: **the exporter's address-book name for them**. Treat this as
    private and use profile names by default in snapshots.
  - `e164`: phone number. Never put it in a snapshot.
  - `identityKey`: public, but unneeded; drop it.
  - `registered` / `notRegistered`.
- `group.snapshot`:
  - `title.title`, `description.descriptionText`, `avatarUrl`, `version`.
  - `members[]` with `{userId (ACI b64), role, joinedAtVersion, labelString}`.
  - `membersBanned[]`, `membersPendingProfileKey[]`, `accessControl`, `disappearingMessagesTimer`.

### chatItem

Common fields:
- `chatId`, `authorId`.
- `dateSent` (ms string): **the protocol message identity together with the author**.
- Exactly one direction object:
  - `incoming {dateReceived, dateServerSent, read, sealedSender}`
  - `outgoing {dateReceived, sendStatus[] {recipientId, timestamp, read|delivered|sent|skipped}}`
  - `directionless {}`: update events.
- `revisions[]`: **earlier versions of edited messages**. The top-level item is the latest version.

Content: exactly one of:
- **`standardMessage`**:
  - `text {body, bodyRanges[]}`. A `bodyRange` is `{start, length, mentionAci | style}`.
    `mentionAci` is a mention; `style` is BOLD, ITALIC, SPOILER, STRIKETHROUGH, MONOSPACE.
  - `reactions[] {authorId, emoji, sentTimestamp, sortOrder}`. `sentTimestamp` is when the reaction was
    made.
  - `quote {authorId, targetSentTimestamp, type, text{body, bodyRanges}, attachments[]}`.
    `(authorId → ACI, targetSentTimestamp)` identifies the quoted message exactly.
  - `attachments[]`:
    - `{clientUuid, flag, wasDownloaded, pointer{contentType, fileName, width, height, blurHash,
      audioDurationSeconds, audioWaveform, locatorInfo{plaintextHash, size, transitCdnKey, …}}}`.
    - `flag` is `"GIF"` or `"VOICE_MESSAGE"`.
    - `plaintextHash` (b64 SHA-256) → `files/xx/<hex>.<ext>` when the media was exported and downloaded.
  - `linkPreview[] {url, title, description, date, image}`.
- **`poll`**: `{question, allowMultiple, hasEnded, options[] {option, votes[] {voterId, voteCount}},
  reactions[]}`.
- **`remoteDeletedMessage`** (deleted for everyone) and **`adminDeletedMessage {adminId}`**: no content.
- **`updateMessage`**, one of:
  - `groupChange.updates[]`: member added, joined by link, left, removed; name and description updates;
    expiration-timer updates. ACIs are b64.
  - `groupCall {callId, state, ringerRecipientId, startedCallRecipientId, startedCallTimestamp}`.
  - `pinMessage {authorId, targetSentTimestamp}`.
  - `pollTerminate {question, targetSentTimestamp}`.
  - `profileChange {previousName, newName}`.
  - `simpleUpdate {type}`, e.g. `IDENTITY_UPDATE` (safety-number change; ignore).

Not seen in the sample, but defined in the proto (handle it when present): sticker messages, contact
shares, view-once, story replies, gift badges, payments, 1:1 call events.

## What is NOT in the export

- Disappearing messages (documented by Signal).
- Group master keys, profile keys, attachment decryption keys, private keys. Only a public `identityKey`
  and CDN locators (`transitCdnKey`) appear.
- Self ACI, e164 and username.
- **Anything the exporting device never had.** A Desktop export covers only what Desktop received since
  it was linked. Phone exports should hold more history; this needs checking.

## Desktop vs phone exports

A phone export scanned 2026-12-20 (`metadata.version` 1, no `files/` because it was exported without media)
uses the **identical frame and field structure**. The only differences:
- The phone has no `systemGivenName` / `systemFamilyName` (no address-book names).
- The phone's `accountSettings` adds `autoDownloadSettings`, `readReceipts`, `typingIndicators`,
  `linkPreviews` and `pinReminders`.

Other fields that appeared in only one sample (pins, profile changes, group calls) reflect what happened in
that period, not format differences. One importer handles both.

**History depth is per device and per install.** In the owner's case the phone export started on
2026-11-01, the day after the Desktop export stopped. That fits a phone reinstall or re-registration,
which also unlinks Desktop. Exports from different devices may therefore **not overlap at all**, so group
matching can't rely on shared messages alone. Fall back to member-set similarity and title, and let the
user confirm merges.

## Mapping to the canonical model (docs/IMPROVEMENT_PLAN.md §4.1)

| Canonical | From export |
|---|---|
| `person.id` | `contact.aci` → UUID (self: inferred) |
| `person.display_name` | `profileGivenName + profileFamilyName`, fallback system name, overridable in UI |
| self's `display_name` | `account.givenName + account.familyName`; "Export owner" only if the export has neither. Never "You" |
| `conversation` | `chat` → `recipient` (`group` or `contact`); identity by overlap (see IDs above) |
| `message.id` | hash(conversation, author ACI, `dateSent`) |
| `message.edited` | `revisions.length > 0` |
| `message.kind` | text / attachment (`contentType`, `flag`) / poll / deleted / update |
| `reaction` | `standardMessage.reactions[]`, `reacted_at = sentTimestamp` |
| `mention` | `bodyRanges[].mentionAci` |
| quote link | `quote.authorId` + `quote.targetSentTimestamp` |

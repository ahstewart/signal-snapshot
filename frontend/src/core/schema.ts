/**
 * Canonical schema: the one data model the app owns. Every importer (Signal Desktop DB, Signal JSON
 * export, ...) writes into it; every metric reads only from it. Signal's own schemas stay isolated in
 * the importers.
 *
 * Identity:
 *  - person.id        = ACI (lowercase UUID). The stable Signal account identifier.
 *  - conversation.id  = 'group:<groupId>' | 'direct:<person ACI>' (importers may use other prefixes
 *                       when no stable id exists; merging maps them onto existing conversations).
 *  - message.id       = '<conversation_id>|<author_id>|<sent_at>'. In the Signal protocol a message is
 *                       identified by (author, sent timestamp), so the same message imported from two
 *                       sources collapses into one row.
 *
 * Never store key material, phone numbers or attachment bytes here.
 */
export const CANONICAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS source (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  imported_at INTEGER NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  min_sent_at INTEGER,
  max_sent_at INTEGER
);

CREATE TABLE IF NOT EXISTS person (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  is_self INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS conversation (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('group', 'direct')),
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_member (
  conversation_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  PRIMARY KEY (conversation_id, person_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS message (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  kind TEXT NOT NULL,                       -- text | media | sticker | poll | deleted
  body TEXT,
  body_length INTEGER NOT NULL DEFAULT 0,
  attachment_count INTEGER NOT NULL DEFAULT 0,
  media_count INTEGER NOT NULL DEFAULT 0,   -- images + videos + GIFs
  gif_count INTEGER NOT NULL DEFAULT 0,
  voice_count INTEGER NOT NULL DEFAULT 0,
  voice_seconds REAL NOT NULL DEFAULT 0,
  quote_author_id TEXT,
  quote_sent_at INTEGER,
  edited INTEGER NOT NULL DEFAULT 0,
  sources INTEGER NOT NULL DEFAULT 0        -- bitmask of source ids (1 << source.id)
);
CREATE INDEX IF NOT EXISTS message_conversation_time ON message (conversation_id, sent_at);
CREATE INDEX IF NOT EXISTS message_author_time ON message (author_id, sent_at);

CREATE TABLE IF NOT EXISTS reaction (
  message_id TEXT NOT NULL,
  reactor_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  reacted_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, reactor_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS reaction_reactor ON reaction (reactor_id);

-- Group/profile events (from Signal's JSON export): who renamed the group, left, removed someone, etc.
CREATE TABLE IF NOT EXISTS event (
  id TEXT PRIMARY KEY,                      -- conversation|kind|person|at|target
  conversation_id TEXT NOT NULL,
  person_id TEXT NOT NULL,                  -- who did it
  target_id TEXT,                           -- who it was done to (member added/removed)
  kind TEXT NOT NULL,                       -- profile_change | group_rename | member_left | member_removed | member_added | timer_change
  at INTEGER NOT NULL,
  sources INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS event_conversation_time ON event (conversation_id, at);

CREATE TABLE IF NOT EXISTS mention (
  message_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  PRIMARY KEY (message_id, person_id)
) WITHOUT ROWID;
`;

export const messageId = (conversationId: string, authorId: string, sentAt: number) =>
  `${conversationId}|${authorId}|${sentAt}`;

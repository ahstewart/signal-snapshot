/**
 * Shared types for the analytics engine and the UI.
 * The AnalyticsData / IndividualStatsData shapes are kept compatible with the legacy UI and with the
 * static snapshot in utils/staticSnapshot.ts (which predates `meta`, award titles, etc.).
 */

export interface Filters {
  /** Restrict to these canonical conversation ids. Empty/undefined = all conversations. */
  conversationIds?: string[];
  /** Inclusive lower bound, ms since epoch (UTC). */
  startMs?: number;
  /** Inclusive upper bound, ms since epoch (UTC). */
  endMs?: number;
  /** IANA time zone used for hour/day/weekday bucketing, e.g. "America/Los_Angeles". */
  timeZone: string;
  /** People who live elsewhere: person id -> IANA zone for their own messages' hours and days. */
  personTimeZones?: Record<string, string>;
}

export type CustomAwardDef =
  | { id: string; title: string; description?: string; suffix?: string; type: 'keyword'; keywords: string[] }
  | { id: string; title: string; description?: string; suffix?: string; type: 'reaction_given' | 'reaction_received'; emojis: string[] }
  | { id: string; title: string; description?: string; suffix?: string; type: 'points'; rules: PointRule[] };

/**
 * One ingredient of a 'points' custom award: `points` for every match of its single condition.
 * People are ranked by points per 100 messages they sent (only people who sent enough messages).
 */
export interface PointRule {
  points: number;
  /** Each whole-word use of these words or phrases, in any letter case. */
  words?: string[];
  /** Each of these reactions given to someone else's message. */
  reactionsGiven?: string[];
  /** Each of these reactions received from someone else. */
  reactionsReceived?: string[];
  /** Each message sent in these local hours: [from, to), wrapping past midnight when from > to. */
  hours?: [number, number];
  /** Each message sent on a Saturday or Sunday. */
  weekend?: boolean;
  /** Each text message of at most this many words. */
  maxWords?: number;
  /** Each text message of at least this many words. */
  minWords?: number;
  /** Each occurrence of these characters or strings ("!", "...") in message text. */
  marks?: string[];
  /** Each emoji typed in message text. */
  emoji?: boolean;
}

export interface Conversation {
  id: string;
  name: string;
  type?: 'group' | 'private';
  summary?: string;
  memberCount?: number;
  messageCount?: number;
  active_at?: string | number | null;
  avgMessagesPerDay?: number;
  firstMessage?: string;
  lastMessage?: string;
}

export interface Award {
  /** Display name of the winner (legacy field name). */
  winner: string | null;
  winnerId?: string | null;
  /** Pair awards: the second person (winner text then reads "A & B"). */
  coWinnerId?: string | null;
  count: number;
  title?: string;
  suffix?: string;
  description?: string;
}

export interface UserActivity {
  name: string;
  count: number;
}

export interface EmotionUserData {
  name: string;
  totalReacts: number;
  rate: number;
  score: number;
  rawRate?: number;
}

export interface AnalyticsData {
  meta?: {
    timeZone: string;
    startMs?: number;
    endMs?: number;
    /** 'local' = by_hour keys are hours in meta.timeZone. Absent (legacy snapshots) = UTC hours. */
    hourBuckets: 'local';
    generatedAt: number;
  };
  all_conversations: Conversation[];
  message_counts: {
    by_day: Record<string, number>;
    by_hour: Record<string, number>;
  };
  top_conversations: { name: string; count: number }[];
  kpis: {
    total_messages: number;
    total_conversations: number;
    avg_messages_per_day: number;
    total_members: number;
  };
  reactions: {
    total_reactions: number;
    top_emojis: { emoji: string; count: number }[];
    top_emojis_by_author: Record<string, { emoji: string; count: number }[]>;
  };
  awards: Record<string, Award>;
  funniestUsers: EmotionUserData[];
  mostShockingUsers: EmotionUserData[];
  mostLovedUsers: EmotionUserData[];
  mostDislikedUsers: EmotionUserData[];
  mostRandyUsers: EmotionUserData[];
  mostThirstyUsers: EmotionUserData[];
  topUsersByMessageCount: UserActivity[];
  topUsersByReactionCount: UserActivity[];
  userNamesById: Record<string, string>;
}

export interface User {
  id: string;
  name: string;
  /** Legacy (pre-canonical) alternate id; unused by the engine. */
  fromId?: string;
  isSelf?: boolean;
}

export interface IndividualStatsData {
  totalMessagesSent: number;
  mostPopularDay: string;
  totalReactionsSent: number;
  reactedToMost: { name: string; count: number; emoji: string } | null;
  receivedMostReactionsFrom: { name: string; count: number; emoji: string } | null;
  mostPopularMessage: {
    text: string | null;
    reactionCount: number;
    reactions: { emoji: string; sender: string }[];
  } | null;
  uniqueReactions: string[];
  summary?: string;
}

export interface DirectChatParticipantStats {
  id: string;
  name: string;
  messagesSent: number;
  reactionsSent: number;
  uniqueReactions: string[];
  topReaction: { emoji: string; count: number } | null;
}

export interface DirectChatStats {
  totalMessages: number;
  avgMessagesPerDay: number;
  mostActiveDay: string | null;
  mostActiveHour: number | null;
  participants: DirectChatParticipantStats[];
}

export interface SourceInfo {
  id: number;
  kind: 'signal-desktop-db' | 'signal-json-export';
  label: string;
  importedAt: number;
  messageCount: number;
  minSentAt: number | null;
  maxSentAt: number | null;
}

export type ProgressCallback = (progress: number, message: string) => void;

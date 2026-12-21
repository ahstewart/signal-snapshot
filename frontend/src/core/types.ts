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
}

export type CustomAwardDef =
  | { id: string; title: string; description?: string; suffix?: string; type: 'keyword'; keywords: string[] }
  | { id: string; title: string; description?: string; suffix?: string; type: 'reaction_given' | 'reaction_received'; emojis: string[] };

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
  /** The rate the ranking is ordered by (engine output since Dec 2026). */
  rankRate?: number;
  /** Briefly (Dec 2026) the ranking rate pulled toward the group average; older bundles may carry it. */
  adjustedRate?: number;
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

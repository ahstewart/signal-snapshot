/**
 * SnapshotBundle: the shareable "Wrapped" document. Versioned JSON, produced in the live app and
 * rendered by the viewer. It contains aggregates only, never raw messages, except quoted "most popular
 * messages", which the creator must opt into and review.
 *
 * Privacy: people and conversations get pseudonymous ids (p1, p2… / c1, c2…). No ACIs, phone
 * numbers, group ids or keys ever enter a bundle.
 */
import type { AnalyticsData, IndividualStatsData } from '../types';

export const SNAPSHOT_SCHEMA_VERSION = 1;

export interface SnapshotPerson {
  id: string; // p1, p2, … ordered by messages sent
  name: string;
  messages: number;
  reactionsGiven: number;
  reactionsReceived: number;
}

export interface SnapshotCube {
  /** Local calendar days (YYYY-MM-DD) with activity, sorted. */
  days: string[];
  /** [personIndex, dayIndex, messageCount] */
  messagesByPersonDay: [number, number, number][];
  /** personId -> 168 counts, index = weekday * 24 + hour (weekday 0 = Sunday), local time. */
  hourWeekday: Record<string, number[]>;
  /** [fromPersonIndex, toPersonIndex, reactionCount] */
  reactions: [number, number, number][];
  topEmojiGiven: Record<string, { emoji: string; count: number }[]>;
  topEmojiReceived: Record<string, { emoji: string; count: number }[]>;
  /**
   * [fromPersonIndex, toPersonIndex, count]: `from` wrote right after `to` (same chat, within
   * 10 minutes). A proxy for who talks to whom. Absent in bundles made before it existed.
   */
  replies?: [number, number, number][];
}

/** A spirit unit or animal doppelgänger: picked from a catalog by an arbitrary stat, or set by the creator. */
export interface PersonaPick {
  /** Catalog id, when it came from the catalog. */
  id?: string;
  name: string;
  emoji: string;
  blurb: string;
  /** Background colours for the emoji portrait. */
  colors?: [string, string];
  /** A picture the creator uploaded, as a small JPEG data: URL. */
  image?: string;
}

/** The personal end of the story, shown to a viewer after they pick their own name. */
export interface Persona {
  unit?: PersonaPick;
  /** If the group chat were one body, which part this person is. Only when the creator wrote one. */
  bodyPart?: PersonaPick;
  animal?: PersonaPick;
  wisdom?: string;
}

export interface SnapshotBundle {
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  generator: 'signal-snapshot';
  meta: {
    title: string;
    subtitle?: string;
    startMs: number | null;
    endMs: number | null;
    timeZone: string;
    /** People whose hours and days were counted in their own zone: personId -> IANA zone. */
    personTimeZones?: Record<string, string>;
    createdAt: number;
    conversations: { id: string; name: string; memberCount: number }[];
    /** Award keys that get their own story card (max 10). Absent in older bundles: use the default. */
    featuredAwards?: string[];
    /** The title of the quiz score card. Absent: "How well do you know the group?". */
    quizTitle?: string;
  };
  people: SnapshotPerson[];
  analytics: AnalyticsData;
  cube: SnapshotCube;
  individual: Record<string, IndividualStatsData>;
  blurbs: Record<string, string>;
  /** personId -> [their half, their partner's half] of a duo, e.g. ["Bonnie", "Clyde"]. Optional. */
  duos?: Record<string, [string, string]>;
  /** personId -> signature words. Only present when the creator opted in and reviewed them. */
  words?: Record<string, { word: string; count: number }[]>;
  /** personId -> spirit unit, animal doppelgänger and words of wisdom. Only when the creator turned them on. */
  personas?: Record<string, Persona>;
}

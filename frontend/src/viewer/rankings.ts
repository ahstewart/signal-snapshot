/**
 * The reaction rankings (funniest, most loved…) as plain data, shared by the story cards and the
 * Explore page so both describe each ranking the same way.
 */
import type { AnalyticsData } from '../core/types';

export type RankingKey = 'funniestUsers' | 'mostLovedUsers' | 'mostShockingUsers' | 'mostDislikedUsers' | 'mostThirstyUsers' | 'mostRandyUsers';

export interface RankingDef {
  key: RankingKey & keyof AnalyticsData;
  title: string;
  unit: string;
  /** What counts and how the order is decided. */
  note: string;
  /** Gets a story card (the rest are on Explore only). */
  inStory: boolean;
}

const MIN = ' Only people who sent at least 50 messages are ranked.';
const PER_100 = ' Ranked by how many they got per 100 messages they sent (the small number under each total).' + MIN;

export const RANKING_DEFS: RankingDef[] = [
  {
    key: 'funniestUsers',
    title: '😂 Funniest',
    unit: 'laughs',
    note: '😂 and 🤣 reactions from other people. Ranked by laughs per 100 of their messages that got at least one laugh (the small number under each total), so it rewards jokes that make several people laugh.' + MIN,
    inStory: true,
  },
  {
    key: 'mostLovedUsers',
    title: '❤️ Most loved',
    unit: 'hearts',
    note: '❤️, 😍 and 🥰 reactions from other people.' + PER_100,
    inStory: true,
  },
  {
    key: 'mostShockingUsers',
    title: '😮 Most shocking',
    unit: 'gasps',
    note: '😮, 🤯 and 😱 reactions from other people.' + PER_100,
    inStory: true,
  },
  {
    key: 'mostDislikedUsers',
    title: '👎 Most disliked',
    unit: 'thumbs down',
    note: '👎 reactions from other people.' + PER_100 + ' Sorry.',
    inStory: true,
  },
  {
    key: 'mostThirstyUsers',
    title: '😩 Most thirsty',
    unit: 'eggplants',
    note: '🍆 reactions from other people.' + PER_100,
    inStory: false,
  },
  {
    key: 'mostRandyUsers',
    title: '🍆 Most randy',
    unit: 'eggplants given',
    note: '🍆 reactions they handed out to other people. Ranked by how many they gave per 100 messages they sent (the small number under each total).' + MIN,
    inStory: false,
  },
];

/** The rate a ranking is ordered by (older bundles: the raw rate). */
export const rankingRate = (u: { rankRate?: number; adjustedRate?: number; rawRate?: number; rate: number }) => u.rankRate ?? u.adjustedRate ?? u.rawRate ?? u.rate;

/** Reactions per message as "per 100 messages", one decimal below 10. */
export const per100 = (rate: number) => {
  const v = rate * 100;
  return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
};

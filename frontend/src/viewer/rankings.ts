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

const FORMULA =
  ' Ranked by a formula based on how many they got per 100 messages (the small number under each total), with a little extra weight for people who post more.';

export const RANKING_DEFS: RankingDef[] = [
  {
    key: 'funniestUsers',
    title: '😂 Funniest',
    unit: 'laughs',
    note: '😂 and 🤣 reactions from other people.' + FORMULA + ' Jokes that make several people laugh count extra.',
    inStory: true,
  },
  {
    key: 'mostLovedUsers',
    title: '❤️ Most loved',
    unit: 'hearts',
    note: '❤️, 😍 and 🥰 reactions from other people.' + FORMULA,
    inStory: true,
  },
  {
    key: 'mostShockingUsers',
    title: '😮 Most shocking',
    unit: 'gasps',
    note: '😮, 🤯 and 😱 reactions from other people.' + FORMULA,
    inStory: true,
  },
  {
    key: 'mostDislikedUsers',
    title: '👎 Most disliked',
    unit: 'thumbs down',
    note: '👎 reactions from other people.' + FORMULA + ' Sorry.',
    inStory: true,
  },
  {
    key: 'mostThirstyUsers',
    title: '😩 Most thirsty',
    unit: 'eggplants',
    note: '🍆 reactions from other people.' + FORMULA,
    inStory: true,
  },
  {
    key: 'mostRandyUsers',
    title: '🍆 Most randy',
    unit: 'eggplants given',
    note: '🍆 reactions they handed out to other people. Ranked by a formula based on how many they gave per 100 messages they sent (the small number under each total), with a little extra weight for people who post more.',
    inStory: true,
  },
];

/** Reactions per message sent, shown under each total (Funniest keeps it in rawRate). */
export const rankingRate = (u: { rawRate?: number; rate: number }) => u.rawRate ?? u.rate;

/** Reactions per message as "per 100 messages", one decimal below 10. */
export const per100 = (rate: number) => {
  const v = rate * 100;
  return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
};

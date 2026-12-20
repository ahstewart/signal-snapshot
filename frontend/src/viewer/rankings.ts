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

const BALANCE =
  ' The order balances how often they got one per message against how much they posted, so neither a few lucky messages nor sheer volume wins on its own.';

export const RANKING_DEFS: RankingDef[] = [
  {
    key: 'funniestUsers',
    title: '😂 Funniest',
    unit: 'laughs',
    note: '😂 and 🤣 reactions from other people, with laughs per 100 messages in brackets.' + BALANCE,
    inStory: true,
  },
  {
    key: 'mostLovedUsers',
    title: '❤️ Most loved',
    unit: 'hearts',
    note: '❤️, 😍 and 🥰 reactions from other people, with hearts per 100 messages in brackets.' + BALANCE,
    inStory: true,
  },
  {
    key: 'mostShockingUsers',
    title: '😮 Most shocking',
    unit: 'gasps',
    note: '😮, 🤯 and 😱 reactions from other people, with gasps per 100 messages in brackets.' + BALANCE,
    inStory: true,
  },
  {
    key: 'mostDislikedUsers',
    title: '👎 Most disliked',
    unit: 'thumbs down',
    note: '👎 reactions from other people, with thumbs down per 100 messages in brackets.' + BALANCE + ' Sorry.',
    inStory: true,
  },
  {
    key: 'mostThirstyUsers',
    title: '😩 Most thirsty',
    unit: 'eggplants',
    note: '🍆 reactions from other people, with eggplants per 100 messages in brackets.' + BALANCE,
    inStory: false,
  },
  {
    key: 'mostRandyUsers',
    title: '🍆 Most randy',
    unit: 'eggplants given',
    note: '🍆 reactions they handed out, with eggplants per 100 of their own messages in brackets. Ranked the same way as the others.',
    inStory: false,
  },
];

/** Reactions per message as "per 100 messages", one decimal below 10. */
export const per100 = (rate: number) => {
  const v = rate * 100;
  return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
};

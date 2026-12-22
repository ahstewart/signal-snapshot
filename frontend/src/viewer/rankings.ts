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
  /**
   * Ranked by the average on messages that got at least one (rate), shown as "2.3 per <average>".
   * Unset: ranked by a volume-weighted rate per message sent, shown "per 100".
   */
  average?: string;
}

const FORMULA =
  ' Ranked by a formula based on how many they got per 100 messages (the small number under each total), with a little extra weight for people who post more.';

export const RANKING_DEFS: RankingDef[] = [
  {
    key: 'funniestUsers',
    title: '😂 Funniest',
    unit: 'laughs',
    note: '😂 and 🤣 reactions from other people. Ranked by the average number of laughs on their messages that got at least one (the small number under each total), so jokes that make several people laugh win. People who sent fewer messages than the group average get a small handicap, since a rare message is more likely to get a reaction.',
    inStory: true,
    average: 'laughed-at message',
  },
  {
    key: 'mostLovedUsers',
    title: '❤️ Most loved',
    unit: 'hearts',
    note: '❤️, 😍 and 🥰 reactions from other people. Ranked by the average number of hearts on their messages that got at least one (the small number under each total). People who sent fewer messages than the group average get a small handicap, since a rare message is more likely to get a reaction.',
    inStory: true,
    average: 'hearted message',
  },
  {
    key: 'mostShockingUsers',
    title: '😮 Most shocking',
    unit: 'gasps',
    note: '😮, 🤯 and 😱 reactions from other people. Ranked by the average number of gasps on their messages that got at least one (the small number under each total). People who sent fewer messages than the group average get a small handicap, since a rare message is more likely to get a reaction.',
    inStory: true,
    average: 'gasped-at message',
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

/** Reactions per message sent (rankings by average keep it in rawRate). */
export const rankingRate = (u: { rawRate?: number; rate: number }) => u.rawRate ?? u.rate;

/** The small number under each total: "2.3 per laughed-at message", or "12 per 100" (`long`: "per 100 msgs"). */
export const rankingDetail = (def: RankingDef, u: { rawRate?: number; rate: number }, long = false) =>
  def.average ? `${u.rate.toFixed(1)} per ${def.average}` : `${per100(rankingRate(u))} per 100${long ? ' msgs' : ''}`;

/** Reactions per message as "per 100 messages", one decimal below 10. */
export const per100 = (rate: number) => {
  const v = rate * 100;
  return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
};

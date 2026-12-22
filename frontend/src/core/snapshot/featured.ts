/**
 * Which awards get their own card in the Wrapped story. The rest are shown on the Explore tab.
 * The creator picks them in the builder; older bundles (and the builder's starting point) use the
 * default: the group's custom in-joke awards first, then a few headline awards.
 */
import type { Award } from '../types';

export const MAX_FEATURED_AWARDS = 10;

const HEADLINE_AWARDS = [
  'most_messages_sent',
  'most_reactions_received',
  'main_character',
  'conversation_starter',
  'most_night_owl',
  'never_misses',
  'speed_demon',
];

export function defaultFeaturedAwards(awards: Record<string, Award>): string[] {
  const keys = Object.keys(awards).filter((k) => awards[k].winner);
  const custom = keys.filter((k) => k.startsWith('custom:'));
  const headline = HEADLINE_AWARDS.filter((k) => keys.includes(k));
  return [...custom, ...headline].slice(0, MAX_FEATURED_AWARDS);
}

/** The featured awards for a bundle, in story order, limited to awards that are actually present. */
export function featuredAwards(awards: Record<string, Award>, chosen?: string[]): string[] {
  const keys = (chosen ?? defaultFeaturedAwards(awards)).filter((k) => awards[k]?.winner);
  return keys.slice(0, MAX_FEATURED_AWARDS);
}

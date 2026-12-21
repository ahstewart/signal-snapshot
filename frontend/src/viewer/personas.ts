/**
 * Spirit units, animal doppelgängers and words of wisdom for the personal end of the story.
 *
 * Each catalog entry is "earned" by one deliberately arbitrary statistic (Thursday messages, the
 * longest silence, reactions given per message...). Everyone gets the entry they rank best on that
 * nobody else has taken yet. Pure: it only reads the bundle's aggregates, so the builder can run it
 * and tests can check it. The builder stores the result (plus any edits) in `bundle.personas`; the
 * viewer never re-assigns, so a published Wrapped doesn't change when this catalog does.
 *
 * Blurbs use the person's name, never "you": they also appear on profile pages and in shared images.
 * Pictures are emoji drawn locally (no image is ever fetched). Avoid emoji newer than Emoji 12 (2019):
 * Windows 10 shows those as empty boxes.
 */
import type { Persona, PersonaPick, SnapshotBundle } from '../core/snapshot/types';
import { fmtDay, fmtHour, fmtNum } from './format';
import { longestSilence, longestStreak } from './insights';

/** Ratio-style criteria need this many messages, or one lucky message decides them. */
const REGULAR = 20;

export interface PersonFeatures {
  id: string;
  name: string;
  messages: number;
  given: number;
  received: number;
  receivedPerMessage: number;
  givenPerMessage: number;
  /** Messages per local hour of day (0-23) and per weekday (0 = Sunday). */
  hours: number[];
  weekdays: number[];
  night: number; // share sent 00:00-04:59
  morning: number; // 05:00-08:59
  afternoon: number; // 12:00-16:59
  office: number; // weekdays 09:00-16:59
  weekend: number;
  sunday: number;
  thursday: number;
  /** How evenly messages spread over the 24 hours, 0 (one hour) to 1 (perfectly even). */
  spread: number;
  activeDays: number;
  activeMonths: number;
  streak: number;
  /** Longest run of days without a message, between this person's own first and last message. */
  gap: number;
  peak: { day: string; count: number } | null;
  firstDay: string | null;
  /** Messages in the first and second half of the snapshot's active period. */
  firstHalf: number;
  secondHalf: number;
  uniqueEmojis: number;
  topEmoji: string | null;
  topEmojiShare: number;
  /** People they had at least 3 back-and-forths with, and all back-and-forths they were part of. */
  partners: number;
  exchanges: number;
  awards: number;
}

const share = (n: number, total: number) => (total ? n / total : 0);

export function personFeatures(b: SnapshotBundle): PersonFeatures[] {
  const days = b.cube.days;
  const mid = days.length ? (Date.parse(days[0]) + Date.parse(days[days.length - 1])) / 2 : 0;
  const byPerson = new Map<number, { day: string; n: number }[]>();
  for (const [p, d, n] of b.cube.messagesByPersonDay) {
    const list = byPerson.get(p) ?? byPerson.set(p, []).get(p)!;
    list.push({ day: days[d], n });
  }
  const partnerCounts = new Map<number, Map<number, number>>();
  for (const [x, y, n] of b.cube.replies ?? []) {
    if (x === y) continue;
    for (const [a, c] of [
      [x, y],
      [y, x],
    ]) {
      const m = partnerCounts.get(a) ?? partnerCounts.set(a, new Map()).get(a)!;
      m.set(c, (m.get(c) ?? 0) + n);
    }
  }
  const awards = Object.values(b.analytics.awards ?? {});

  return b.people.map((p, index) => {
    const hw = b.cube.hourWeekday[p.id] ?? [];
    const hours = Array.from({ length: 24 }, (_, h) => [0, 1, 2, 3, 4, 5, 6].reduce((s, wd) => s + (hw[wd * 24 + h] ?? 0), 0));
    const weekdays = Array.from({ length: 7 }, (_, wd) => hw.slice(wd * 24, wd * 24 + 24).reduce((s, n) => s + n, 0));
    const total = hours.reduce((s, n) => s + n, 0);
    const hourShare = (from: number, to: number) => share(hours.slice(from, to).reduce((s, n) => s + n, 0), total);
    let office = 0;
    for (let wd = 1; wd <= 5; wd++) for (let h = 9; h < 17; h++) office += hw[wd * 24 + h] ?? 0;
    const entropy = hours.reduce((s, n) => (n ? s - (n / total) * Math.log(n / total) : s), 0);

    const mine = (byPerson.get(index) ?? []).sort((x, y) => x.day.localeCompare(y.day));
    const myDays = mine.map((x) => x.day);
    const peak = mine.reduce<{ day: string; count: number } | null>((best, x) => (!best || x.n > best.count ? { day: x.day, count: x.n } : best), null);
    const partners = partnerCounts.get(index) ?? new Map<number, number>();
    const given = b.cube.topEmojiGiven[p.id] ?? [];

    return {
      id: p.id,
      name: p.name,
      messages: p.messages,
      given: p.reactionsGiven,
      received: p.reactionsReceived,
      receivedPerMessage: p.messages ? p.reactionsReceived / p.messages : 0,
      givenPerMessage: p.messages ? p.reactionsGiven / p.messages : 0,
      hours,
      weekdays,
      night: hourShare(0, 5),
      morning: hourShare(5, 9),
      afternoon: hourShare(12, 17),
      office: share(office, total),
      weekend: share(weekdays[0] + weekdays[6], total),
      sunday: share(weekdays[0], total),
      thursday: share(weekdays[4], total),
      spread: total ? entropy / Math.log(24) : 0,
      activeDays: myDays.length,
      activeMonths: new Set(myDays.map((d) => d.slice(0, 7))).size,
      streak: longestStreak(myDays)?.length ?? 0,
      gap: longestSilence(myDays)?.days ?? 0,
      peak,
      firstDay: myDays[0] ?? null,
      firstHalf: mine.filter((x) => Date.parse(x.day) <= mid).reduce((s, x) => s + x.n, 0),
      secondHalf: mine.filter((x) => Date.parse(x.day) > mid).reduce((s, x) => s + x.n, 0),
      uniqueEmojis: b.individual[p.id]?.uniqueReactions?.length ?? 0,
      topEmoji: given[0]?.emoji ?? null,
      topEmojiShare: share(given[0]?.count ?? 0, p.reactionsGiven),
      partners: [...partners.values()].filter((n) => n >= 3).length,
      exchanges: [...partners.values()].reduce((s, n) => s + n, 0),
      awards: awards.filter((a) => a.winnerId === p.id || a.coWinnerId === p.id).length,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Catalogs

export interface CatalogEntry {
  id: string;
  name: string;
  emoji: string;
  colors: [string, string];
  /** Higher fits better. null: this person can't be it (not enough data). */
  score: (f: PersonFeatures) => number | null;
  /** `top`: they rank first in the chat on this entry's statistic. */
  blurb: (f: PersonFeatures, top: boolean) => string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const n = fmtNum;
const plural = (k: number, one: string, many = `${one}s`) => `${n(k)} ${k === 1 ? one : many}`;
const regular = (f: PersonFeatures, v: number) => (f.messages >= REGULAR ? v : null);
const positive = (v: number) => (v > 0 ? v : null);
const dayNum = (d: string | null) => (d ? Date.parse(d) / 86_400_000 : null);
const perTen = (x: number) => (Math.round(x * 100) / 10).toLocaleString();
const growth = (f: PersonFeatures) => (f.messages >= REGULAR ? (f.secondHalf - f.firstHalf) / (f.firstHalf + f.secondHalf) : null);
const top = (isTop: boolean, text: string) => (isTop ? text : '');

export const UNITS: CatalogEntry[] = [
  {
    id: 'andre',
    name: 'Andre the Giant',
    emoji: '🤼',
    colors: ['#3a1c71', '#d76d77'],
    score: (f) => positive(f.messages),
    blurb: (f, t) => `Billed as the Eighth Wonder of the World and too big for most doorways. ${f.name} sent ${plural(f.messages, 'message')} this year${top(t, ', more than anyone else')}, which is also too big for most doorways.`,
  },
  {
    id: 'everest',
    name: 'Mount Everest',
    emoji: '🏔️',
    colors: ['#2c5364', '#a8c0ff'],
    score: (f) => f.peak?.count ?? null,
    blurb: (f) => `Famous for one very tall moment. ${f.name}'s summit: ${plural(f.peak?.count ?? 0, 'message')}${f.peak ? ` on ${fmtDay(f.peak.day)}` : ''}. Nobody asked them to climb it.`,
  },
  {
    id: 'moon',
    name: 'The Moon',
    emoji: '🌕',
    colors: ['#0f2027', '#2c5364'],
    score: (f) => regular(f, f.night),
    blurb: (f) => `Comes out at night, pulls on the tides, and nobody knows what it does all day. ${pct(f.night)} of ${f.name}'s messages were sent between midnight and 5 AM.`,
  },
  {
    id: 'kilogram',
    name: 'The Kilogram',
    emoji: '⚖️',
    colors: ['#485563', '#29323c'],
    score: (f) => positive(f.activeDays),
    blurb: (f) => `For 130 years the kilogram was a metal cylinder in a vault outside Paris that never changed. ${f.name} showed up on ${plural(f.activeDays, 'different day')}. Dense, dependable, officially a unit.`,
  },
  {
    id: 'wall',
    name: 'A Load-Bearing Wall',
    emoji: '🧱',
    colors: ['#b24592', '#f15f79'],
    score: (f) => positive(f.given),
    blurb: (f) => `Holds everything up and never gets thanked. ${f.name} handed out ${plural(f.given, 'reaction')}. Take them away and the whole chat comes down.`,
  },
  {
    id: 'blackhole',
    name: 'A Black Hole',
    emoji: '🕳️',
    colors: ['#000000', '#434343'],
    score: (f) => (f.received > 0 ? regular(f, f.received / Math.max(1, f.given)) : null),
    blurb: (f) => `Everything goes in, nothing comes out. ${f.name} soaked up ${plural(f.received, 'reaction')} and gave back ${n(f.given)}.`,
  },
  {
    id: 'cruise',
    name: 'A Cruise Ship',
    emoji: '🛳️',
    colors: ['#00c6ff', '#0072ff'],
    score: (f) => regular(f, f.weekend),
    blurb: (f) => `Mostly active on weekends, carries far too many people, and there's a buffet somewhere. ${pct(f.weekend)} of ${f.name}'s messages came on a Saturday or Sunday.`,
  },
  {
    id: 'monstertruck',
    name: 'A Monster Truck',
    emoji: '🚚',
    colors: ['#ee0979', '#ff6a00'],
    score: (f) => regular(f, f.sunday),
    blurb: (f) => `SUNDAY! SUNDAY! SUNDAY! ${pct(f.sunday)} of ${f.name}'s messages landed on a Sunday, which is when the big trucks come out.`,
  },
  {
    id: 'moai',
    name: 'An Easter Island Head',
    emoji: '🗿',
    colors: ['#5f2c82', '#49a09d'],
    score: (f) => regular(f, -f.givenPerMessage),
    blurb: (f) => `Stares out to sea and reacts to nothing. ${f.name} gave about ${perTen(f.givenPerMessage)} reactions for every 10 messages they sent.`,
  },
  {
    id: 'parthenon',
    name: 'The Parthenon',
    emoji: '🏛️',
    colors: ['#c79081', '#dfa579'],
    score: (f) => {
      const d = dayNum(f.firstDay);
      return d == null ? null : -d;
    },
    blurb: (f) => `Old, impressive, missing a few pieces. ${f.name} was there ${f.firstDay ? `from ${fmtDay(f.firstDay)}` : 'from the start'} and has been standing ever since.`,
  },
  {
    id: 'sequoia',
    name: 'A Giant Sequoia',
    emoji: '🌲',
    colors: ['#134e5e', '#71b280'],
    score: (f) => positive(f.streak),
    blurb: (f) => `Grows slowly, never moves, outlives everything around it. ${f.name} posted ${plural(f.streak, 'day')} in a row.`,
  },
  {
    id: 'sun',
    name: 'The Sun',
    emoji: '☀️',
    colors: ['#f7971e', '#ffd200'],
    score: (f) => regular(f, f.morning),
    blurb: (f) => `Up before everyone and impossible to look at directly. ${pct(f.morning)} of ${f.name}'s messages arrived between 5 and 9 AM.`,
  },
  {
    id: 'parmesan',
    name: 'A Wheel of Parmesan',
    emoji: '🧀',
    colors: ['#f2994a', '#f2c94c'],
    score: (f) => positive(f.gap),
    blurb: (f) => `Improves with age, mostly by being left alone in a cellar. ${f.name} once went ${plural(f.gap, 'day')} without a word.`,
  },
  {
    id: 'skillet',
    name: 'A Cast-Iron Skillet',
    emoji: '🍳',
    colors: ['#232526', '#414345'],
    score: (f) => positive(f.uniqueEmojis),
    blurb: (f) => `Seasoned by years of use, handles anything you throw at it. ${f.name} reacted with ${plural(f.uniqueEmojis, 'different emoji', 'different emojis')}.`,
  },
  {
    id: 'consciousness',
    name: 'The Definition of Consciousness',
    emoji: '🧠',
    colors: ['#8e2de2', '#4a00e0'],
    score: (f) => regular(f, f.spread),
    blurb: (f, t) => `Philosophers have spent 2,500 years failing to pin it down. Same with ${f.name}, whose messages were spread across the clock ${t ? "more evenly than anyone else's" : 'with no detectable pattern'}.`,
  },
  {
    id: 'thursday',
    name: 'The Concept of Thursday',
    emoji: '📆',
    colors: ['#4776e6', '#8e54e9'],
    score: (f) => regular(f, f.thursday),
    blurb: (f) => `Not the start of the week, not the end, quietly holding it all together. ${pct(f.thursday)} of ${f.name}'s messages fell on a Thursday.`,
  },
  {
    id: 'clock',
    name: 'A Grandfather Clock',
    emoji: '🕰️',
    colors: ['#603813', '#b29f94'],
    score: (f) => regular(f, f.office),
    blurb: (f) => `Large, wooden, keeps strict business hours. ${pct(f.office)} of ${f.name}'s messages were sent between 9 and 5 on a weekday.`,
  },
  {
    id: 'tectonic',
    name: 'A Tectonic Plate',
    emoji: '🌋',
    colors: ['#cb2d3e', '#ef473a'],
    score: (f) => regular(f, f.receivedPerMessage),
    blurb: (f) => `Moves about an inch a year, and every move sets something off. ${f.name}'s messages drew about ${perTen(f.receivedPerMessage)} reactions per 10 messages.`,
  },
  {
    id: 'bunyan',
    name: 'Paul Bunyan',
    emoji: '🪓',
    colors: ['#c31432', '#240b36'],
    score: growth,
    blurb: (f) =>
      f.secondHalf > f.firstHalf
        ? `A folk hero who never stopped growing. ${f.name} went from ${plural(f.firstHalf, 'message')} in the first half of the period to ${n(f.secondHalf)} in the second.`
        : `A folk hero who just kept chopping: ${plural(f.secondHalf, 'message')} from ${f.name} in the second half of the period.`,
  },
  {
    id: 'bigfoot',
    name: 'Bigfoot',
    emoji: '🦶',
    colors: ['#3e5151', '#decba4'],
    score: (f) => -f.messages,
    blurb: (f) =>
      f.messages
        ? `Many claim to have seen him. The evidence is blurry. ${f.name} was sighted ${plural(f.messages, 'time')} all year.`
        : `Many claim to have seen him. The evidence is blurry. ${f.name} never posted once, only reacted from the treeline.`,
  },
  {
    id: 'zeppelin',
    name: 'A Zeppelin',
    emoji: '🎈',
    colors: ['#757f9a', '#d7dde8'],
    score: (f) => {
      const g = growth(f);
      return g == null ? null : -g;
    },
    blurb: (f) => `Magnificent at launch, a little closer to the ground by the end. ${f.name} sent ${plural(f.firstHalf, 'message')} in the first half of the period and ${n(f.secondHalf)} in the second.`,
  },
  {
    id: 'liberty',
    name: 'The Statue of Liberty',
    emoji: '🗽',
    colors: ['#1d976c', '#93f9b9'],
    score: (f) => positive(f.partners),
    blurb: (f) => `Welcomes the tired, the poor, the huddled masses. ${f.name} traded back-and-forths with ${plural(f.partners, 'different person', 'different people')}.`,
  },
  {
    id: 'milkyway',
    name: 'The Milky Way',
    emoji: '🌌',
    colors: ['#141e30', '#243b55'],
    score: (f) => positive(f.awards),
    blurb: (f, t) => `Contains multitudes, most of them trophies. ${f.name} won ${plural(f.awards, 'award')} this year${top(t, ', the most in the chat')}.`,
  },
  {
    id: 'atlas',
    name: 'Atlas',
    emoji: '🌍',
    colors: ['#2193b0', '#6dd5ed'],
    score: (f) => positive(f.exchanges),
    blurb: (f) => `Holds up the sky so nobody else has to. ${f.name} was part of ${plural(f.exchanges, 'back-and-forth', 'back-and-forths')} with the rest of the chat.`,
  },
  {
    id: 'ottoman',
    name: 'The Ottoman Empire',
    emoji: '🛋️',
    colors: ['#614385', '#516395'],
    score: (f) => positive(f.activeMonths),
    blurb: (f) => `Vast, long-lasting, and also a footstool. ${f.name} was active in ${plural(f.activeMonths, 'different month')}.`,
  },
];

export const ANIMALS: CatalogEntry[] = [
  {
    id: 'hippo',
    name: 'Hippopotamus',
    emoji: '🦛',
    colors: ['#7f7fd5', '#86a8e7'],
    score: (f) => regular(f, f.afternoon),
    blurb: (f) => `Spends the morning submerged and surfaces after lunch. ${pct(f.afternoon)} of ${f.name}'s messages came between noon and 5 PM.`,
  },
  {
    id: 'elephant',
    name: 'Elephant',
    emoji: '🐘',
    colors: ['#757f9a', '#d7dde8'],
    score: (f) => positive(f.activeDays),
    blurb: (f) => `Never forgets, especially to show up. ${f.name} was in the chat on ${plural(f.activeDays, 'different day')}.`,
  },
  {
    id: 'dolphin',
    name: 'Dolphin',
    emoji: '🐬',
    colors: ['#00c6ff', '#0072ff'],
    score: (f) => regular(f, f.givenPerMessage),
    blurb: (f) => `Squeaks, claps and applauds absolutely everything. ${f.name} gave about ${perTen(f.givenPerMessage)} reactions for every 10 messages they sent.`,
  },
  {
    id: 'gorilla',
    name: 'Silverback Gorilla',
    emoji: '🦍',
    colors: ['#232526', '#414345'],
    score: (f) => positive(f.messages),
    blurb: (f, t) => `Big, loud, beats its chest. ${f.name} sent ${plural(f.messages, 'message')}${top(t, ', more than anyone')}.`,
  },
  {
    id: 'sloth',
    name: 'Sloth',
    emoji: '🦥',
    colors: ['#a8e063', '#56ab2f'],
    score: (f) => (f.activeDays ? -(f.messages / f.activeDays) : null),
    blurb: (f) => `Shows up, does very little, leaves. ${f.name} averaged ${(Math.round((f.messages / Math.max(1, f.activeDays)) * 10) / 10).toLocaleString()} messages on the days they turned up at all.`,
  },
  {
    id: 'owl',
    name: 'Owl',
    emoji: '🦉',
    colors: ['#0f2027', '#203a43'],
    score: (f) => regular(f, f.night),
    blurb: (f) => `Awake when nobody should be. ${pct(f.night)} of ${f.name}'s messages were sent between midnight and 5 AM.`,
  },
  {
    id: 'rooster',
    name: 'Rooster',
    emoji: '🐓',
    colors: ['#f7971e', '#ffd200'],
    score: (f) => regular(f, f.morning),
    blurb: (f) => `Announces the morning whether anyone wants it or not. ${pct(f.morning)} of ${f.name}'s messages came between 5 and 9 AM.`,
  },
  {
    id: 'buffalo',
    name: 'Water Buffalo',
    emoji: '🐃',
    colors: ['#603813', '#b29f94'],
    score: (f) => regular(f, f.office),
    blurb: (f) => `Grazes steadily through the working day. ${pct(f.office)} of ${f.name}'s messages were sent 9 to 5 on weekdays.`,
  },
  {
    id: 'whale',
    name: 'Blue Whale',
    emoji: '🐋',
    colors: ['#2193b0', '#6dd5ed'],
    score: (f) => positive(f.received),
    blurb: (f) => `Enormous, widely admired, mostly just floating there. ${f.name} received ${plural(f.received, 'reaction')}.`,
  },
  {
    id: 'bear',
    name: 'Grizzly Bear',
    emoji: '🐻',
    colors: ['#8e5f3d', '#c69c6d'],
    score: (f) => positive(f.gap),
    blurb: (f) => `Disappears for months and comes back hungry. ${f.name}'s longest hibernation lasted ${plural(f.gap, 'day')}.`,
  },
  {
    id: 'retriever',
    name: 'Golden Retriever',
    emoji: '🐕',
    colors: ['#f2994a', '#f2c94c'],
    score: (f) => positive(f.given),
    blurb: (f) => `Loves everyone, unconditionally and loudly. ${f.name} gave out ${plural(f.given, 'reaction')}.`,
  },
  {
    id: 'cat',
    name: 'House Cat',
    emoji: '🐈',
    colors: ['#614385', '#516395'],
    score: (f) => (f.received > 0 ? regular(f, f.received / Math.max(1, f.given)) : null),
    blurb: (f) => `Accepts affection, returns very little of it. ${f.name} received ${plural(f.received, 'reaction')} and gave ${n(f.given)}.`,
  },
  {
    id: 'peacock',
    name: 'Peacock',
    emoji: '🦚',
    colors: ['#11998e', '#38ef7d'],
    score: (f) => positive(f.uniqueEmojis),
    blurb: (f) => `Has to show off every colour it has. ${f.name} reacted with ${plural(f.uniqueEmojis, 'different emoji', 'different emojis')}.`,
  },
  {
    id: 'rhino',
    name: 'Rhinoceros',
    emoji: '🦏',
    colors: ['#485563', '#29323c'],
    score: (f) => f.peak?.count ?? null,
    blurb: (f) => `Charges once and flattens everything. ${f.name}'s biggest day: ${plural(f.peak?.count ?? 0, 'message')}${f.peak ? ` on ${fmtDay(f.peak.day)}` : ''}.`,
  },
  {
    id: 'octopus',
    name: 'Octopus',
    emoji: '🐙',
    colors: ['#ee0979', '#ff6a00'],
    score: (f) => positive(f.partners),
    blurb: (f) => `Eight arms, all of them busy. ${f.name} had back-and-forths with ${plural(f.partners, 'different person', 'different people')}.`,
  },
  {
    id: 'flamingo',
    name: 'Flamingo',
    emoji: '🦩',
    colors: ['#ff758c', '#ff7eb3'],
    score: (f) => regular(f, f.weekend),
    blurb: (f) => `Only ever seen on vacation, standing on one leg. ${pct(f.weekend)} of ${f.name}'s messages came on weekends.`,
  },
  {
    id: 'brontosaurus',
    name: 'Brontosaurus',
    emoji: '🦕',
    colors: ['#134e5e', '#71b280'],
    score: (f) => {
      const d = dayNum(f.firstDay);
      return d == null ? null : -d;
    },
    blurb: (f) => `Prehistoric, enormous, been here longer than anyone can remember. ${f.name} was already roaming the chat ${f.firstDay ? `on ${fmtDay(f.firstDay)}` : 'at the start'}.`,
  },
  {
    id: 'crocodile',
    name: 'Crocodile',
    emoji: '🐊',
    colors: ['#1d976c', '#93f9b9'],
    score: (f) => regular(f, f.receivedPerMessage),
    blurb: (f) => `Lies perfectly still for ages, then strikes. ${f.name}'s messages drew about ${perTen(f.receivedPerMessage)} reactions per 10 messages.`,
  },
  {
    id: 'camel',
    name: 'Camel',
    emoji: '🐫',
    colors: ['#c79081', '#dfa579'],
    score: (f) => (f.messages ? -f.activeDays : null),
    blurb: (f) => `Can go a very long time without a drink, or a message. ${f.name} showed up on ${plural(f.activeDays, 'day')} all year.`,
  },
  {
    id: 'ox',
    name: 'Ox',
    emoji: '🐂',
    colors: ['#c31432', '#240b36'],
    score: growth,
    blurb: (f) => `Gets stronger as the season goes on. ${f.name} sent ${plural(f.secondHalf, 'message')} in the second half of the period, after ${n(f.firstHalf)} in the first.`,
  },
  {
    id: 'panda',
    name: 'Giant Panda',
    emoji: '🐼',
    colors: ['#3e5151', '#decba4'],
    score: (f) => {
      const g = growth(f);
      return g == null ? null : -g;
    },
    blurb: (f) => `Started strong, then found the bamboo. ${f.name} went from ${plural(f.firstHalf, 'message')} in the first half of the period to ${n(f.secondHalf)} in the second.`,
  },
  {
    id: 'unicorn',
    name: 'Unicorn',
    emoji: '🦄',
    colors: ['#b24592', '#f15f79'],
    score: (f) => -f.messages,
    blurb: (f) =>
      f.messages
        ? `Rarely seen, possibly not real. ${f.name} sent ${plural(f.messages, 'message')} all year.`
        : `Rarely seen, possibly not real. ${f.name} never sent a single message, only reactions.`,
  },
  {
    id: 'lobster',
    name: 'Lobster',
    emoji: '🦞',
    colors: ['#cb2d3e', '#ef473a'],
    score: (f) => positive(f.awards),
    blurb: (f) => `Allegedly immortal, definitely decorated. ${f.name} won ${plural(f.awards, 'award')}.`,
  },
  {
    id: 'hedgehog',
    name: 'Hedgehog',
    emoji: '🦔',
    colors: ['#8e5f3d', '#c69c6d'],
    score: (f) => (f.given >= REGULAR && f.topEmoji ? f.topEmojiShare : null),
    blurb: (f) => `Has exactly one defensive move and uses it every time. ${pct(f.topEmojiShare)} of ${f.name}'s reactions were ${f.topEmoji ?? 'the same emoji'}.`,
  },
  {
    id: 'pigeon',
    name: 'Pigeon',
    emoji: '🐦',
    colors: ['#4776e6', '#8e54e9'],
    score: (f) => regular(f, f.spread),
    blurb: (f) => `Pecks at the chat at every hour of the day and night. ${f.name} posted in ${plural(f.hours.filter((h) => h > 0).length, 'different hour')} of the 24.`,
  },
];

/** Words of wisdom. {name}, {messages}, {given}, {hour}, {emoji} and {next} (the coming year) are filled in. */
export const WISDOM: string[] = [
  'Measure twice, cut never. Simply learn to live with the plank.',
  'When one door closes, it was probably the wind. Do not investigate.',
  'Hydrate exclusively with soup. Soup is just water with ambition.',
  'If you see a goose in {next}, it saw you first. Act accordingly.',
  'The early bird gets the worm. Let it. You do not need a worm.',
  'Buy one shoe. Let fate handle the rest.',
  'Never trust a man who owns two ladders.',
  'If life gives you lemons, store them at room temperature, away from direct sunlight.',
  "You miss 100% of the shots you don't take, and about 94% of the ones you do. Pace yourself.",
  "Walk into every room in {next} as if you've been asked to identify the body. Dignity. Purpose. Mild concern.",
  'A watched pot never boils, so watch the toaster instead. Nobody suspects the toaster.',
  "Don't count your chickens before they hatch. Count them afterwards, loudly, at a party.",
  'Your lucky number for {next} is 4.6. Do not round it.',
  'Read the terms and conditions once, out loud, to a horse.',
  '{name}, you sent {messages} messages this year. In {next}, send just one, but make it count. Make it about cheese.',
  'Stand up straight. Not for your posture. For the drama.',
  'When in doubt, mumble with your chest.',
  'The secret to happiness is a second freezer.',
  'Every cloud has a silver lining, which is exactly why you should never trust a cloud.',
  '{name}, your peak hour was {hour}. In {next}, consider also being awake for some of the others.',
  'Embrace change. Keep it in a jar. Never spend it.',
  "If you can't beat them, join them, then beat them from the inside, slowly, with a spoon.",
  'Treat every Tuesday like it owes you money.',
  'Before any big decision in {next}, consult a ham.',
  'Never apologise for taking up space. Units are measured, not apologised for.',
  '{name}, you gave out {given} reactions this year. In {next}, react only to the weather.',
  'Learn one magic trick and perform it badly at a wedding.',
  'Fold fitted sheets with the confidence of someone who has never seen one before.',
  "Always carry a spare spoon. You'll know when.",
  'Sleep is just time travel to breakfast. Travel often.',
  '{name}, your go-to reaction was {emoji}. In {next}, deliver it to someone in person, with no explanation.',
  'Look both ways before crossing the street, then once more in case the street changed its mind.',
  "If a job's worth doing, it's worth doing at 3 AM in the group chat.",
  'Respect your elders, especially geese.',
];

/** Whether this person has the stats a line quotes. */
const needs = (w: string, f: PersonFeatures) =>
  (f.messages > 0 || !/\{(messages|hour)\}/.test(w)) && (f.given > 0 || !w.includes('{given}')) && (!!f.topEmoji || !w.includes('{emoji}'));

const peakHour = (f: PersonFeatures) => f.hours.reduce((best, c, h) => (c > f.hours[best] ? h : best), 0);

export function fillWisdom(w: string, f: PersonFeatures, next: string): string {
  return w
    .replace(/\{name\}/g, f.name)
    .replace(/\{messages\}/g, n(f.messages))
    .replace(/\{given\}/g, n(f.given))
    .replace(/\{hour\}/g, fmtHour(peakHour(f)))
    .replace(/\{emoji\}/g, f.topEmoji ?? '')
    .replace(/\{next\}/g, next);
}

// ---------------------------------------------------------------------------------------------
// Assignment

/** Deterministic noise in [0, 1) from a string (FNV-1a). */
function noise(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 2 ** 32;
}

interface Placement {
  entry: CatalogEntry;
  top: boolean;
}

/** How well each person fits an entry, as a percentile within the chat (1 = best), or null. */
function percentiles(entry: CatalogEntry, features: PersonFeatures[]): Map<string, { pct: number; top: boolean }> {
  const scored = features.map((f) => ({ id: f.id, s: entry.score(f) })).filter((x): x is { id: string; s: number } => x.s != null && Number.isFinite(x.s));
  const out = new Map<string, { pct: number; top: boolean }>();
  for (const x of scored) {
    const above = scored.filter((y) => y.s > x.s).length;
    const below = scored.filter((y) => y.s < x.s).length;
    out.set(x.id, { pct: scored.length > 1 ? below / (scored.length - 1) : 0.5, top: above === 0 && scored.length > 1 && below > 0 });
  }
  return out;
}

/**
 * One entry per person, each entry used once while there are enough. Pinned people keep their entry.
 * Best fits are handed out first; the seed nudges near-ties so "Reshuffle" gives a different mix.
 */
function assign(catalog: CatalogEntry[], features: PersonFeatures[], pinned: Map<string, string>, seed: number): Map<string, Placement> {
  const ranks = new Map(catalog.map((e) => [e.id, percentiles(e, features)]));
  const out = new Map<string, Placement>();
  const used = new Set<string>();
  for (const [pid, eid] of pinned) {
    const entry = catalog.find((e) => e.id === eid);
    if (!entry) continue;
    out.set(pid, { entry, top: !!ranks.get(eid)?.get(pid)?.top });
    used.add(eid);
  }
  // Repeat rounds only when there are more people than entries.
  while (out.size < features.length) {
    const free = catalog.filter((e) => !used.has(e.id));
    const pool = free.length ? free : catalog;
    const pairs: { pid: string; entry: CatalogEntry; w: number }[] = [];
    for (const f of features) {
      if (out.has(f.id)) continue;
      for (const entry of pool) {
        const r = ranks.get(entry.id)!.get(f.id);
        // Entries a person can't have (no data) are a last resort.
        pairs.push({ pid: f.id, entry, w: (r ? r.pct : -1) + noise(`${seed}|${f.id}|${entry.id}`) * 0.15 });
      }
    }
    pairs.sort((a, b) => b.w - a.w);
    const taken = new Set<string>();
    for (const p of pairs) {
      if (out.has(p.pid) || taken.has(p.entry.id)) continue;
      out.set(p.pid, { entry: p.entry, top: !!ranks.get(p.entry.id)!.get(p.pid)?.top });
      taken.add(p.entry.id);
      used.add(p.entry.id);
    }
    if (!free.length) used.clear();
  }
  return out;
}

/** Edits the creator made to one person's pick in the builder. Blank fields keep the generated value. */
export interface PickOverride {
  /** Catalog id to use instead of the automatic one. */
  pick?: string;
  name?: string;
  blurb?: string;
  /** Uploaded picture (data:image/... URL). */
  image?: string;
}

export interface PersonaOverride {
  unit?: PickOverride;
  animal?: PickOverride;
  wisdom?: string;
}

export const isImageDataUrl = (s: string | undefined): s is string => !!s && /^data:image\/(png|jpeg|webp|gif);base64,/.test(s);

/** Assign everyone a spirit unit, an animal and some wisdom. `overrides` is keyed by bundle person id (p1...). */
export function assignPersonas(
  bundle: SnapshotBundle,
  opts: { seed?: number; overrides?: Record<string, PersonaOverride>; nextYear?: string } = {},
): Record<string, Persona> {
  const seed = opts.seed ?? 0;
  const overrides = opts.overrides ?? {};
  const features = personFeatures(bundle);
  const next = opts.nextYear ?? 'the year ahead';

  const pick = (kind: 'unit' | 'animal', catalog: CatalogEntry[]) => {
    const pinned = new Map<string, string>();
    for (const f of features) {
      const id = overrides[f.id]?.[kind]?.pick;
      if (id && catalog.some((e) => e.id === id)) pinned.set(f.id, id);
    }
    return assign(catalog, features, pinned, seed);
  };
  const units = pick('unit', UNITS);
  const animals = pick('animal', ANIMALS);

  const resolve = (f: PersonFeatures, placed: Placement, ov: PickOverride | undefined): PersonaPick => ({
    id: placed.entry.id,
    name: ov?.name?.trim() || placed.entry.name,
    emoji: placed.entry.emoji,
    colors: placed.entry.colors,
    blurb: ov?.blurb?.trim() || placed.entry.blurb(f, placed.top),
    ...(isImageDataUrl(ov?.image) ? { image: ov!.image } : {}),
  });

  // Wisdom: everyone gets a different line; ones that can quote their own stats are preferred.
  const wisdom = new Map<string, string>();
  const pairs: { pid: string; i: number; w: number }[] = [];
  for (const f of features) {
    WISDOM.forEach((w, i) => {
      if (!needs(w, f)) return;
      pairs.push({ pid: f.id, i, w: noise(`${seed}|wisdom|${f.id}|${i}`) + (w.includes('{name}') ? 0.25 : 0) });
    });
  }
  pairs.sort((a, b) => b.w - a.w);
  const usedLines = new Set<number>();
  for (const p of pairs) {
    if (wisdom.has(p.pid) || usedLines.has(p.i)) continue;
    wisdom.set(p.pid, fillWisdom(WISDOM[p.i], features.find((f) => f.id === p.pid)!, next));
    usedLines.add(p.i);
  }

  const out: Record<string, Persona> = {};
  for (const f of features) {
    const ov = overrides[f.id];
    out[f.id] = {
      unit: resolve(f, units.get(f.id)!, ov?.unit),
      animal: resolve(f, animals.get(f.id)!, ov?.animal),
      // More people than lines: reuse the generic first line.
      wisdom: ov?.wisdom?.trim() || wisdom.get(f.id) || fillWisdom(WISDOM[0], f, next),
    };
  }
  return out;
}

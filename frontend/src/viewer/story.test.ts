import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from '../core/engine';
import { buildSnapshot } from '../core/snapshot/build';
import { defaultFeaturedAwards, featuredAwards } from '../core/snapshot/featured';
import type { SnapshotBundle } from '../core/snapshot/types';
import { loadSql } from '../core/testing/signalDb';
import { ANIMALS, assignPersonas, UNITS, WISDOM } from '../components/personas';
import { personFeatures, type PersonFeatures } from './personStats';
import { compareToGroup } from './compare';
import { fmtRange } from './format';
import { buildPersonalCards, buildStoryCards, cardLayout, parseCardLine, quizScoreCard, runsText } from './storyCards';

/** The Wrapped story's structure: welcome, separate messages/reactions, runner-ups, rankings, a few awards. */
let engine: Engine;
const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus'];
const filters = { timeZone: 'UTC', conversationIds: ['group:g'], startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2027, 0, 1) - 1 };

beforeAll(async () => {
  engine = new Engine(await loadSql());
  const db = engine.db;
  NAMES.forEach((n, i) => db.run('INSERT INTO person (id, display_name) VALUES (?, ?)', [`p${i}`, n]));
  db.run(`INSERT INTO conversation (id, kind, name) VALUES ('group:g', 'group', 'Units')`);
  let t = Date.UTC(2026, 0, 2, 12);
  const ids: string[] = [];
  // Round-robin chatter with skew so every pair has some back-and-forths.
  for (let i = 0; i < 400; i++) {
    const author = `p${(i * 3 + (i % 5)) % NAMES.length}`;
    const id = `group:g|${author}|${(t += 120_000 + (i % 7) * 3_600_000)}`;
    db.run(`INSERT INTO message (id, conversation_id, author_id, sent_at, kind, body, body_length, sources) VALUES (?, 'group:g', ?, ?, 'text', 'hi there', 8, 1)`, [id, author, t]);
    ids.push(id);
  }
  ids.forEach((id, i) => {
    const reactor = `p${(i + 1) % NAMES.length}`;
    if (!id.includes(`|${reactor}|`)) db.run(`INSERT INTO reaction (message_id, reactor_id, emoji, reacted_at) VALUES (?, ?, ?, ?)`, [id, reactor, ['😂', '❤️', '😮', '👍'][i % 4], Date.UTC(2026, 6, 1)]);
  });
});

const bundleWith = (opts: { featuredAwards?: string[]; customAwards?: { id: string; title: string; type: 'keyword'; keywords: string[] }[] } = {}): SnapshotBundle =>
  buildSnapshot(engine.db, { filters, title: 'Units Wrapped', ...opts }).bundle;

describe('Wrapped story', () => {
  it('says which time zone the time-of-day cards use, naming anyone counted in their own', () => {
    const built = bundleWith();
    const b = { ...built, meta: { ...built.meta, timeZone: 'America/Los_Angeles' } };
    expect(buildStoryCards(b).find((c) => c.key === 'hour')?.note).toBe('Times are in Pacific Time.');
    const [first, second] = b.people;
    const own = { ...b, meta: { ...b.meta, personTimeZones: { [first.id]: 'America/New_York' } } };
    expect(buildStoryCards(own).find((c) => c.key === 'hour')?.note).toBe(`Times are in Pacific Time. ${first.name}'s are in Eastern Time.`);
    expect(buildPersonalCards(own, first.id).find((c) => c.key === 'me-time')?.note).toBe('Times are in Eastern Time.');
    expect(buildPersonalCards(own, second.id).find((c) => c.key === 'me-time')?.note).toBe('Times are in Pacific Time.');
  });

  it('opens with a welcome for the year and the chat', () => {
    const intro = buildStoryCards(bundleWith())[0];
    expect(intro.big).toBe('Welcome to your 2026 Signal Snapshot');
    expect(intro.lines[0]).toBe('for the Units group chat');
  });

  it('dates the period by the days that have messages, not the end of the year', () => {
    const meta = { ...bundleWith().meta, timeZone: 'America/Los_Angeles', startMs: Date.UTC(2026, 0, 1, 8), endMs: Date.UTC(2027, 0, 1, 7, 59) };
    const show = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
    expect(fmtRange(meta)).toBe(`${show('2026-01-01')} – ${show('2026-12-31')}`);
    expect(fmtRange(meta, ['2026-05-03', '2026-12-20'])).toBe(`${show('2026-05-03')} – ${show('2026-12-20')}`);
    expect(fmtRange({ ...meta, startMs: null, endMs: null }, ['2026-05-03', '2026-12-20'])).toBe(`${show('2026-05-03')} – ${show('2026-12-20')}`);
    const b = bundleWith();
    expect(buildStoryCards(b)[0].label).toBe(fmtRange(b.meta, b.cube.days));
  });

  it('gives messages and reactions their own cards', () => {
    const cards = buildStoryCards(bundleWith());
    const messages = cards.find((c) => c.key === 'messages')!;
    expect(messages.lines.join(' ')).not.toMatch(/reaction/);
    expect(cards.find((c) => c.key === 'reactions')?.big).toBeTruthy();
  });

  it('labels the duo runner-ups, up to four of them', () => {
    const duos = buildStoryCards(bundleWith()).find((c) => c.key === 'duos')!;
    expect(duos.sections?.[0].title).toBe('Runner-ups');
    expect(duos.sections?.[0].lines).toHaveLength(4);
    expect(duos.sections?.[0].lines[0]).toMatch(/^#2 /);
  });

  it('explains the top chatters', () => {
    const chatters = buildStoryCards(bundleWith()).find((c) => c.key === 'chatters')!;
    expect(chatters.note).toMatch(/Messages sent/);
    expect(chatters.lines[0]).toMatch(/^#1 .+: [\d,]+ \(\d+%\)$/);
  });

  it('shows the rankings as their own section, then the featured awards as a separate one', () => {
    const b = bundleWith({ featuredAwards: ['most_messages_sent', 'most_reactions_received', 'nope'] });
    const cards = buildStoryCards(b);
    const at = (key: string) => cards.findIndex((c) => c.key === key);
    const rankIntro = at('rankings-intro');
    const funniest = at('rank-funniestUsers');
    const awardIntro = at('awards-intro');
    const firstAward = cards.findIndex((c) => c.key.startsWith('award-'));
    const lastRank = cards.map((c) => c.key).findLastIndex((k) => k.startsWith('rank-'));
    expect(rankIntro).toBeGreaterThan(0);
    expect(funniest).toBeGreaterThan(rankIntro);
    expect(awardIntro).toBeGreaterThan(lastRank);
    expect(firstAward).toBe(awardIntro + 1);
    expect(cards[rankIntro]).toMatchObject({ big: 'Some rankings', lines: [] });
    expect(cards[awardIntro]).toMatchObject({ label: 'Next up', big: 'Some awards', lines: [], note: expect.stringMatching(/Every other award/) });
    expect(cards[funniest].lines.length).toBeLessThanOrEqual(10);
    expect(cards[funniest]).toMatchObject({ note: expect.stringMatching(/😂/), noteFirst: true, noteCollapsed: true });
    expect(cards[funniest].lines[0]).toMatch(/^#1  .+: [\d,]+ laughs \(\d+\.\d per laughed-at message\)$/);
    expect(cards.filter((c) => c.key.startsWith('award-')).map((c) => c.key)).toEqual(['award-most_messages_sent', 'award-most_reactions_received']);
  });

  it("features the group's custom awards first by default, at most ten", () => {
    const b = bundleWith({ customAwards: [{ id: 'hi', title: 'Greeter', type: 'keyword', keywords: ['hi'] }] });
    expect(b.meta.featuredAwards?.[0]).toBe('custom:hi');
    expect(b.meta.featuredAwards!.length).toBeLessThanOrEqual(10);
    expect(defaultFeaturedAwards(b.analytics.awards)).toEqual(b.meta.featuredAwards);
    // Older bundles without the field fall back to the default.
    expect(featuredAwards(b.analytics.awards, undefined)).toEqual(b.meta.featuredAwards);
  });
});

/** A chat where p1 talks and reacts far more than anyone, so they stand out on several stats. */
const skew = <B extends SnapshotBundle>(b: B): B => ({
  ...b,
  people: b.people.map((p) => (p.id === 'p1' ? { ...p, messages: p.messages * 3, reactionsGiven: p.reactionsGiven * 4 } : p)),
});

describe('Personal cards', () => {
  const withPersonas = (opts: Parameters<typeof assignPersonas>[1] = {}) => {
    const b = bundleWith();
    return { ...b, personas: assignPersonas(b, { nextYear: '2027', ...opts }) };
  };
  const broken = /undefined|NaN|Infinity|null|\{\w+\}/;

  it('adds a body part and custom emoji only where the creator wrote them', () => {
    const b = withPersonas({
      overrides: { p1: { unit: { name: 'A unit of static', emoji: '📻', blurb: 'Hums.' }, bodyPart: { name: 'The ear', emoji: '👂', blurb: 'Listens.' } } },
    });
    expect(b.personas.p1.unit).toMatchObject({ name: 'A unit of static', emoji: '📻', blurb: 'Hums.' });
    expect(b.personas.p1.bodyPart).toMatchObject({ name: 'The ear', emoji: '👂', blurb: 'Listens.' });
    expect(b.personas.p2.bodyPart).toBeUndefined();
    const keys = buildPersonalCards(b, 'p1').map((c) => c.key);
    expect(keys.indexOf('me-bodypart')).toBe(keys.indexOf('me-unit') + 1);
    expect(keys.indexOf('me-animal')).toBe(keys.indexOf('me-bodypart') + 1);
    expect(buildPersonalCards(b, 'p1').find((c) => c.key === 'me-bodypart')).toMatchObject({ label: 'Your body part', big: 'The ear', lines: ['Listens.'] });
    expect(buildPersonalCards(b, 'p2').some((c) => c.key === 'me-bodypart')).toBe(false);
    // An empty name means no body part.
    expect(withPersonas({ overrides: { p1: { bodyPart: { name: '  ', blurb: 'x' } } } }).personas.p1.bodyPart).toBeUndefined();
  });

  it('gives everyone a different unit, animal and line of wisdom, explained by name', () => {
    const b = withPersonas();
    const ps = b.people.map((p) => ({ p, x: b.personas[p.id] }));
    expect(new Set(ps.map(({ x }) => x.unit?.id)).size).toBe(b.people.length);
    expect(new Set(ps.map(({ x }) => x.animal?.id)).size).toBe(b.people.length);
    expect(new Set(ps.map(({ x }) => x.wisdom)).size).toBe(b.people.length);
    for (const { p, x } of ps) {
      for (const pick of [x.unit!, x.animal!]) {
        expect(pick.blurb).toContain(p.name);
        expect(pick.blurb).not.toMatch(/\byou\b/i);
        expect(pick.blurb).not.toMatch(broken);
        expect(pick.emoji).toBeTruthy();
      }
      expect(x.wisdom).not.toMatch(broken);
    }
  });

  it('is stable for a seed, reshuffles with another, and keeps the creator\'s edits', () => {
    expect(withPersonas().personas).toEqual(withPersonas().personas);
    const a = withPersonas({ seed: 0 }).personas;
    const c = withPersonas({ seed: 7 }).personas;
    expect(Object.keys(a).some((k) => a[k].wisdom !== c[k].wisdom || a[k].unit?.id !== c[k].unit?.id)).toBe(true);

    const pinned = withPersonas({ overrides: { p1: { unit: { pick: 'kilogram', name: 'Le Grand K', blurb: 'Custom reason.' }, wisdom: 'Eat soup.' } } }).personas;
    expect(pinned.p1.unit).toMatchObject({ id: 'kilogram', name: 'Le Grand K', blurb: 'Custom reason.' });
    expect(pinned.p1.wisdom).toBe('Eat soup.');
    expect(Object.entries(pinned).filter(([id, x]) => id !== 'p1' && x.unit?.id === 'kilogram')).toEqual([]);
  });

  it('only accepts uploaded pictures as data: images', () => {
    const ok = 'data:image/jpeg;base64,AAAA';
    const ps = withPersonas({ overrides: { p1: { unit: { image: ok } }, p2: { unit: { image: 'https://example.com/x.png' } } } }).personas;
    expect(ps.p1.unit?.image).toBe(ok);
    expect(ps.p2.unit?.image).toBeUndefined();
  });

  it('has 20+ units and animals whose reasons read well even for someone who never posted', () => {
    expect(UNITS.length).toBeGreaterThanOrEqual(20);
    expect(ANIMALS.length).toBeGreaterThanOrEqual(20);
    expect(WISDOM.length).toBeGreaterThanOrEqual(20);
    for (const cat of [UNITS, ANIMALS]) expect(new Set(cat.map((e) => e.id)).size).toBe(cat.length);
    const real = personFeatures(bundleWith())[0];
    const silent: PersonFeatures = { ...real, name: 'Zed', messages: 0, given: 0, received: 0, receivedPerMessage: 0, givenPerMessage: 0, hours: Array(24).fill(0), weekdays: Array(7).fill(0), night: 0, morning: 0, afternoon: 0, office: 0, weekend: 0, sunday: 0, thursday: 0, spread: 0, activeDays: 0, activeMonths: 0, streak: 0, gap: 0, peak: null, firstDay: null, firstHalf: 0, secondHalf: 0, uniqueEmojis: 0, topEmoji: null, topEmojiShare: 0, partners: 0, exchanges: 0, awards: 0 };
    for (const e of [...UNITS, ...ANIMALS]) {
      for (const f of [real, silent]) {
        const text = e.blurb(f, false);
        expect(text, e.id).toContain(f.name);
        expect(text, e.id).not.toMatch(broken);
      }
    }
  });

  it("shows the viewer's stats and awards, then their unit, animal and wisdom", () => {
    const b = skew(withPersonas());
    const cards = buildPersonalCards(b, 'p1');
    expect(cards.map((c) => c.key)).toEqual(['me-messages', 'me-reactions', 'me-time', 'me-soulmate', 'me-standout', 'me-compare', 'me-awards', 'me-unit', 'me-animal', 'me-wisdom']);
    const name = b.people[0].name;
    expect(cards[0].label).toBe(`${name}'s year`);
    expect(cards.find((c) => c.key === 'me-unit')).toMatchObject({ label: 'Your spirit unit', big: b.personas.p1.unit!.name, picture: { emoji: b.personas.p1.unit!.emoji } });
    expect(cards.find((c) => c.key === 'me-animal')?.label).toBe('Your animal doppelgänger');
    expect(cards.find((c) => c.key === 'me-wisdom')).toMatchObject({ label: 'Words of wisdom for 2027', quote: b.personas.p1.wisdom });
    for (const c of cards) expect([c.label, c.big, ...c.lines].join(' ')).not.toMatch(broken);
  });

  it('without spirit units, the personal cards are just stats and awards', () => {
    expect(buildPersonalCards(skew(bundleWith()), 'p1').map((c) => c.key)).toEqual(['me-messages', 'me-reactions', 'me-time', 'me-soulmate', 'me-standout', 'me-compare', 'me-awards']);
  });
});

describe('Compared to the group', () => {
  const broken = /undefined|NaN|Infinity|null/;

  it("leads with the viewer's most extreme stat, then lists the next few", () => {
    const b = skew(bundleWith());
    const all = compareToGroup(b, 'p1');
    expect(all.length).toBeGreaterThan(1);
    expect(all.map((c) => c.score)).toEqual([...all.map((c) => c.score)].sort((x, y) => y - x));
    const cards = buildPersonalCards(b, 'p1');
    const head = cards.find((c) => c.key === 'me-standout')!;
    expect(head.big).toMatch(/^[\d.,]+×$|^#\d+$/);
    expect(head.lines[1]).toMatch(/Everyone else: .+ on average\.$/);
    const list = cards.find((c) => c.key === 'me-compare')!;
    expect(list.lines.length).toBeLessThanOrEqual(5);
    for (const c of [head, list]) expect([c.label, c.big, ...c.lines].join(' ')).not.toMatch(broken);
  });

  it('says so when someone stands out nowhere', () => {
    const b = bundleWith();
    const plain = b.people.find((p) => compareToGroup(b, p.id).length === 0)!;
    const cards = buildPersonalCards(b, plain.id);
    expect(cards.find((c) => c.key === 'me-standout')).toMatchObject({ big: 'Nowhere' });
    expect(cards.find((c) => c.key === 'me-compare')).toBeUndefined();
  });

  it('without a headline stat, still lists the ways someone differs', () => {
    const b = bundleWith();
    const some = b.people.find((p) => {
      const all = compareToGroup(b, p.id);
      return all.length > 0 && !all.some((c) => c.direction === 'high' && !['emoji', 'awards'].includes(c.key));
    });
    if (!some) return; // the fixture may not have such a person
    const cards = buildPersonalCards(b, some.id);
    expect(cards.find((c) => c.key === 'me-standout')).toBeUndefined();
    expect(cards.find((c) => c.key === 'me-compare')?.lines.length).toBeGreaterThan(0);
  });

  it('only claims a top spot when the person really is #1 or #2, and a bottom spot when they are last', () => {
    const b = skew(bundleWith());
    for (const p of b.people) {
      for (const c of compareToGroup(b, p.id)) {
        if (c.key === 'emoji') continue;
        if (c.direction === 'high') expect(c.rank).toBeLessThanOrEqual(2);
        else expect(c.rank).toBe(c.of);
        if (c.direction === 'high' && c.tied) expect(c.line).toMatch(/^Joint #/);
        expect(c.line).not.toMatch(broken);
      }
    }
  });

  it('finds an extreme low: someone who never reacts is the stingiest', () => {
    const b = bundleWith();
    const quiet = b.people[b.people.length - 1];
    const tweaked = { ...b, people: b.people.map((p) => (p.id === quiet.id ? { ...p, reactionsGiven: 0 } : p)) };
    const lows = compareToGroup(tweaked, quiet.id).filter((c) => c.direction === 'low');
    expect(lows.map((c) => c.key)).toContain('given');
    expect(lows.find((c) => c.key === 'given')!.line).toMatch(/^Fewest reactions given: 0 reactions, against an average of/);
  });
});

describe('card layout', () => {
  it('reads ranked rows, facts and sentences', () => {
    expect(parseCardLine('#1  Ann Lee: 1,234 laughs (12 per 100)')).toEqual({ kind: 'ranked', rank: 1, name: 'Ann Lee', value: '1,234 laughs', detail: '12 per 100' });
    expect(parseCardLine('#3  Ann & Bob: 88')).toEqual({ kind: 'ranked', rank: 3, name: 'Ann & Bob', value: '88', detail: undefined });
    expect(parseCardLine('#2 night owl (of 7)')).toEqual({ kind: 'ranked', rank: 2, name: 'night owl', value: 'of 7' });
    expect(parseCardLine('Most generous: Ann (12 given)')).toEqual({ kind: 'fact', label: 'Most generous', value: 'Ann', detail: '12 given' });
    expect(parseCardLine('Busiest day: 3 March, with 412 messages.')).toEqual({ kind: 'fact', label: 'Busiest day', value: '3 March, with 412 messages.', detail: undefined });
    expect(parseCardLine('#1 for longest streak: 32 days in a row, 4.3× the group average.').kind).toBe('fact');
    expect(parseCardLine('Ann: 930 messages. Everyone else: 145 messages on average.')).toEqual({
      kind: 'text',
      text: 'Ann: 930 messages. Everyone else: 145 messages on average.',
    });
    expect(parseCardLine("That's 12 a day.")).toEqual({ kind: 'text', text: "That's 12 a day." });
  });

  it('lifts the words that finish the headline into a caption', () => {
    const l = cardLayout({ key: 'm', label: 'Together you sent', big: '9,000', lines: ['messages', "That's 12 a day.", 'Busiest day: 3 March'] });
    expect(l.caption).toBe('messages');
    expect(l.items.map((i) => i.kind)).toEqual(['text', 'fact']);
    expect(cardLayout({ key: 'c', label: 'Top chatters', lines: ['#1  Ann: 5 (50%)'] }).caption).toBeUndefined();
    expect(cardLayout({ key: 'u', label: 'Unit', big: 'Andre', lines: ['A very long blurb about why this person got this unit, really.'] }).caption).toBeUndefined();
  });
});

describe('graphics', () => {
  it('charts messages by weekday, hour and month, highlighting the peak', () => {
    const b = bundleWith();
    const cards = buildStoryCards(b);
    const chart = (key: string) => cards.find((c) => c.key === key)!.chart!;
    const total = b.analytics.kpis.total_messages;
    const sum = (xs: number[]) => xs.reduce((a, n) => a + n, 0);
    const peak = (xs: number[]) => xs.indexOf(Math.max(...xs));

    const week = chart('messages');
    expect(week.values).toHaveLength(7);
    expect(sum(week.values)).toBe(total);
    expect(week.highlight).toBe(peak(week.values));

    const hours = chart('hour');
    expect(hours.values).toHaveLength(24);
    expect(sum(hours.values)).toBe(total);
    expect(hours.highlight).toBe(peak(hours.values));

    // Months need at least three to be worth a chart.
    const month = cards.find((c) => c.key === 'month');
    if (month?.chart) {
      expect(sum(month.chart!.values)).toBe(total);
      expect(month.chart!.highlight).toBe(peak(month.chart!.values));
    }

    const p = b.people[0];
    const mine = buildPersonalCards(b, p.id);
    expect(mine.find((c) => c.key === 'me-time')!.chart!.values).toHaveLength(24);
    const myMonths = mine.find((c) => c.key === 'me-messages')!.chart;
    if (myMonths) expect(sum(myMonths.values)).toBe(p.messages);
  });
});

describe('personal reactions and partner', () => {
  it('lists up to 10 of their reactions and says received and made', () => {
    const b = bundleWith();
    const p = b.people[0];
    const card = buildPersonalCards(b, p.id).find((c) => c.key === 'me-reactions')!;
    const given = b.cube.topEmojiGiven[p.id];
    expect(card.sections?.[0]?.lines).toEqual(given.slice(0, 10).map((e, k) => `#${k + 1}  ${e.emoji}: ${e.count.toLocaleString()}`));
    expect(card.lines.some((l) => /^Biggest fan: .+ \([\d,]+ reactions received\)$/.test(l))).toBe(true);
    expect(card.lines.some((l) => /^Reacted to most: .+ \([\d,]+ reactions made\)$/.test(l))).toBe(true);
  });

  it('shows their Signal Soulmate, with their own duo as the subtitle, a different one per person', () => {
    const b = bundleWith();
    const plain = buildPersonalCards(b, b.people[0].id).find((c) => c.key === 'me-soulmate')!;
    expect(plain).toMatchObject({ label: 'Signal Soulmate', big: expect.any(String) });
    expect(plain.subtitle).toBeUndefined();
    expect(plain.lines[0]).toMatch(new RegExp(`^[\\d,]+ back-and-forths with ${b.people[0].name}$`));
    // The partner isn't repeated on the "When … texts" card.
    expect(buildPersonalCards(b, b.people[0].id).find((c) => c.key === 'me-time')!.lines.some((l) => /back-and-forths/.test(l))).toBe(false);
    const withDuos = buildSnapshot(engine.db, {
      filters,
      title: 't',
      duos: [
        ['Bonnie', 'Clyde'],
        ['salt', 'pepper'],
      ],
    }).bundle;
    expect(withDuos.duos?.p1).toEqual(['Bonnie', 'Clyde']);
    expect(withDuos.duos?.p2).toEqual(['salt', 'pepper']);
    const subtitle = (id: string) => buildPersonalCards(withDuos, id).find((c) => c.key === 'me-soulmate')!.subtitle!;
    expect(subtitle('p1')).toEqual([{ text: 'The ' }, { text: 'Bonnie', strong: true }, { text: ' to your ' }, { text: 'Clyde', strong: true }]);
    expect(runsText(subtitle('p2'))).toBe('The salt to your pepper');
  });

  it('shows their write-up right before their words of wisdom, or last without one', () => {
    const b = bundleWith();
    const p = b.people[0];
    // A colon early on must not turn the write-up into a "Label: value" line.
    const text = 'In short: a deadpan summary of a big year.';
    const withBlurb = { ...b, blurbs: { [p.id]: text } };
    const cards = buildPersonalCards(withBlurb, p.id);
    const card = cards.find((c) => c.key === 'me-blurb')!;
    expect(card).toMatchObject({ label: 'Your year in a nutshell', big: p.name, lines: [text] });
    expect(cardLayout(card)).toEqual({ caption: undefined, items: [{ kind: 'text', text }], sections: [] });
    expect(cards[cards.length - 1].key).toBe('me-blurb');
    const wise = { ...withBlurb, personas: { [p.id]: { wisdom: 'Never trust a ladder.' } } } as unknown as typeof b;
    const keys = buildPersonalCards(wise, p.id).map((c) => c.key);
    expect(keys.slice(-2)).toEqual(['me-blurb', 'me-wisdom']);
    expect(buildPersonalCards(b, p.id).some((c) => c.key === 'me-blurb')).toBe(false);
  });
});

describe('quizzes', () => {
  it('sprinkles up to six quizzes with a valid, stable right answer', () => {
    const b = bundleWith({ featuredAwards: ['most_messages_sent'] });
    const cards = buildStoryCards(b);
    const quizzes = cards.filter((c) => c.quiz);
    expect(quizzes.length).toBeGreaterThanOrEqual(5); // the day quiz needs a 5-message day
    expect(quizzes.length).toBeLessThanOrEqual(6);
    for (const c of quizzes) {
      const q = c.quiz!;
      expect(new Set(q.options).size).toBe(q.options.length);
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.options.length).toBeLessThanOrEqual(4);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.reveal.join(' ')).toContain(q.options[q.answer].split(' ')[0]);
    }
    // Same bundle, same options in the same order.
    expect(buildStoryCards(b).filter((c) => c.quiz).map((c) => c.quiz)).toEqual(quizzes.map((c) => c.quiz));
    // Not bunched together: quizzes never follow each other.
    cards.forEach((c, k) => expect(Boolean(c.quiz && cards[k + 1]?.quiz)).toBe(false));
  });

  it('asks who sent the most, the chattiest duo and the top reaction before the cards that answer them', () => {
    const b = bundleWith();
    const cards = buildStoryCards(b);
    const at = (key: string) => cards.findIndex((c) => c.key === key);
    const answer = (key: string) => {
      const q = cards[at(key)].quiz!;
      return q.options[q.answer];
    };
    expect(answer('quiz-chatter')).toBe(b.people[0].name);
    expect(at('quiz-chatter')).toBeLessThan(at('chatters'));
    expect(at('quiz-duo')).toBe(at('duos') - 1);
    expect(answer('quiz-duo')).toBe(cards[at('duos')].big);
    // The reaction quiz sits between the reaction total and the top reactions, and asks for the runner-up.
    expect(at('quiz-emoji')).toBe(at('reactions') + 1);
    expect(at('emojis')).toBe(at('reactions') + 2);
    const top = b.analytics.reactions.top_emojis;
    expect(cards[at('quiz-emoji')].quiz!.question).toBe(`What was the group's most used reaction after ${top[0].emoji}?`);
    expect(answer('quiz-emoji')).toBe(top[1].emoji);
    expect(cards[at('quiz-emoji')].quiz!.options).not.toContain(top[0].emoji);
  });

  it('scores the viewer\'s answers on a shareable card', () => {
    const b = { ...bundleWith(), meta: { ...bundleWith().meta, quizTitle: 'How well do you know them?' } };
    const cards = buildStoryCards(b);
    const quizzes = cards.filter((c) => c.quiz);
    expect(quizScoreCard(b, cards, {})).toBeNull();
    // First right, second wrong, the rest skipped.
    const [q1, q2] = quizzes;
    const picks = { [q1.key]: q1.quiz!.answer, [q2.key]: (q2.quiz!.answer + 1) % q2.quiz!.options.length };
    const card = quizScoreCard(b, cards, picks)!;
    expect(card).toMatchObject({ key: 'me-quiz', label: 'How well do you know them?', big: `1/${quizzes.length}` });
    expect(card.lines[0]).toBe('quiz score');
    expect(card.sections![0].lines).toEqual([`✓ ${q1.quiz!.question}`, `✗ ${q2.quiz!.question}`, ...quizzes.slice(2).map((c) => `– ${c.quiz!.question}`)]);
    expect(card.note).toBe(`${quizzes.length - 2} skipped.`);
    const all = Object.fromEntries(quizzes.map((c) => [c.key, c.quiz!.answer]));
    expect(quizScoreCard({ ...b, meta: { ...b.meta, quizTitle: undefined } }, cards, all)).toMatchObject({
      label: 'How well do you know the group?',
      big: `${quizzes.length}/${quizzes.length}`,
      lines: ['quiz score', expect.stringMatching(/^A perfect score/)],
    });
  });

  it('asks about the busiest single day, the Funniest ranking and an award without its own card', () => {
    const b = bundleWith({ featuredAwards: ['most_messages_sent'] });
    const cards = buildStoryCards(b);
    const at = (key: string) => cards.findIndex((c) => c.key === key);

    // The day quiz needs someone with at least 5 messages in a day.
    const max = Math.max(...b.cube.messagesByPersonDay.map((r) => r[2]));
    expect(at('quiz-day') >= 0).toBe(max >= 5);
    if (max >= 5) {
      const day = cards[at('quiz-day')].quiz!;
      expect(day.options[day.answer].replace(/,/g, '')).toBe(String(max));
    }

    expect(at('quiz-funniest')).toBe(at('rankings-intro') + 1);
    const funny = cards[at('quiz-funniest')].quiz!;
    expect(funny.options[funny.answer]).toBe(b.analytics.funniestUsers[0].name);

    const award = at('quiz-award');
    // The award quiz comes after the last award card.
    expect(award).toBe(cards.map((c) => c.key).findLastIndex((k) => k.startsWith('award-')) + 1);
    const q = cards[award].quiz!;
    const won = Object.entries(b.analytics.awards).find(([, w]) => q.question === `Who won ${w.title}?`);
    expect(won).toBeDefined();
    expect(won![0]).not.toBe('most_messages_sent');
    expect(q.options[q.answer]).toBe(won![1].winner);
  });
});

describe('trophy cabinet', () => {
  it('lists awards with their descriptions, apart from the rankings', () => {
    const b = bundleWith();
    const winner = Object.values(b.analytics.awards).find((w) => w.winnerId)!;
    const cards = buildPersonalCards(b, winner.winnerId!);
    const cabinet = cards.find((c) => c.key === 'me-awards')!;
    expect(cabinet.lines).toEqual([]);
    const layout = cardLayout(cabinet);
    expect(layout.caption).toBeUndefined();
    expect(layout.items).toEqual([]);
    const [awards, ...rest] = layout.sections;
    expect(awards.title).toBe('Awards');
    expect(awards.items.every((i) => i.kind === 'award')).toBe(true);
    expect(awards.items).toContainEqual({ kind: 'award', title: winner.title, description: winner.description || undefined });
    expect(rest.map((r) => r.title)).toEqual(rest.length ? ['Rankings'] : []);
  });
});

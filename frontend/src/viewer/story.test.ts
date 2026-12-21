import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from '../core/engine';
import { buildSnapshot } from '../core/snapshot/build';
import { defaultFeaturedAwards, featuredAwards } from '../core/snapshot/featured';
import type { SnapshotBundle } from '../core/snapshot/types';
import { loadSql } from '../core/testing/signalDb';
import { buildStoryCards } from './storyCards';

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
  it('opens with a welcome for the year and the chat', () => {
    const intro = buildStoryCards(bundleWith())[0];
    expect(intro.big).toBe('Welcome to your 2026 Signal Snapshot');
    expect(intro.lines[0]).toBe('for the Units group chat');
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

  it('sets the stage, shows top-10 rankings with explanations, then only the featured awards', () => {
    const b = bundleWith({ featuredAwards: ['most_messages_sent', 'most_reactions_received', 'nope'] });
    const cards = buildStoryCards(b);
    const intro = cards.findIndex((c) => c.key === 'awards-intro');
    const funniest = cards.findIndex((c) => c.key === 'rank-funniestUsers');
    expect(intro).toBeGreaterThan(0);
    expect(funniest).toBeGreaterThan(intro);
    expect(cards[intro]).toMatchObject({ big: 'Some awards', lines: [], note: expect.stringMatching(/Every other award/) });
    expect(cards[funniest].lines.length).toBeLessThanOrEqual(10);
    expect(cards[funniest].note).toMatch(/😂/);
    expect(cards[funniest].lines[0]).toMatch(/^#1  .+: [\d,]+ laughs \([\d.]+ per 100\)$/);
    expect(cards.filter((c) => c.key.startsWith('award-')).map((c) => c.key)).toEqual(['award-most_messages_sent', 'award-most_reactions_received']);
  });

  it("features the group's custom awards first by default, at most five", () => {
    const b = bundleWith({ customAwards: [{ id: 'hi', title: 'Greeter', type: 'keyword', keywords: ['hi'] }] });
    expect(b.meta.featuredAwards?.[0]).toBe('custom:hi');
    expect(b.meta.featuredAwards!.length).toBeLessThanOrEqual(5);
    expect(defaultFeaturedAwards(b.analytics.awards)).toEqual(b.meta.featuredAwards);
    // Older bundles without the field fall back to the default.
    expect(featuredAwards(b.analytics.awards, undefined)).toEqual(b.meta.featuredAwards);
  });
});

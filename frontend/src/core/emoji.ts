/**
 * Emoji normalization so "❤" / "❤️" and "👍" / "👍🏽" count as the same reaction.
 * Strips variation selectors (U+FE0E/FE0F) and skin-tone modifiers (U+1F3FB–1F3FF).
 */
export function emojiKey(emoji: string): string {
  return emoji.replace(/[︎️]|\uD83C[\uDFFB-\uDFFF]/g, '');
}

/** Merge emoji counts by key, displaying the most frequent raw variant for each key. */
export function mergeEmojiCounts(rows: { emoji: string; count: number }[]): { emoji: string; count: number }[] {
  const byKey = new Map<string, { total: number; variants: Map<string, number> }>();
  for (const { emoji, count } of rows) {
    const key = emojiKey(emoji);
    let entry = byKey.get(key);
    if (!entry) byKey.set(key, (entry = { total: 0, variants: new Map() }));
    entry.total += count;
    entry.variants.set(emoji, (entry.variants.get(emoji) ?? 0) + count);
  }
  return [...byKey.values()]
    .map(({ total, variants }) => ({
      emoji: [...variants.entries()].sort((a, b) => b[1] - a[1])[0][0],
      count: total,
    }))
    .sort((a, b) => b.count - a.count);
}

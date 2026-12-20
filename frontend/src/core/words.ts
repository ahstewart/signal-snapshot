/**
 * "Signature words": the words a person uses distinctly more than the rest of the group.
 * Scored with weighted log-odds and an informative Dirichlet prior (Monroe, Colaresi & Quinn 2008),
 * which ranks words that are both frequent and distinctive above rare one-offs.
 */

// Common English function words and chat filler. Signature words should say something about a person.
const STOPWORDS = new Set(
  `a about above after again against all also am an and any are aren as at be because been before being below between both
but by can cant could couldnt did didnt do does doesnt doing dont down during each few for from further get gets got had
hadnt has hasnt have havent having he hed hell hes her here heres hers herself him himself his how hows i id ill im ive if
in into is isnt it its itself just lets like me more most mustnt my myself no nor not now of off on once only or other
ought our ours ourselves out over own same shant she shed shell shes should shouldnt so some such than that thats the
their theirs them themselves then there theres these they theyd theyll theyre theyve this those through to too under
until up very was wasnt we wed well were weve werent what whats when whens where wheres which while who whos whom why
whys will with wont would wouldnt you youd youll youre youve your yours yourself yourselves yes yeah yep nope ok okay
oh ah um uh hmm lol haha hahaha lmao one two get going gonna wanna gotta know think really thing things would could
also still even much many back way right good make made said says say see go goes went come came take took want need
http https www com`.split(/\s+/),
);

/** Lower-cased word tokens: no URLs, mentions, numbers or stopwords; at least 3 letters. */
export function tokenize(body: string): string[] {
  const text = body
    .toLowerCase()
    .replace(/https?:\/\/\S+|www\.\S+/g, ' ')
    .replace(/['’]/g, '');
  const out: string[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const w = m[0];
    if (w.length < 3 || w.length > 30 || !/\p{L}/u.test(w) || STOPWORDS.has(w)) continue;
    out.push(w);
  }
  return out;
}

export interface WordScore {
  word: string;
  count: number;
}

/**
 * @param counts person -> word -> count
 * @returns person -> top words, most distinctive first
 */
export function signatureWords(
  counts: Map<string, Map<string, number>>,
  { perPerson = 5, minCount = 3, exclude = new Set<string>() }: { perPerson?: number; minCount?: number; exclude?: Set<string> } = {},
): Map<string, WordScore[]> {
  const global = new Map<string, number>();
  const totals = new Map<string, number>();
  let N = 0;
  for (const [p, words] of counts) {
    let t = 0;
    for (const [w, n] of words) {
      global.set(w, (global.get(w) ?? 0) + n);
      t += n;
    }
    totals.set(p, t);
    N += t;
  }
  const out = new Map<string, WordScore[]>();
  if (N === 0) return out;
  // Prior: the corpus itself, scaled so it carries modest weight.
  const a0 = Math.min(N, 10_000);
  const scale = a0 / N;
  for (const [p, words] of counts) {
    const np = totals.get(p)!;
    const no = N - np;
    if (np === 0 || no === 0) {
      out.set(p, []);
      continue;
    }
    const scored: { word: string; count: number; z: number }[] = [];
    for (const [w, yp] of words) {
      if (yp < minCount || exclude.has(w)) continue;
      const yw = global.get(w)!;
      const yo = yw - yp;
      const aw = yw * scale;
      const delta = Math.log((yp + aw) / (np + a0 - yp - aw)) - Math.log((yo + aw) / (no + a0 - yo - aw));
      const z = delta / Math.sqrt(1 / (yp + aw) + 1 / (yo + aw));
      if (z > 1.96) scored.push({ word: w, count: yp, z });
    }
    scored.sort((a, b) => b.z - a.z || b.count - a.count || a.word.localeCompare(b.word));
    out.set(
      p,
      scored.slice(0, perPerson).map(({ word, count }) => ({ word, count })),
    );
  }
  return out;
}

import { tz } from '../core/time';

export type Period =
  | { kind: 'all' }
  | { kind: 'year'; year: number }
  | { kind: 'custom'; start: string | null; end: string | null }; // 'YYYY-MM-DD', inclusive

/** Convert a period into an inclusive [startMs, endMs] range, using local midnights in `timeZone`. */
export function periodRange(p: Period, timeZone: string): { startMs?: number; endMs?: number } {
  const z = tz(timeZone);
  if (p.kind === 'year') return { startMs: z.startOfDay(`${p.year}-01-01`), endMs: z.endOfDay(`${p.year}-12-31`) };
  if (p.kind === 'custom') {
    return {
      ...(p.start ? { startMs: z.startOfDay(p.start) } : {}),
      ...(p.end ? { endMs: z.endOfDay(p.end) } : {}),
    };
  }
  return {};
}

export function periodLabel(p: Period): string {
  if (p.kind === 'year') return String(p.year);
  if (p.kind === 'custom') return `${p.start ?? '…'} – ${p.end ?? '…'}`;
  return 'All time';
}

/** Calendar years (in `timeZone`) covered by [minMs, maxMs], newest first. */
export function yearsBetween(minMs: number | null, maxMs: number | null, timeZone: string): number[] {
  if (minMs == null || maxMs == null) return [];
  const z = tz(timeZone);
  const a = Number(z.day(minMs).slice(0, 4));
  const b = Number(z.day(maxMs).slice(0, 4));
  const out: number[] = [];
  for (let y = b; y >= a; y--) out.push(y);
  return out;
}

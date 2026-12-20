/**
 * Time-zone aware bucketing without hardcoded offsets (DST-correct).
 * Offsets are cached per UTC hour, so bucketing 100k messages costs ~100k Map lookups.
 */

const HOUR = 3_600_000;
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export interface TimeZoneHelper {
  timeZone: string;
  /** Offset (local - UTC) in ms at the given instant. */
  offset(ms: number): number;
  /** 'YYYY-MM-DD' in the zone. */
  day(ms: number): string;
  /** 0-23 in the zone. */
  hour(ms: number): number;
  /** 0 = Sunday ... 6 = Saturday in the zone. */
  weekday(ms: number): number;
  /** UTC ms of local midnight at the start of `date` ('YYYY-MM-DD'). */
  startOfDay(date: string): number;
  /** UTC ms of the last millisecond of local `date`. */
  endOfDay(date: string): number;
}

const helpers = new Map<string, TimeZoneHelper>();

export function tz(timeZone: string): TimeZoneHelper {
  const existing = helpers.get(timeZone);
  if (existing) return existing;

  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  const cache = new Map<number, number>();

  const offset = (ms: number): number => {
    const key = Math.floor(ms / HOUR);
    let o = cache.get(key);
    if (o === undefined) {
      const t = key * HOUR;
      const parts: Record<string, number> = {};
      for (const p of fmt.formatToParts(new Date(t))) {
        if (p.type !== 'literal') parts[p.type] = Number(p.value);
      }
      const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute);
      o = local - t;
      cache.set(key, o);
    }
    return o;
  };

  const localDate = (ms: number) => new Date(ms + offset(ms));
  const pad = (n: number) => String(n).padStart(2, '0');

  const startOfDay = (date: string): number => {
    const [y, m, d] = date.split('-').map(Number);
    const wall = Date.UTC(y, m - 1, d);
    // Two passes handle the offset changing between the guess and the answer (DST days).
    let guess = wall - offset(wall);
    guess = wall - offset(guess);
    return guess;
  };

  const helper: TimeZoneHelper = {
    timeZone,
    offset,
    day: (ms) => {
      const d = localDate(ms);
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    },
    hour: (ms) => localDate(ms).getUTCHours(),
    weekday: (ms) => localDate(ms).getUTCDay(),
    startOfDay,
    endOfDay: (date) => {
      const [y, m, d] = date.split('-').map(Number);
      const next = new Date(Date.UTC(y, m - 1, d + 1));
      const nextDate = `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
      return startOfDay(nextDate) - 1;
    },
  };
  helpers.set(timeZone, helper);
  return helper;
}

/** Number of local calendar days touched by [startMs, endMs]. */
export function daysSpanned(startMs: number, endMs: number, timeZone: string): number {
  const z = tz(timeZone);
  const a = Date.parse(z.day(startMs) + 'T00:00:00Z');
  const b = Date.parse(z.day(endMs) + 'T00:00:00Z');
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

import type { SnapshotBundle } from '../core/snapshot/types';

export const fmtNum = (n: number) => n.toLocaleString();

export const fmtHour = (h: number) => `${((h + 11) % 12) + 1} ${h >= 12 ? 'PM' : 'AM'}`;

/** "Pacific Time" for America/Los_Angeles; the IANA name when the browser has no better one. */
export function zoneName(zone: string): string {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' })
      .formatToParts(Date.UTC(2026, 0, 1))
      .find((p) => p.type === 'timeZoneName')?.value;
    return name && !name.startsWith('GMT') ? name : zone;
  } catch {
    return zone;
  }
}

/** The calendar day (YYYY-MM-DD) an instant falls on in a zone. */
const dayIn = (ms: number, zone: string) =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: zone }).format(ms);

/**
 * The Wrapped's period. With `days` (the days that have messages, sorted), each end is pulled in to the data, so a
 * "2026" Wrapped made on December 20 says "Dec 20, 2026", not "Dec 31".
 */
export function fmtRange(meta: SnapshotBundle['meta'], days?: string[]): string {
  let a = meta.startMs != null ? dayIn(meta.startMs, meta.timeZone) : null;
  let b = meta.endMs != null ? dayIn(meta.endMs, meta.timeZone) : null;
  if (days?.length) {
    const first = days[0];
    const last = days[days.length - 1];
    a = a == null || first > a ? first : a;
    b = b == null || last < b ? last : b;
  }
  const show = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (a && b) return `${show(a)} – ${show(b)}`;
  if (a) return `Since ${show(a)}`;
  if (b) return `Until ${show(b)}`;
  return 'All time';
}

export const fmtDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/**
 * Soft light shapes behind each card, [left %, top %, size as a share of the card's width], varying by card so
 * the story doesn't look static. Shared by the story and the saved images.
 */
export const BLOBS: [number, number, number][][] = [
  [[-12, 62, 0.5], [78, -6, 0.38], [60, 88, 0.27]],
  [[70, 55, 0.54], [-8, -4, 0.35], [18, 90, 0.29]],
  [[-15, 8, 0.46], [72, 74, 0.44], [40, 40, 0.21]],
  [[55, -10, 0.5], [-10, 78, 0.42], [85, 45, 0.23]],
];

export const GRADIENTS = [
  'linear-gradient(135deg, #3a1c71 0%, #d76d77 60%, #ffaf7b 100%)',
  'linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%)',
  'linear-gradient(135deg, #1d976c 0%, #93f9b9 100%)',
  'linear-gradient(135deg, #ee0979 0%, #ff6a00 100%)',
  'linear-gradient(135deg, #4776e6 0%, #8e54e9 100%)',
  'linear-gradient(135deg, #f7971e 0%, #ffd200 100%)',
  'linear-gradient(135deg, #00c6ff 0%, #0072ff 100%)',
  'linear-gradient(135deg, #8e2de2 0%, #4a00e0 100%)',
];

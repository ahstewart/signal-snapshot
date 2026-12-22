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

export function fmtRange(meta: SnapshotBundle['meta']): string {
  const opts: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric', timeZone: meta.timeZone };
  const a = meta.startMs != null ? new Date(meta.startMs).toLocaleDateString(undefined, opts) : null;
  const b = meta.endMs != null ? new Date(meta.endMs).toLocaleDateString(undefined, opts) : null;
  if (a && b) return `${a} – ${b}`;
  if (a) return `Since ${a}`;
  if (b) return `Until ${b}`;
  return 'All time';
}

export const fmtDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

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

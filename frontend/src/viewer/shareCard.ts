import { isCompact, type StoryCard } from './storyCards';
import { GRADIENTS } from './format';

/**
 * Draws a story card onto a 1080×1920 canvas (Instagram/WhatsApp story size) and returns a PNG.
 * Pure Canvas 2D: no screenshot library, no fonts or images fetched from anywhere.
 */
const W = 1080;
const H = 1920;
const PAD = 96;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';

function gradientStops(css: string): string[] {
  return css.match(/#[0-9a-fA-F]{3,8}/g) ?? ['#4776e6', '#8e54e9'];
}

/** Word-wrap `text` to `maxWidth`, breaking over-long words too. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) out.push(line);
    line = word;
    while (ctx.measureText(line).width > maxWidth && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxWidth) cut--;
      out.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) out.push(line);
  return out;
}

const PORTRAIT = 420;

/** The card's portrait: an uploaded picture cropped to a circle, or an emoji on a coloured disc. */
function drawPortrait(ctx: CanvasRenderingContext2D, picture: NonNullable<StoryCard['picture']>, x: number, y: number, image?: HTMLImageElement) {
  const r = PORTRAIT / 2;
  const cx = x + r;
  const cy = y + r;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.4, r * 0.1, cx, cy, r);
  g.addColorStop(0, picture.colors?.[1] ?? '#8e54e9');
  g.addColorStop(1, picture.colors?.[0] ?? '#4776e6');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (image) {
    const s = Math.max(PORTRAIT / image.naturalWidth, PORTRAIT / image.naturalHeight);
    ctx.drawImage(image, cx - (image.naturalWidth * s) / 2, cy - (image.naturalHeight * s) / 2, image.naturalWidth * s, image.naturalHeight * s);
  } else {
    ctx.font = `${Math.round(PORTRAIT * 0.55)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(picture.emoji, cx, cy + PORTRAIT * 0.04);
  }
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 7, 0, Math.PI * 2);
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.stroke();
  ctx.restore();
}

export function renderCard(card: StoryCard, index: number, title: string, image?: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const stops = gradientStops(GRADIENTS[index % GRADIENTS.length]);
  const g = ctx.createLinearGradient(0, 0, W, H);
  stops.forEach((c, k) => g.addColorStop(stops.length === 1 ? 0 : k / (stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Lay out first, then centre the block vertically.
  type Row = { text: string; font: string; alpha: number; gap: number; size: number; picture?: true };
  const rows: Row[] = [];
  const add = (text: string, weight: number, size: number, alpha: number, gap: number, upper = false) => {
    const font = `${weight} ${size}px ${FONT}`;
    ctx.font = font;
    wrap(ctx, upper ? text.toUpperCase() : text, W - PAD * 2).forEach((t, k) => rows.push({ text: t, font, alpha, gap: k === 0 ? gap : 0, size }));
  };
  add(card.label, 700, 40, 0.85, 0, true);
  if (card.picture) rows.push({ text: '', font: '', alpha: 1, gap: 40, size: PORTRAIT / 1.2, picture: true });
  if (card.big) {
    // Shrink long names until they fit on at most two lines.
    let size = 150;
    ctx.font = `900 ${size}px ${FONT}`;
    while (size > 64 && wrap(ctx, card.big, W - PAD * 2).length > 2) {
      size -= 8;
      ctx.font = `900 ${size}px ${FONT}`;
    }
    add(card.big, 900, size, 1, 24);
  }
  const compact = isCompact(card);
  const lineSize = compact ? 44 : 52;
  const lineGap = compact ? 6 : 12;
  card.lines.forEach((l, k) => add(l, 600, lineSize, 1, k === 0 ? 32 : lineGap));
  for (const sec of card.sections ?? []) {
    add(sec.title, 800, 34, 0.8, 40, true);
    sec.lines.forEach((l, k) => add(l, 600, lineSize, 1, k === 0 ? 10 : lineGap));
  }
  if (card.quote) add(`“${card.quote}”`, 800, 66, 1, 40);
  if (card.note) add(card.note, 400, 38, 0.88, 40);

  const lineHeight = (r: Row) => r.size * 1.2 + r.gap;
  const total = rows.reduce((s, r) => s + lineHeight(r), 0);
  let y = Math.max(PAD + 120, (H - total) / 2);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  // Keeps white text readable on the light gradients.
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 2;
  for (const r of rows) {
    y += r.gap;
    if (r.picture && card.picture) {
      ctx.save();
      drawPortrait(ctx, card.picture, PAD, y, image);
      ctx.restore();
      y += PORTRAIT;
      continue;
    }
    ctx.font = r.font;
    ctx.globalAlpha = r.alpha;
    ctx.fillText(r.text, PAD, y);
    y += r.size * 1.2;
  }

  ctx.globalAlpha = 0.8;
  ctx.font = `700 36px ${FONT}`;
  ctx.fillText(title, PAD, PAD, W - PAD * 2);
  ctx.globalAlpha = 0.7;
  ctx.font = `500 32px ${FONT}`;
  ctx.textBaseline = 'bottom';
  ctx.fillText(siteLabel(), PAD, H - PAD);
  ctx.globalAlpha = 1;
  return canvas;
}

/** Where the app is served from, e.g. "ahstewart.github.io/signal-snapshot". */
const siteLabel = () => {
  const u = new URL(document.baseURI);
  return (u.host + u.pathname).replace(/\/(index\.html)?$/, '');
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'wrapped';

/** Render, then hand the PNG to the OS share sheet if there is one, else download it. Never uploads. */
export async function saveCardImage(card: StoryCard, index: number, title: string): Promise<void> {
  let image: HTMLImageElement | undefined;
  if (card.picture?.image) {
    image = new Image();
    image.src = card.picture.image; // a data: URL from the bundle, never fetched from a server
    await image.decode().catch(() => (image = undefined));
  }
  const blob = await new Promise<Blob | null>((res) => renderCard(card, index, title, image).toBlob(res, 'image/png'));
  if (!blob) return;
  const name = `${slug(title)}-${slug(card.key)}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  if (coarse && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file] });
      return;
    } catch {
      /* cancelled: fall through to a download */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

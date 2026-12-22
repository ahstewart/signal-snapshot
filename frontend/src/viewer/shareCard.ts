import { cardIcon, cardLayout, isCompact, type CardChart, type CardItem, type StoryCard, type TextRun } from './storyCards';
import { BLOBS, GRADIENTS } from './format';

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

type Ctx = CanvasRenderingContext2D;
/** Something drawn top to bottom: its height, and how to draw it at y. */
type Block = { h: number; draw: (y: number) => void };

const MEDAL = ['#ffd54f', '#e8eaf0', '#ffb380'];
const INNER = W - PAD * 2;
const PANEL_PAD = 40;

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Cut `text` with an ellipsis so it fits `max`. */
function ellipsize(ctx: Ctx, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

function textBlock(ctx: Ctx, text: string, font: string, size: number, width: number, x: number, alpha = 1, lh = 1.25, upper = false): Block {
  ctx.font = font;
  const lines = wrap(ctx, upper ? text.toUpperCase() : text, width);
  return {
    h: lines.length * size * lh,
    draw: (y) => {
      ctx.font = font;
      ctx.globalAlpha = alpha;
      lines.forEach((l, k) => ctx.fillText(l, x, y + k * size * lh + (size * (lh - 1)) / 2));
      ctx.globalAlpha = 1;
    },
  };
}

/**
 * Styled runs, word-wrapped to `width`: plain runs in `font`, strong runs in `strongFont` and underlined
 * (spaces inside a strong run are underlined too, so a phrase reads as one).
 */
function runsBlock(ctx: Ctx, runs: TextRun[], font: string, strongFont: string, size: number, width: number, x: number, alpha = 1, lh = 1.3): Block {
  type Tok = { text: string; strong: boolean; w: number };
  const toks: Tok[] = [];
  for (const r of runs) {
    ctx.font = r.strong ? strongFont : font;
    for (const t of r.text.split(/(\s+)/).filter(Boolean)) toks.push({ text: t, strong: Boolean(r.strong), w: ctx.measureText(t).width });
  }
  const lines: Tok[][] = [[]];
  let used = 0;
  for (const t of toks) {
    const space = /^\s+$/.test(t.text);
    if (!space && used + t.w > width && lines[lines.length - 1].length) {
      while (lines[lines.length - 1].length && /^\s+$/.test(lines[lines.length - 1][lines[lines.length - 1].length - 1].text)) lines[lines.length - 1].pop();
      lines.push([]);
      used = 0;
    }
    if (space && !lines[lines.length - 1].length) continue;
    lines[lines.length - 1].push(t);
    used += t.w;
  }
  return {
    h: lines.length * size * lh,
    draw: (y) => {
      ctx.globalAlpha = alpha;
      lines.forEach((line, k) => {
        const top = y + k * size * lh + (size * (lh - 1)) / 2;
        let cx = x;
        line.forEach((t, i) => {
          ctx.font = t.strong ? strongFont : font;
          ctx.fillText(t.text, cx, top);
          // Underline strong words, and the spaces between two strong words.
          if (t.strong && (!/^\s+$/.test(t.text) || line[i + 1]?.strong)) ctx.fillRect(cx, top + size * 1.02, t.w, Math.max(3, size * 0.06));
          cx += t.w;
        });
      });
      ctx.globalAlpha = 1;
    },
  };
}

/** A small bar chart, like the story's: one bar per value, the highlighted one bright, labels underneath. */
function chartBlock(ctx: Ctx, chart: CardChart): Block {
  const barsH = 210;
  const tickH = chart.ticks ? 56 : 0;
  const n = chart.values.length;
  const gapW = n > 16 ? 8 : 16;
  const bw = (INNER - gapW * (n - 1)) / n;
  const max = Math.max(1, ...chart.values);
  return {
    h: barsH + tickH,
    draw: (y) => {
      ctx.save();
      ctx.shadowColor = 'transparent';
      chart.values.forEach((v, k) => {
        const h = Math.max(10, (v / max) * barsH);
        ctx.fillStyle = k === chart.highlight ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.35)';
        roundRect(ctx, PAD + k * (bw + gapW), y + barsH - h, bw, h, Math.min(10, bw / 2));
        ctx.fill();
      });
      if (chart.ticks) {
        ctx.font = `600 30px ${FONT}`;
        ctx.fillStyle = '#fff';
        ctx.globalAlpha = 0.8;
        ctx.textBaseline = 'top';
        for (const [k, label] of chart.ticks) {
          ctx.textAlign = k === 0 ? 'left' : 'center';
          ctx.fillText(label, k === 0 ? PAD : PAD + k * (bw + gapW) + bw / 2, y + barsH + 14);
        }
      }
      ctx.restore();
    },
  };
}

/** The card's background, as on screen: light shapes, a faint dot texture and its emoji, large and tilted. */
function drawDecor(ctx: Ctx, card: StoryCard, index: number) {
  ctx.save();
  for (const [x, y, size] of BLOBS[index % BLOBS.length]) {
    const r = (size * W) / 2;
    const cx = (x / 100) * W + r;
    const cy = (y / 100) * H + r;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.7, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // Dots, fading in from the middle of the card to the bottom.
  for (let y = H * 0.45; y < H; y += 44) {
    ctx.fillStyle = `rgba(255,255,255,${(0.16 * (y - H * 0.45)) / (H * 0.55)})`;
    for (let x = 22; x < W; x += 44) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const icon = cardIcon(card);
  if (icon) {
    ctx.globalAlpha = 0.22;
    ctx.translate(W - 150, 360);
    ctx.rotate((-12 * Math.PI) / 180);
    ctx.font = `420px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(icon, 0, 0);
  }
  ctx.restore();
}

/** One detail line inside the panel. */
function itemBlock(ctx: Ctx, item: CardItem, compact: boolean, x: number, width: number): Block {
  const size = compact ? 40 : 46;
  if (item.kind === 'ranked') {
    const h = (item.detail ? 1.75 : 1.3) * size + 20;
    return {
      h,
      draw: (y) => {
        const mid = y + h / 2;
        const medal = item.rank <= 3 ? MEDAL[item.rank - 1] : undefined;
        ctx.beginPath();
        ctx.arc(x + 28, mid, 28, 0, Math.PI * 2);
        ctx.fillStyle = medal ?? 'rgba(255,255,255,0.18)';
        ctx.fill();
        ctx.fillStyle = medal ? '#3b2a00' : '#fff';
        ctx.font = `800 30px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(item.rank), x + 28, mid + 1);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'right';
        ctx.font = `600 ${size - 4}px ${FONT}`;
        const valueW = ctx.measureText(item.value).width;
        let detailW = 0;
        if (item.detail) {
          ctx.fillText(item.value, x + width, mid - size * 0.38);
          ctx.font = `400 ${Math.round(size * 0.68)}px ${FONT}`;
          ctx.globalAlpha = 0.75;
          ctx.fillText(item.detail, x + width, mid + size * 0.45);
          detailW = ctx.measureText(item.detail).width;
          ctx.globalAlpha = 1;
        } else {
          ctx.fillText(item.value, x + width, mid);
        }
        ctx.textAlign = 'left';
        ctx.font = `700 ${size}px ${FONT}`;
        ctx.fillText(ellipsize(ctx, item.name, width - 56 - 24 - Math.max(valueW, detailW) - 24), x + 56 + 24, mid);
        ctx.textBaseline = 'top';
      },
    };
  }
  if (item.kind === 'fact') {
    const label = textBlock(ctx, item.label, `700 28px ${FONT}`, 28, width, x, 0.72, 1.2, true);
    const valueText = item.detail ? `${item.value}  ${item.detail}` : item.value;
    const value = textBlock(ctx, valueText, `600 ${size}px ${FONT}`, size, width, x, 1, 1.25);
    return { h: label.h + 6 + value.h + 20, draw: (y) => (label.draw(y + 10), value.draw(y + 10 + label.h + 6)) };
  }
  if (item.kind === 'award') {
    const indent = 72;
    const title = textBlock(ctx, item.title, `700 ${size}px ${FONT}`, size, width - indent, x + indent, 1, 1.2);
    const desc = item.description ? textBlock(ctx, item.description, `400 ${Math.round(size * 0.72)}px ${FONT}`, Math.round(size * 0.72), width - indent, x + indent, 0.82, 1.35) : null;
    return {
      h: title.h + (desc ? 6 + desc.h : 0) + 24,
      draw: (y) => {
        ctx.font = `${size}px ${FONT}`;
        ctx.fillText('🏆', x, y + 12);
        title.draw(y + 12);
        desc?.draw(y + 12 + title.h + 6);
      },
    };
  }
  const t = textBlock(ctx, item.text, `400 ${size}px ${FONT}`, size, width, x, 1, 1.4);
  return { h: t.h + 20, draw: (y) => t.draw(y + 10) };
}

/** The dark panel with the card's detail rows, separated by hairlines. */
function panelBlock(ctx: Ctx, items: CardItem[], sections: { title: string; items: CardItem[] }[], compact: boolean): Block | null {
  if (!items.length && !sections.length) return null;
  const x = PAD + PANEL_PAD;
  const width = INNER - PANEL_PAD * 2;
  const parts: { h: number; draw: (y: number) => void }[] = [];
  const hairline = (alpha: number, gap: number) =>
    parts.push({
      h: gap,
      draw: (y) => {
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.fillRect(x, y + gap / 2 - 1, width, 2);
        ctx.fillStyle = '#fff';
      },
    });
  items.forEach((it, k) => {
    if (k) hairline(0.14, 2);
    parts.push(itemBlock(ctx, it, compact, x, width));
  });
  for (const sec of sections) {
    if (parts.length) hairline(0.35, 40);
    parts.push(textBlock(ctx, sec.title, `800 28px ${FONT}`, 28, width, x, 0.8, 1.4, true));
    sec.items.forEach((it, k) => {
      if (k) hairline(0.14, 2);
      parts.push(itemBlock(ctx, it, compact, x, width));
    });
  }
  const inner = parts.reduce((n, p) => n + p.h, 0);
  const h = inner + PANEL_PAD;
  return {
    h,
    draw: (y) => {
      ctx.save();
      ctx.shadowColor = 'transparent';
      roundRect(ctx, PAD, y, INNER, h, 36);
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.fill();
      ctx.fillStyle = '#fff';
      let cy = y + PANEL_PAD / 2;
      for (const p of parts) {
        p.draw(cy);
        cy += p.h;
      }
      ctx.restore();
    },
  };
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
  drawDecor(ctx, card, index);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';

  const layout = cardLayout(card);
  const compact = isCompact(card);
  const blocks: Block[] = [];
  const gap = (h: number) => blocks.push({ h, draw: () => undefined });

  // The topic, as a pill.
  ctx.font = `700 34px ${FONT}`;
  const pillText = ellipsize(ctx, card.label.toUpperCase(), INNER - 48);
  const pillW = ctx.measureText(pillText).width + 48;
  blocks.push({
    h: 60,
    draw: (y) => {
      ctx.save();
      ctx.shadowColor = 'transparent';
      roundRect(ctx, PAD, y, pillW, 60, 30);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `700 34px ${FONT}`;
      ctx.fillText(pillText, PAD + 24, y + 12);
      ctx.restore();
    },
  });
  if (card.picture) {
    gap(40);
    blocks.push({ h: PORTRAIT, draw: (y) => (ctx.save(), drawPortrait(ctx, card.picture!, PAD, y, image), ctx.restore()) });
  }
  if (card.subtitle) {
    gap(40);
    blocks.push(runsBlock(ctx, card.subtitle, `italic 600 58px ${FONT}`, `italic 900 58px ${FONT}`, 58, INNER, PAD, 0.95, 1.35));
  }
  if (card.big) {
    // Shrink long names until they fit on at most two lines.
    let size = 150;
    ctx.font = `900 ${size}px ${FONT}`;
    while (size > 64 && wrap(ctx, card.big, INNER).length > 2) {
      size -= 8;
      ctx.font = `900 ${size}px ${FONT}`;
    }
    gap(32);
    blocks.push(textBlock(ctx, card.big, `900 ${size}px ${FONT}`, size, INNER, PAD, 1, 1.08));
  }
  if (layout.caption) {
    gap(8);
    blocks.push(textBlock(ctx, layout.caption, `500 56px ${FONT}`, 56, INNER, PAD, 0.92));
  }
  if (card.chart) {
    gap(48);
    blocks.push(chartBlock(ctx, card.chart));
  }
  // The card's explanation, with an "i" in a circle like the screen's info icon. At the bottom it sits
  // under a rule; with noteFirst it comes right after the title.
  const noteBlock = (rule: boolean): Block => {
    const note = textBlock(ctx, card.note!, `400 36px ${FONT}`, 36, INNER - 60, PAD + 60, 0.92, 1.4);
    const top = rule ? 32 : 0;
    return {
      h: top + note.h,
      draw: (y) => {
        if (rule) {
          ctx.save();
          ctx.shadowColor = 'transparent';
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(PAD, y, INNER, 2);
          ctx.restore();
        }
        const cx = PAD + 20;
        const cy = y + top + 25;
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = `700 24px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('i', cx, cy + 1);
        ctx.restore();
        note.draw(y + top);
      },
    };
  };
  if (card.note && card.noteFirst) {
    gap(32);
    blocks.push(noteBlock(false));
  }
  const panel = panelBlock(ctx, layout.items, layout.sections, compact);
  if (panel) {
    gap(56);
    blocks.push(panel);
  }
  if (card.quote) {
    gap(48);
    blocks.push(textBlock(ctx, `“${card.quote}”`, `800 66px ${FONT}`, 66, INNER, PAD, 1, 1.25));
  }
  if (card.note && !card.noteFirst) {
    gap(56);
    blocks.push(noteBlock(true));
  }

  // Lay out first, then centre the block vertically (keeping clear of the title).
  const total = blocks.reduce((n, b) => n + b.h, 0);
  let y = Math.max(PAD + 110, (H - total) / 2);
  // Keeps white headline text readable on the light gradients; the panel draws without it.
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 2;
  for (const b of blocks) {
    b.draw(y);
    y += b.h;
  }

  ctx.globalAlpha = 0.8;
  ctx.font = `700 36px ${FONT}`;
  ctx.textBaseline = 'top';
  ctx.fillText(title, PAD, PAD, INNER);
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

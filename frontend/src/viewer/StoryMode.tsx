import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import { Image as ImageIcon } from '@mui/icons-material';
import type { SnapshotBundle } from '../core/snapshot/types';
import { fmtDay, fmtHour, fmtNum, fmtRange, GRADIENTS } from './format';
import { saveCardImage } from './shareCard';
import { awardAmount } from '../utils/awardText';
import { busiestMonth, conversationPairs, fmtMonth, fmtShortMonth, longestSilence, longestStreak, monthlyMvps } from './insights';

/** A story card as plain data, so the same card renders on screen and as a PNG share image. */
export interface StoryCard {
  key: string;
  label: string;
  big?: string;
  lines: string[];
  note?: string;
  /** Interactive cards (e.g. "find yourself") aren't shareable as images. */
  custom?: () => React.ReactNode;
}

const Big: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontWeight: 900, fontSize: { xs: '3rem', md: '4.5rem' }, lineHeight: 1.05, my: 1, overflowWrap: 'anywhere' }}>{children}</Typography>
);
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ textTransform: 'uppercase', letterSpacing: 2, fontWeight: 700, opacity: 0.85, fontSize: { xs: '0.8rem', md: '0.95rem' } }}>
    {children}
  </Typography>
);
const Line: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontSize: { xs: '1.15rem', md: '1.4rem' }, fontWeight: 600, my: 0.5 }}>{children}</Typography>
);

export function buildStoryCards(bundle: SnapshotBundle): StoryCard[] {
  const { meta, analytics: a, people } = bundle;
  const out: StoryCard[] = [];
  out.push({
    key: 'intro',
    label: fmtRange(meta),
    big: meta.title,
    lines: [...(meta.subtitle ? [meta.subtitle] : []), `${meta.conversations.map((c) => c.name).join(' · ')} · ${people.length} people`],
  });

  const days = Object.entries(a.message_counts.by_day);
  const busiest = days.reduce<[string, number] | null>((best, d) => (!best || d[1] > best[1] ? d : best), null);
  out.push({
    key: 'numbers',
    label: 'Together you sent',
    big: fmtNum(a.kpis.total_messages),
    lines: [
      `messages and ${fmtNum(a.reactions.total_reactions)} reactions`,
      `That's ${fmtNum(a.kpis.avg_messages_per_day)} a day.`,
      ...(busiest ? [`Busiest day: ${fmtDay(busiest[0])} with ${fmtNum(busiest[1])} messages`] : []),
    ],
  });

  const hours = Object.entries(a.message_counts.by_hour).map(([h, n]) => [Number(h), n] as const);
  if (hours.length) {
    const [peak, peakN] = hours.reduce((best, h) => (h[1] > best[1] ? h : best));
    const night = hours.filter(([h]) => h < 5).reduce((s, [, n]) => s + n, 0);
    out.push({
      key: 'hour',
      label: 'Peak hour',
      big: fmtHour(peak),
      lines: [
        `${fmtNum(peakN)} messages were sent in that hour of the day.`,
        ...(night > 0 ? [`${fmtNum(night)} were sent between midnight and 5 AM. Go to sleep.`] : []),
      ],
    });
  }

  const streak = longestStreak(bundle.cube.days);
  if (streak && streak.length >= 3) {
    const silence = longestSilence(bundle.cube.days);
    out.push({
      key: 'streak',
      label: 'Longest streak',
      big: `${fmtNum(streak.length)} days`,
      lines: [
        `in a row with messages, from ${fmtDay(streak.from)} to ${fmtDay(streak.to)}.`,
        ...(silence && silence.days >= 3 ? [`Longest silence: ${fmtNum(silence.days)} days, after ${fmtDay(silence.from)}.`] : []),
      ],
    });
  }

  const month = busiestMonth(bundle);
  if (month && bundle.cube.days.length > 31) {
    out.push({ key: 'month', label: 'Busiest month', big: fmtMonth(month.month), lines: [`${fmtNum(month.messages)} messages`] });
  }

  const name = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const mvps = monthlyMvps(bundle);
  if (mvps.length >= 2) {
    const shown = mvps.slice(-12);
    const multiYear = new Set(shown.map((m) => m.month.slice(0, 4))).size > 1;
    const winners = new Set(shown.map((m) => m.personId));
    out.push(
      winners.size === 1
        ? { key: 'mvps', label: 'Monthly MVP', big: name(shown[0].personId), lines: [`topped the chat in all ${shown.length} months. Unstoppable.`] }
        : {
            key: 'mvps',
            label: 'Monthly MVPs',
            lines: shown.map((m) => `${fmtShortMonth(m.month)}${multiYear ? ` ${m.month.slice(2, 4)}` : ''}: ${name(m.personId)} (${fmtNum(m.messages)})`),
          },
    );
  }
  const pairs = conversationPairs(bundle);
  if (pairs.length && people.length > 2) {
    out.push({
      key: 'duos',
      label: 'The chattiest duos',
      big: `${name(pairs[0].a)} & ${name(pairs[0].b)}`,
      lines: [
        `${fmtNum(pairs[0].count)} back-and-forths`,
        ...pairs.slice(1, 3).map((p) => `${name(p.a)} & ${name(p.b)}: ${fmtNum(p.count)}`),
      ],
    });
  }

  if (bundle.words) {
    const rows = people.filter((p) => bundle.words![p.id]?.length).slice(0, 7);
    if (rows.length) {
      out.push({
        key: 'words',
        label: 'Words that are so you',
        lines: rows.map((p) => `${p.name}: "${bundle.words![p.id][0].word}"`),
      });
    }
  }

  const top = people.filter((p) => p.messages > 0).slice(0, 5);
  if (top.length) {
    out.push({ key: 'chatters', label: 'Top chatters', lines: top.map((p, i) => `#${i + 1}  ${p.name}: ${fmtNum(p.messages)}`) });
  }

  if (a.reactions.top_emojis.length) {
    out.push({
      key: 'emojis',
      label: "The group's favourite reactions",
      big: a.reactions.top_emojis.slice(0, 3).map((e) => e.emoji).join(' '),
      lines: a.reactions.top_emojis.slice(0, 5).map((e) => `${e.emoji} × ${fmtNum(e.count)}`),
    });
  }

  for (const [key, award] of Object.entries(a.awards)) {
    if (!award.winner) continue;
    out.push({
      key: `award-${key}`,
      label: `🏆 ${award.title ?? key}`,
      big: award.winner,
      lines: [awardAmount(award.count, award.suffix)],
      note: award.description,
    });
  }

  const podium = (title: string, rows: { name: string; totalReacts: number }[], what: string) => {
    if (!rows.length) return;
    out.push({
      key: `rank-${title}`,
      label: title,
      lines: rows.slice(0, 3).map((r, i) => `${['🥇', '🥈', '🥉'][i]} ${r.name} (${fmtNum(r.totalReacts)} ${what})`),
    });
  };
  podium('Funniest', a.funniestUsers, 'laughs');
  podium('Most loved', a.mostLovedUsers, 'hearts');
  podium('Most shocking', a.mostShockingUsers, 'gasps');
  return out;
}

/** Wrapped-style, tap-through story. Tap right/left (or use arrow keys) to move. */
const StoryMode: React.FC<{ bundle: SnapshotBundle; onPickPerson: (personId: string) => void }> = ({ bundle, onPickPerson }) => {
  const { people } = bundle;
  const cards = useMemo<StoryCard[]>(() => {
    const out = buildStoryCards(bundle);
    out.push({
      key: 'you',
      label: 'Now find yourself',
      lines: [],
      custom: () => (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'center', mt: 2 }}>
          {people.map((p) => (
            <Button
              key={p.id}
              variant="contained"
              onClick={(e) => {
                e.stopPropagation();
                onPickPerson(p.id);
              }}
              sx={{ bgcolor: 'rgba(255,255,255,0.2)', color: 'white', textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: 'rgba(255,255,255,0.35)' } }}
            >
              {p.name}
            </Button>
          ))}
        </Box>
      ),
    });
    return out;
  }, [bundle, people, onPickPerson]);

  const [i, setI] = useState(0);
  const go = useCallback((d: number) => setI((x) => Math.max(0, Math.min(cards.length - 1, x + d))), [cards.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  const card = cards[i];
  return (
    <Box
      data-testid="story"
      onClick={(e) => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        go(e.clientX - rect.left < rect.width * 0.3 ? -1 : 1);
      }}
      sx={{
        position: 'relative',
        minHeight: { xs: 'calc(100vh - 120px)', md: 640 },
        maxWidth: 560,
        mx: 'auto',
        borderRadius: { xs: 0, md: 4 },
        overflow: 'hidden',
        color: 'white',
        textShadow: '0 1px 8px rgba(0,0,0,0.28)',
        background: GRADIENTS[i % GRADIENTS.length],
        cursor: 'pointer',
        userSelect: 'none',
        boxShadow: 6,
      }}
    >
      <Box sx={{ display: 'flex', gap: 0.5, p: 1.5 }}>
        {cards.map((c, k) => (
          <Box key={c.key} sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: k <= i ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.35)' }} />
        ))}
      </Box>
      <Box sx={{ px: { xs: 3, md: 5 }, py: { xs: 4, md: 6 }, display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: { xs: 'calc(100vh - 180px)', md: 580 } }}>
        <Label>{card.label}</Label>
        {card.big && <Big>{card.big}</Big>}
        {card.lines.map((l, k) => (
          <Line key={k}>{l}</Line>
        ))}
        {card.note && <Typography sx={{ mt: 2, opacity: 0.85 }}>{card.note}</Typography>}
        {card.custom?.()}
        {i === 0 && <Typography sx={{ mt: 4, opacity: 0.8 }}>Tap to continue →</Typography>}
      </Box>
      {!card.custom && (
        <IconButton
          aria-label="Save this card as an image"
          onClick={(e) => {
            e.stopPropagation();
            void saveCardImage(card, i, bundle.meta.title);
          }}
          sx={{ position: 'absolute', bottom: 4, left: 8, color: 'white', opacity: 0.85 }}
        >
          <ImageIcon />
        </IconButton>
      )}
      <Typography variant="caption" sx={{ position: 'absolute', bottom: 8, right: 12, opacity: 0.7 }}>
        {i + 1} / {cards.length}
      </Typography>
    </Box>
  );
};

export default StoryMode;

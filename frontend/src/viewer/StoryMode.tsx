import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import type { SnapshotBundle } from '../core/snapshot/types';
import { fmtDay, fmtHour, fmtNum, fmtRange, GRADIENTS } from './format';

interface Card {
  key: string;
  render: () => React.ReactNode;
}

const Big: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontWeight: 900, fontSize: { xs: '3rem', md: '4.5rem' }, lineHeight: 1.05, my: 1 }}>{children}</Typography>
);
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ textTransform: 'uppercase', letterSpacing: 2, fontWeight: 700, opacity: 0.85, fontSize: { xs: '0.8rem', md: '0.95rem' } }}>
    {children}
  </Typography>
);
const Line: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontSize: { xs: '1.15rem', md: '1.4rem' }, fontWeight: 600, my: 0.5 }}>{children}</Typography>
);

/** Wrapped-style, tap-through story. Tap right/left (or use arrow keys) to move. */
const StoryMode: React.FC<{ bundle: SnapshotBundle; onPickPerson: (personId: string) => void }> = ({ bundle, onPickPerson }) => {
  const { meta, analytics: a, people } = bundle;

  const cards = useMemo<Card[]>(() => {
    const out: Card[] = [];
    out.push({
      key: 'intro',
      render: () => (
        <>
          <Label>{fmtRange(meta)}</Label>
          <Big>{meta.title}</Big>
          {meta.subtitle && <Line>{meta.subtitle}</Line>}
          <Line>
            {meta.conversations.map((c) => c.name).join(' · ')} · {people.length} people
          </Line>
          <Typography sx={{ mt: 4, opacity: 0.8 }}>Tap to continue →</Typography>
        </>
      ),
    });

    const days = Object.entries(a.message_counts.by_day);
    const busiest = days.reduce<[string, number] | null>((best, d) => (!best || d[1] > best[1] ? d : best), null);
    out.push({
      key: 'numbers',
      render: () => (
        <>
          <Label>Together you sent</Label>
          <Big>{fmtNum(a.kpis.total_messages)}</Big>
          <Line>messages and {fmtNum(a.reactions.total_reactions)} reactions</Line>
          <Line>That's {fmtNum(a.kpis.avg_messages_per_day)} a day.</Line>
          {busiest && (
            <Line>
              Busiest day: {fmtDay(busiest[0])} with {fmtNum(busiest[1])} messages
            </Line>
          )}
        </>
      ),
    });

    const hours = Object.entries(a.message_counts.by_hour).map(([h, n]) => [Number(h), n] as const);
    if (hours.length) {
      const [peak, peakN] = hours.reduce((best, h) => (h[1] > best[1] ? h : best));
      const night = hours.filter(([h]) => h < 5).reduce((s, [, n]) => s + n, 0);
      out.push({
        key: 'hour',
        render: () => (
          <>
            <Label>Peak hour</Label>
            <Big>{fmtHour(peak)}</Big>
            <Line>{fmtNum(peakN)} messages were sent in that hour of the day.</Line>
            {night > 0 && <Line>{fmtNum(night)} were sent between midnight and 5 AM. Go to sleep.</Line>}
          </>
        ),
      });
    }

    const top = people.filter((p) => p.messages > 0).slice(0, 5);
    if (top.length) {
      out.push({
        key: 'chatters',
        render: () => (
          <>
            <Label>Top chatters</Label>
            {top.map((p, i) => (
              <Line key={p.id}>
                <Box component="span" sx={{ opacity: 0.7, mr: 1.5 }}>
                  #{i + 1}
                </Box>
                {p.name}: {fmtNum(p.messages)}
              </Line>
            ))}
          </>
        ),
      });
    }

    if (a.reactions.top_emojis.length) {
      out.push({
        key: 'emojis',
        render: () => (
          <>
            <Label>The group's favourite reactions</Label>
            <Big>{a.reactions.top_emojis.slice(0, 3).map((e) => e.emoji).join(' ')}</Big>
            {a.reactions.top_emojis.slice(0, 5).map((e) => (
              <Line key={e.emoji}>
                {e.emoji} × {fmtNum(e.count)}
              </Line>
            ))}
          </>
        ),
      });
    }

    for (const [key, award] of Object.entries(a.awards)) {
      if (!award.winner) continue;
      out.push({
        key: `award-${key}`,
        render: () => (
          <>
            <Label>🏆 {award.title ?? key}</Label>
            <Big>{award.winner}</Big>
            <Line>
              {fmtNum(award.count)} {award.suffix ?? ''}
            </Line>
            {award.description && <Typography sx={{ mt: 2, opacity: 0.85 }}>{award.description}</Typography>}
          </>
        ),
      });
    }

    const podium = (title: string, rows: { name: string; totalReacts: number }[], what: string) => {
      if (!rows.length) return;
      out.push({
        key: `rank-${title}`,
        render: () => (
          <>
            <Label>{title}</Label>
            {rows.slice(0, 3).map((r, i) => (
              <Line key={r.name}>
                {['🥇', '🥈', '🥉'][i]} {r.name} ({fmtNum(r.totalReacts)} {what})
              </Line>
            ))}
          </>
        ),
      });
    };
    podium('Funniest', a.funniestUsers, 'laughs');
    podium('Most loved', a.mostLovedUsers, 'hearts');
    podium('Most shocking', a.mostShockingUsers, 'gasps');

    out.push({
      key: 'you',
      render: () => (
        <>
          <Label>Now find yourself</Label>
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
        </>
      ),
    });
    return out;
  }, [a, meta, people, onPickPerson]);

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
        {card.render()}
      </Box>
      <Typography variant="caption" sx={{ position: 'absolute', bottom: 8, right: 12, opacity: 0.7 }}>
        {i + 1} / {cards.length}
      </Typography>
    </Box>
  );
};

export default StoryMode;

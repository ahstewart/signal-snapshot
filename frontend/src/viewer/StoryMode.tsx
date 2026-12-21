import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import { Image as ImageIcon } from '@mui/icons-material';
import type { SnapshotBundle } from '../core/snapshot/types';
import { GRADIENTS } from './format';
import { saveCardImage } from './shareCard';
import { buildPersonalCards, buildStoryCards, isCompact, snapshotYear, type StoryCard } from './storyCards';

export { buildStoryCards, type StoryCard } from './storyCards';

const Big: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontWeight: 900, fontSize: { xs: '2.6rem', md: '4rem' }, lineHeight: 1.05, my: 1, overflowWrap: 'anywhere' }}>{children}</Typography>
);
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ textTransform: 'uppercase', letterSpacing: 2, fontWeight: 700, opacity: 0.85, fontSize: { xs: '0.8rem', md: '0.95rem' } }}>
    {children}
  </Typography>
);
const Line: React.FC<{ children: React.ReactNode; compact?: boolean }> = ({ children, compact }) => (
  <Typography sx={{ fontSize: compact ? { xs: '0.98rem', md: '1.15rem' } : { xs: '1.15rem', md: '1.4rem' }, fontWeight: 600, my: compact ? 0.25 : 0.5 }}>
    {children}
  </Typography>
);
const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ mt: 2, mb: 0.5, textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 800, fontSize: '0.8rem', opacity: 0.8 }}>{children}</Typography>
);

/** An emoji on a coloured disc, or the creator's uploaded picture. */
const Portrait: React.FC<{ picture: NonNullable<StoryCard['picture']> }> = ({ picture }) => (
  <Box
    role="img"
    aria-label={picture.alt}
    sx={{
      width: { xs: 168, md: 210 },
      height: { xs: 168, md: 210 },
      my: 2,
      borderRadius: '50%',
      border: '6px solid rgba(255,255,255,0.9)',
      boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
      overflow: 'hidden',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: `radial-gradient(circle at 35% 30%, ${picture.colors?.[1] ?? '#8e54e9'}, ${picture.colors?.[0] ?? '#4776e6'})`,
      fontSize: { xs: '5.5rem', md: '7rem' },
      lineHeight: 1,
      textShadow: 'none',
    }}
  >
    {picture.image ? <Box component="img" src={picture.image} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : picture.emoji}
  </Box>
);

const pickButton = { bgcolor: 'rgba(255,255,255,0.2)', color: 'white', textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: 'rgba(255,255,255,0.35)' } } as const;

/**
 * Wrapped-style, tap-through story. Tap right/left (or use arrow keys) to move. After the group cards it
 * asks who's watching, then adds that person's own cards.
 */
const StoryMode: React.FC<{ bundle: SnapshotBundle; onPickPerson: (personId: string) => void }> = ({ bundle, onPickPerson }) => {
  const { people } = bundle;
  const groupCards = useMemo(() => buildStoryCards(bundle), [bundle]);
  const [viewer, setViewer] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const cards = useMemo<StoryCard[]>(() => {
    const out = [...groupCards];
    out.push({
      key: 'who',
      label: 'Who are you?',
      lines: ['Pick your name for a few cards about you.'],
      custom: () => (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'center', mt: 2 }}>
          {people.map((p) => (
            <Button
              key={p.id}
              variant="contained"
              onClick={(e) => {
                e.stopPropagation();
                setViewer(p.id);
                setI(groupCards.length + 1);
              }}
              sx={{ ...pickButton, ...(p.id === viewer ? { bgcolor: 'rgba(255,255,255,0.45)' } : {}) }}
            >
              {p.name}
            </Button>
          ))}
        </Box>
      ),
    });
    if (!viewer) return out;
    const me = people.find((p) => p.id === viewer);
    const year = snapshotYear(bundle);
    out.push(...buildPersonalCards(bundle, viewer), {
      key: 'me-end',
      label: "That's a wrap",
      big: `See you in ${year ? Number(year) + 1 : 'the next one'}, ${me?.name ?? ''}`,
      lines: [],
      custom: () => (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 3 }}>
          <Button variant="contained" sx={pickButton} onClick={(e) => (e.stopPropagation(), onPickPerson(viewer))}>
            Open {me?.name}'s full page
          </Button>
          <Button variant="contained" sx={pickButton} onClick={(e) => (e.stopPropagation(), setI(groupCards.length))}>
            Pick someone else
          </Button>
        </Box>
      ),
    });
    return out;
  }, [bundle, groupCards, people, viewer, onPickPerson]);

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
  const compact = isCompact(card);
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
        {card.picture && <Portrait picture={card.picture} />}
        {card.big && <Big>{card.big}</Big>}
        {card.lines.map((l, k) => (
          <Line key={k} compact={compact}>
            {l}
          </Line>
        ))}
        {card.sections?.map((sec) => (
          <React.Fragment key={sec.title}>
            <SectionTitle>{sec.title}</SectionTitle>
            {sec.lines.map((l, k) => (
              <Line key={k} compact={compact}>
                {l}
              </Line>
            ))}
          </React.Fragment>
        ))}
        {card.quote && (
          <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.7rem', md: '2.2rem' }, lineHeight: 1.25, mt: 2 }}>“{card.quote}”</Typography>
        )}
        {card.note && <Typography sx={{ mt: 2, opacity: 0.88, fontSize: { xs: '0.9rem', md: '1rem' } }}>{card.note}</Typography>}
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

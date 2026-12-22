import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import { CheckCircle as RightIcon, Cancel as WrongIcon, Image as ImageIcon, InfoOutlined as InfoIcon } from '@mui/icons-material';
import type { SnapshotBundle } from '../core/snapshot/types';
import { BLOBS, GRADIENTS } from './format';
import { saveCardImage } from './shareCard';
import { buildPersonalCards, buildStoryCards, cardLayout, isCompact, quizScoreCard, snapshotYear, type CardChart, type CardItem, type StoryCard, type StoryQuiz, type TextRun } from './storyCards';

export { buildStoryCards, type StoryCard } from './storyCards';

/** The card's topic, as a small pill above the headline. */
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box
    sx={{
      alignSelf: 'flex-start',
      px: 1.5,
      py: 0.5,
      borderRadius: 999,
      bgcolor: 'rgba(255,255,255,0.2)',
      textTransform: 'uppercase',
      letterSpacing: 1.5,
      fontWeight: 700,
      fontSize: { xs: '0.72rem', md: '0.8rem' },
      textShadow: 'none',
    }}
  >
    {children}
  </Box>
);
const Big: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontWeight: 900, fontSize: { xs: '2.6rem', md: '3.8rem' }, lineHeight: 1.05, mt: 2, overflowWrap: 'anywhere' }}>{children}</Typography>
);
/** A line above the big text ("The Clyde to your Bonnie"), with its strong parts bold and underlined. */
const Subtitle: React.FC<{ runs: TextRun[] }> = ({ runs }) => (
  <Typography sx={{ fontWeight: 600, fontStyle: 'italic', fontSize: { xs: '1.3rem', md: '1.6rem' }, lineHeight: 1.4, mt: 2, opacity: 0.95 }}>
    {runs.map((r, k) =>
      r.strong ? (
        <Box key={k} component="span" sx={{ fontWeight: 900, textDecoration: 'underline', textDecorationThickness: '2px', textUnderlineOffset: '4px' }}>
          {r.text}
        </Box>
      ) : (
        <React.Fragment key={k}>{r.text}</React.Fragment>
      ),
    )}
  </Typography>
);
const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontWeight: 500, fontSize: { xs: '1.2rem', md: '1.45rem' }, opacity: 0.92, mt: 0.5 }}>{children}</Typography>
);

const MEDAL = ['#ffd54f', '#e8eaf0', '#ffb380'];

/** The card's background: light shapes and a faint dot texture. */
const Decor: React.FC<{ index: number }> = ({ index }) => (
  <Box aria-hidden sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
    {BLOBS[index % BLOBS.length].map(([x, y, size], k) => (
      <Box
        key={k}
        sx={{
          position: 'absolute',
          left: `${x}%`,
          top: `${y}%`,
          width: `${size * 100}%`,
          aspectRatio: '1',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 70%)',
        }}
      />
    ))}
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.16) 1.2px, transparent 1.2px)',
        backgroundSize: '18px 18px',
        maskImage: 'linear-gradient(to bottom, transparent 45%, black 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent 45%, black 100%)',
      }}
    />
  </Box>
);

/** A small bar chart: one bar per value, the highlighted one bright, a few labels underneath. */
const MiniChart: React.FC<{ chart: CardChart }> = ({ chart }) => {
  const max = Math.max(1, ...chart.values);
  const n = chart.values.length;
  return (
    <Box aria-hidden sx={{ mt: 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: n > 16 ? '3px' : '6px', height: { xs: 70, md: 86 } }}>
        {chart.values.map((v, k) => (
          <Box
            key={k}
            sx={{
              flex: 1,
              height: `${Math.max(4, (v / max) * 100)}%`,
              borderRadius: '4px 4px 2px 2px',
              bgcolor: k === chart.highlight ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.35)',
              boxShadow: k === chart.highlight ? '0 0 14px rgba(255,255,255,0.55)' : 'none',
            }}
          />
        ))}
      </Box>
      {chart.ticks && (
        <Box sx={{ position: 'relative', height: 18, mt: 0.5 }}>
          {chart.ticks.map(([k, label]) => (
            <Typography
              key={k}
              sx={{
                position: 'absolute',
                // The first label starts at its bar so "12 AM" doesn't hang off the edge; the rest are centred.
                left: `${((k === 0 ? 0 : k + 0.5) / n) * 100}%`,
                transform: k === 0 ? 'none' : 'translateX(-50%)',
                fontSize: '0.72rem',
                fontWeight: 600,
                opacity: 0.8,
                whiteSpace: 'nowrap',
                textShadow: 'none',
              }}
            >
              {label}
            </Typography>
          ))}
        </Box>
      )}
    </Box>
  );
};

/** One detail line: a ranked row, a labelled fact or a plain sentence. */
const Item: React.FC<{ item: CardItem; compact: boolean }> = ({ item, compact }) => {
  const py = compact ? 0.6 : 1;
  if (item.kind === 'ranked') {
    const medal = item.rank <= 3 ? MEDAL[item.rank - 1] : undefined;
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py }}>
        <Box
          sx={{
            flexShrink: 0,
            width: 28,
            height: 28,
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.8rem',
            fontWeight: 800,
            bgcolor: medal ?? 'rgba(255,255,255,0.18)',
            color: medal ? '#3b2a00' : 'inherit',
          }}
        >
          {item.rank}
        </Box>
        <Typography sx={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: compact ? '1rem' : '1.1rem' }} noWrap>
          {item.name}
        </Typography>
        <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: compact ? '0.95rem' : '1.05rem', lineHeight: 1.2 }}>{item.value}</Typography>
          {item.detail && <Typography sx={{ fontSize: '0.78rem', opacity: 0.75, lineHeight: 1.2 }}>{item.detail}</Typography>}
        </Box>
      </Box>
    );
  }
  if (item.kind === 'fact') {
    return (
      <Box sx={{ py }}>
        <Typography sx={{ textTransform: 'uppercase', letterSpacing: 1, fontWeight: 700, fontSize: '0.7rem', opacity: 0.72 }}>{item.label}</Typography>
        <Typography sx={{ fontWeight: 600, fontSize: compact ? '1rem' : '1.1rem', lineHeight: 1.3 }}>
          {item.value}
          {item.detail && (
            <Typography component="span" sx={{ fontWeight: 400, opacity: 0.78, ml: 0.75, fontSize: '0.9em' }}>
              {item.detail}
            </Typography>
          )}
        </Typography>
      </Box>
    );
  }
  if (item.kind === 'award') {
    return (
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', py }}>
        <Box sx={{ fontSize: compact ? '1.2rem' : '1.35rem', lineHeight: 1.2, flexShrink: 0 }} aria-hidden>
          🏆
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, fontSize: compact ? '1rem' : '1.1rem', lineHeight: 1.25 }}>{item.title}</Typography>
          {item.description && (
            <Typography sx={{ fontWeight: 400, fontSize: compact ? '0.82rem' : '0.9rem', opacity: 0.82, lineHeight: 1.35, mt: 0.25 }}>{item.description}</Typography>
          )}
        </Box>
      </Box>
    );
  }
  return <Typography sx={{ py, fontWeight: 400, fontSize: compact ? '1rem' : '1.08rem', lineHeight: 1.45 }}>{item.text}</Typography>;
};

/** The detail lines on a darker panel, one row each, separated by hairlines. */
const Panel: React.FC<{ items: CardItem[]; sections: { title: string; items: CardItem[] }[]; compact: boolean }> = ({ items, sections, compact }) => {
  const rows = (list: CardItem[]) =>
    list.map((it, k) => (
      <Box key={k} sx={{ borderTop: k ? '1px solid rgba(255,255,255,0.14)' : 'none' }}>
        <Item item={it} compact={compact} />
      </Box>
    ));
  return (
    <Box sx={{ mt: 3, px: 2, py: compact ? 1 : 1.5, borderRadius: 3, bgcolor: 'rgba(0,0,0,0.2)', textShadow: 'none' }}>
      {rows(items)}
      {sections.map((sec, k) => (
        // A clear line between sections, and between the main rows and the first section.
        <Box key={sec.title} sx={(k || items.length) ? { mt: 1.5, pt: 1.5, borderTop: '1px solid rgba(255,255,255,0.35)' } : {}}>
          <Typography sx={{ textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 800, fontSize: '0.72rem', opacity: 0.8, mb: 0.5 }}>{sec.title}</Typography>
          {rows(sec.items)}
        </Box>
      ))}
    </Box>
  );
};

/** What the card measures, set apart at the bottom. */
/** The card's explanation: at the bottom under a rule, or (`top`) right under the title. */
const Note: React.FC<{ children: React.ReactNode; top?: boolean }> = ({ children, top }) => (
  <Box
    sx={{
      display: 'flex',
      gap: 1,
      alignItems: 'flex-start',
      ...(top ? { mt: 1.5 } : { mt: 3, pt: 1.5, borderTop: '1px solid rgba(255,255,255,0.35)' }),
    }}
  >
    <InfoIcon sx={{ fontSize: '1.05rem', mt: '2px', opacity: 0.85 }} />
    <Typography sx={{ fontWeight: 400, fontSize: { xs: '0.85rem', md: '0.92rem' }, lineHeight: 1.45, opacity: 0.92 }}>{children}</Typography>
  </Box>
);

/** A note that starts hidden behind a button (how a ranking is calculated). */
const HiddenNote: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <Box sx={{ mt: 1.5 }}>
      <Button
        size="small"
        startIcon={<InfoIcon sx={{ fontSize: '1.05rem !important' }} />}
        aria-expanded={open}
        onClick={(e) => (e.stopPropagation(), setOpen((o) => !o))}
        sx={{
          color: 'inherit',
          textTransform: 'none',
          fontWeight: 600,
          fontSize: { xs: '0.85rem', md: '0.92rem' },
          px: 1.25,
          py: 0.4,
          borderRadius: 99,
          bgcolor: 'rgba(255,255,255,0.16)',
          '&:hover': { bgcolor: 'rgba(255,255,255,0.26)' },
        }}
      >
        {open ? 'Hide how this is calculated' : 'Show how this is calculated'}
      </Button>
      {open && (
        <Typography sx={{ mt: 1, fontWeight: 400, fontSize: { xs: '0.85rem', md: '0.92rem' }, lineHeight: 1.45, opacity: 0.92 }}>{children}</Typography>
      )}
    </Box>
  );
};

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

/** A multiple-choice question. Tapping an option reveals the answer; tapping elsewhere moves on as usual. */
const Quiz: React.FC<{ quiz: StoryQuiz; picked: number | undefined; onPick: (i: number) => void }> = ({ quiz, picked, onPick }) => {
  const done = picked !== undefined;
  return (
    <>
      <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.75rem', md: '2.3rem' }, lineHeight: 1.2, mt: 2 }}>{quiz.question}</Typography>
      {quiz.hint && <Caption>{quiz.hint}</Caption>}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, mt: 3 }}>
        {quiz.options.map((o, k) => {
          const right = done && k === quiz.answer;
          const wrong = done && k === picked && k !== quiz.answer;
          return (
            <Button
              key={o}
              disabled={done}
              onClick={(e) => {
                e.stopPropagation();
                onPick(k);
              }}
              endIcon={right ? <RightIcon /> : wrong ? <WrongIcon /> : undefined}
              sx={{
                justifyContent: 'space-between',
                px: 2.5,
                py: 1.4,
                borderRadius: 3,
                textTransform: 'none',
                fontWeight: 700,
                fontSize: '1.08rem',
                color: 'white',
                textShadow: 'none',
                bgcolor: right ? 'rgba(46,160,90,0.95)' : wrong ? 'rgba(200,50,60,0.9)' : 'rgba(0,0,0,0.2)',
                border: '1px solid rgba(255,255,255,0.3)',
                '&:hover': { bgcolor: 'rgba(0,0,0,0.3)' },
                '&.Mui-disabled': { color: 'white', opacity: right || wrong ? 1 : 0.55 },
              }}
            >
              {o}
            </Button>
          );
        })}
      </Box>
      {done && (
        <Box data-testid="quiz-reveal" sx={{ mt: 3, px: 2, py: 1.5, borderRadius: 3, bgcolor: 'rgba(0,0,0,0.2)', textShadow: 'none' }}>
          <Typography sx={{ fontWeight: 800, fontSize: '1.15rem' }}>{picked === quiz.answer ? 'Correct!' : 'Not quite.'}</Typography>
          {quiz.reveal.map((l) => (
            <Typography key={l} sx={{ mt: 0.5, fontSize: '1.05rem', lineHeight: 1.4 }}>
              {l}
            </Typography>
          ))}
        </Box>
      )}
      {!done && <Typography sx={{ mt: 2, opacity: 0.8, fontSize: '0.9rem' }}>Tap an answer.</Typography>}
    </>
  );
};

const pickButton = { bgcolor: 'rgba(255,255,255,0.2)', color: 'white', textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: 'rgba(255,255,255,0.35)' } } as const;

/**
 * Wrapped-style, tap-through story. Tap right/left (or use arrow keys) to move. After the group cards it
 * asks who's watching, then adds that person's own cards.
 */
const StoryMode: React.FC<{
  bundle: SnapshotBundle;
  onPickPerson: (personId: string) => void;
  /** Switch to the Explore or People tab (offered on the last card). */
  onOpen?: (view: 'explore' | 'people') => void;
}> = ({ bundle, onPickPerson, onOpen }) => {
  const { people } = bundle;
  const groupCards = useMemo(() => buildStoryCards(bundle), [bundle]);
  const [viewer, setViewer] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<Record<string, number>>({});
  // Their quiz results, to share with the group: after the group cards, before they pick their name.
  const score = useMemo(() => quizScoreCard(bundle, groupCards, picks), [bundle, groupCards, picks]);
  const whoIndex = groupCards.length + (score ? 1 : 0);
  const cards = useMemo<StoryCard[]>(() => {
    const out = [...groupCards];
    if (score) out.push(score);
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
                setI(whoIndex + 1);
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
    out.push(...buildPersonalCards(bundle, viewer));
    out.push({
      key: 'me-end',
      label: "That's a wrap",
      big: `See you in ${year ? Number(year) + 1 : 'the next one'}, ${me?.name ?? ''}`,
      lines: [],
      custom: () => (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 3 }}>
          <Button variant="contained" sx={pickButton} onClick={(e) => (e.stopPropagation(), onPickPerson(viewer))}>
            Open {me?.name}'s full page
          </Button>
          <Button variant="contained" sx={pickButton} onClick={(e) => (e.stopPropagation(), setI(whoIndex))}>
            Pick someone else
          </Button>
          {onOpen && (
            <>
              <Button variant="contained" sx={pickButton} onClick={(e) => (e.stopPropagation(), onOpen('explore'))}>
                Explore the group's stats
              </Button>
              <Button variant="contained" sx={pickButton} onClick={(e) => (e.stopPropagation(), onOpen('people'))}>
                See everyone's pages
              </Button>
            </>
          )}
        </Box>
      ),
    });
    return out;
  }, [bundle, groupCards, people, viewer, onPickPerson, onOpen, score, whoIndex]);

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
  const layout = cardLayout(card);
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
        textShadow: '0 1px 6px rgba(0,0,0,0.25)',
        background: GRADIENTS[i % GRADIENTS.length],
        cursor: 'pointer',
        userSelect: 'none',
        boxShadow: 6,
      }}
    >
      <Decor index={i} />
      <Box sx={{ position: 'relative', display: 'flex', gap: 0.5, p: 1.5 }}>
        {cards.map((c, k) => (
          <Box key={c.key} sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: k <= i ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.35)' }} />
        ))}
      </Box>
      <Box sx={{ position: 'relative', px: { xs: 3, md: 5 }, py: { xs: 4, md: 6 }, display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: { xs: 'calc(100vh - 180px)', md: 580 } }}>
        <Label>{card.label}</Label>
        {card.picture && <Portrait picture={card.picture} />}
        {card.subtitle && <Subtitle runs={card.subtitle} />}
        {card.big && <Big>{card.big}</Big>}
        {layout.caption && <Caption>{layout.caption}</Caption>}
        {card.chart && <MiniChart chart={card.chart} />}
        {card.note && card.noteCollapsed && <HiddenNote key={card.key}>{card.note}</HiddenNote>}
        {card.note && card.noteFirst && !card.noteCollapsed && <Note top>{card.note}</Note>}
        {card.quiz && <Quiz quiz={card.quiz} picked={picks[card.key]} onPick={(k) => setPicks((p) => ({ ...p, [card.key]: k }))} />}
        {card.custom
          ? layout.items.map((it, k) => <Item key={k} item={it} compact={compact} />)
          : (layout.items.length > 0 || layout.sections.length > 0) && <Panel items={layout.items} sections={layout.sections} compact={compact} />}
        {card.quote && (
          <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.7rem', md: '2.2rem' }, lineHeight: 1.25, mt: 3 }}>“{card.quote}”</Typography>
        )}
        {card.note && !card.noteFirst && !card.noteCollapsed && <Note>{card.note}</Note>}
        {card.custom?.()}
        {i === 0 && <Typography sx={{ mt: 4, opacity: 0.8 }}>Tap to continue →</Typography>}
      </Box>
      {!card.custom && !card.quiz && (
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

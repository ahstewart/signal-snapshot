import React from 'react';
import { Avatar, Box, Chip, Grid, Paper, Stack, Tooltip, Typography } from '@mui/material';
import {
  AccessTime as TimeIcon,
  CalendarMonth as CalendarIcon,
  ChatBubble as ChatIcon,
  EmojiEvents as TrophyIcon,
  EmojiEmotions as ReactionIcon,
  Favorite as HeartIcon,
  FormatQuote as QuoteIcon,
  Forum as ForumIcon,
  Insights as InsightsIcon,
  ThumbUp as ThumbIcon,
} from '@mui/icons-material';
import type { SnapshotBundle } from '../core/snapshot/types';
import { awardAmount } from '../utils/awardText';
import { fmtHour, fmtNum, GRADIENTS } from './format';
import { badgesFor, ordinalBadge, talksMostWith } from './insights';

/** Section accents: each part of the page gets its own colour so they don't blend together. */
const ACCENT = {
  glance: '#4776e6',
  awards: '#e0a100',
  reactions: '#e0457b',
  time: '#7b4fe0',
  words: '#1d976c',
  quote: '#ff6a00',
  blurb: '#3a1c71',
};

const Section: React.FC<{ title: string; subtitle?: string; icon: React.ReactNode; accent: string; children: React.ReactNode }> = ({
  title,
  subtitle,
  icon,
  accent,
  children,
}) => (
  <Paper elevation={0} sx={{ mb: 3, borderRadius: 3, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: { xs: 2, md: 3 }, py: 1.5, bgcolor: `${accent}14`, borderBottom: `3px solid ${accent}` }}>
      <Avatar sx={{ bgcolor: accent, width: 34, height: 34 }}>{icon}</Avatar>
      <Box>
        <Typography component="h3" sx={{ fontWeight: 800, fontSize: '1.1rem', lineHeight: 1.2 }}>
          {title}
        </Typography>
        {subtitle && (
          <Typography variant="body2" color="text.secondary">
            {subtitle}
          </Typography>
        )}
      </Box>
    </Box>
    <Box sx={{ p: { xs: 2, md: 3 } }}>{children}</Box>
  </Paper>
);

const Stat: React.FC<{ label: string; value: React.ReactNode; icon: React.ReactNode; color: string; hint?: string }> = ({ label, value, icon, color, hint }) => (
  <Box sx={{ p: 2, borderRadius: 2, bgcolor: `${color}12`, border: `1px solid ${color}33` }}>
    <Stack direction="row" spacing={1} alignItems="center" sx={{ color, mb: 0.5 }}>
      {icon}
      <Typography variant="body2" sx={{ fontWeight: 700, color }}>
        {label}
      </Typography>
    </Stack>
    <Typography sx={{ fontWeight: 900, fontSize: { xs: '1.5rem', md: '1.8rem' }, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{value}</Typography>
    {hint && (
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    )}
  </Box>
);

/** Responsive tile grid. Tiles stretch to their row's height, so they must not set their own height. */
const Tiles: React.FC<{ min: number; phoneCols?: number; children: React.ReactNode; sx?: object }> = ({ min, phoneCols = 2, children, sx }) => (
  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: `repeat(${phoneCols}, minmax(0, 1fr))`, sm: `repeat(auto-fill, minmax(${min}px, 1fr))` }, gap: 2, ...sx }}>{children}</Box>
);

const SubTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontWeight: 800, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: 1, color: 'text.secondary', mb: 1 }}>{children}</Typography>
);

const EmojiChips: React.FC<{ items: { emoji: string; count: number }[] }> = ({ items }) =>
  items.length ? (
    <Stack direction="row" flexWrap="wrap" gap={1}>
      {items.map((e) => (
        <Chip key={e.emoji} label={`${e.emoji}  ${fmtNum(e.count)}`} sx={{ fontSize: '1rem', bgcolor: `${ACCENT.reactions}14` }} />
      ))}
    </Stack>
  ) : (
    <Typography color="text.secondary">None yet</Typography>
  );

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const Bars: React.FC<{ values: number[]; labels: (i: number) => string; color: string; title: (i: number, v: number) => string }> = ({ values, labels, color, title }) => {
  const max = Math.max(1, ...values);
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: 90 }}>
        {values.map((v, i) => (
          <Tooltip key={i} title={title(i, v)}>
            <Box sx={{ flex: 1, height: `${Math.max(3, (v / max) * 100)}%`, bgcolor: color, opacity: v === max ? 1 : 0.45, borderRadius: '3px 3px 0 0' }} />
          </Tooltip>
        ))}
      </Box>
      <Box sx={{ display: 'flex', gap: '3px', mt: 0.5 }}>
        {values.map((_, i) => (
          <Typography key={i} variant="caption" color="text.secondary" sx={{ flex: 1, textAlign: 'center', fontSize: 10, whiteSpace: 'nowrap' }}>
            {labels(i)}
          </Typography>
        ))}
      </Box>
    </Box>
  );
};

/** One person's page in a snapshot. */
const PersonView: React.FC<{ bundle: SnapshotBundle; personId: string }> = ({ bundle, personId }) => {
  const idx = bundle.people.findIndex((p) => p.id === personId);
  const person = bundle.people[idx];
  if (!person) return null;
  const a = bundle.analytics;
  const stats = bundle.individual[personId];
  const blurb = bundle.blurbs[personId];
  const awards = Object.entries(a.awards).filter(([, aw]) => aw.winnerId === personId || aw.coWinnerId === personId);
  const total = a.kpis.total_messages || 1;
  const share = Math.round((person.messages / total) * 1000) / 10;
  const active = bundle.people.filter((p) => p.messages > 0).length;
  const badges = badgesFor(bundle, personId);
  const partner = talksMostWith(bundle, personId);
  const partnerName = partner && bundle.people.find((p) => p.id === partner.personId)?.name;
  const words = bundle.words?.[personId] ?? [];
  const topGiven = bundle.cube.topEmojiGiven[personId] ?? [];
  const topReceived = bundle.cube.topEmojiReceived[personId] ?? [];

  // Their place in the reaction rankings (top 3 only); the rankings carry display names.
  const emotionRanks = (
    [
      ['funniestUsers', 'funniest'],
      ['mostLovedUsers', 'most loved'],
      ['mostShockingUsers', 'most shocking'],
    ] as const
  )
    .map(([key, label]) => {
      const list = a[key] ?? [];
      const rank = list.findIndex((u) => u.name === person.name) + 1;
      return rank > 0 && rank <= 3 ? `#${rank} ${label} (of ${list.length})` : null;
    })
    .filter((x): x is string => !!x);
  const rankings = [...badges.map(ordinalBadge), ...emotionRanks];

  const hw = bundle.cube.hourWeekday[personId] ?? new Array(168).fill(0);
  const byHour = Array.from({ length: 24 }, (_, h) => DAY_LABELS.reduce((s, _d, d) => s + hw[d * 24 + h], 0));
  const byDay = Array.from({ length: 7 }, (_, d) => hw.slice(d * 24, d * 24 + 24).reduce((s, n) => s + n, 0));
  const peakHour = byHour.indexOf(Math.max(...byHour));
  const hasTimes = byHour.some((n) => n > 0);

  return (
    <Box data-testid="person-view">
      {/* Header */}
      <Box sx={{ background: GRADIENTS[idx % GRADIENTS.length], color: 'white', borderRadius: 3, p: { xs: 3, md: 4 }, mb: 3, textShadow: '0 1px 8px rgba(0,0,0,0.25)' }}>
        <Typography sx={{ textTransform: 'uppercase', letterSpacing: 2, fontWeight: 700, opacity: 0.85, fontSize: '0.85rem' }}>{bundle.meta.title}</Typography>
        <Typography component="h2" sx={{ fontWeight: 900, fontSize: { xs: '2.4rem', md: '3.2rem' }, lineHeight: 1.1, my: 0.5 }}>
          {person.name}
        </Typography>
        <Typography sx={{ fontSize: '1.1rem', fontWeight: 600 }}>
          {person.messages > 0 ? `#${idx + 1} of ${active} chatters · ${share}% of all messages` : 'A quiet observer this time'}
        </Typography>
        {awards.length > 0 && (
          <Typography sx={{ mt: 1, fontWeight: 700 }}>
            🏆 {awards.length} award{awards.length === 1 ? '' : 's'}
          </Typography>
        )}
      </Box>

      {blurb && (
        <Section title="In a nutshell" icon={<QuoteIcon fontSize="small" />} accent={ACCENT.blurb}>
          <Typography sx={{ whiteSpace: 'pre-wrap', lineHeight: 1.75, fontSize: '1.05rem' }}>{blurb}</Typography>
        </Section>
      )}

      <Section title="At a glance" icon={<InsightsIcon fontSize="small" />} accent={ACCENT.glance}>
        <Tiles min={200}>
          <Stat label="Messages sent" value={fmtNum(person.messages)} icon={<ChatIcon fontSize="small" />} color="#4776e6" hint={`${share}% of the chat`} />
          <Stat label="Reactions given" value={fmtNum(person.reactionsGiven)} icon={<ThumbIcon fontSize="small" />} color="#1d976c" />
          <Stat label="Reactions received" value={fmtNum(person.reactionsReceived)} icon={<HeartIcon fontSize="small" />} color="#e0457b" hint="from other people" />
          <Stat label="Favourite day" value={stats?.mostPopularDay || '–'} icon={<CalendarIcon fontSize="small" />} color="#c98a00" hint="the day of the week they text most" />
          <Stat label="Peak hour" value={hasTimes ? fmtHour(peakHour) : '–'} icon={<TimeIcon fontSize="small" />} color="#7b4fe0" hint={bundle.meta.timeZone} />
          <Stat
            label="Talks most with"
            value={partnerName ?? '–'}
            icon={<ForumIcon fontSize="small" />}
            color="#0088a8"
            hint={partner ? `${fmtNum(partner.count)} back-and-forths` : undefined}
          />
        </Tiles>
      </Section>

      <Section
        title="Awards & rankings"
        subtitle={awards.length ? 'Trophies won, and where they place in the group' : 'Where they place in the group'}
        icon={<TrophyIcon fontSize="small" />}
        accent={ACCENT.awards}
      >
        {awards.length > 0 ? (
          <Tiles min={240} phoneCols={1} sx={{ mb: rankings.length ? 3 : 0 }}>
            {awards.map(([key, aw]) => (
              <Box key={key} sx={{ p: 2, borderRadius: 2, background: 'linear-gradient(135deg, #fff8e1 0%, #ffe9a8 100%)', border: '1px solid #f3d27a' }}>
                <Typography sx={{ fontWeight: 800, fontSize: '1.05rem' }}>🏆 {aw.title ?? key}</Typography>
                <Typography sx={{ fontWeight: 700, mt: 0.5 }}>
                  {aw.coWinnerId ? `${aw.winner} · ` : ''}
                  {awardAmount(aw.count, aw.suffix)}
                </Typography>
                {aw.description && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {aw.description}
                  </Typography>
                )}
              </Box>
            ))}
          </Tiles>
        ) : (
          <Typography color="text.secondary" sx={{ mb: rankings.length ? 2 : 0 }}>
            No trophies this time.
          </Typography>
        )}
        {rankings.length > 0 && (
          <>
            <SubTitle>Rankings</SubTitle>
            <Stack direction="row" flexWrap="wrap" gap={1}>
              {rankings.map((r) => (
                <Chip key={r} label={r} sx={{ fontWeight: 700, bgcolor: r.startsWith('The ') || r.startsWith('#1') ? '#ffe9a8' : '#f1f1f6' }} />
              ))}
            </Stack>
          </>
        )}
      </Section>

      <Section title="Reactions" subtitle="The emojis they hand out, and the ones they get back" icon={<ReactionIcon fontSize="small" />} accent={ACCENT.reactions}>
        <Grid container spacing={3}>
          <Grid item xs={12} md={6}>
            <SubTitle>Gives most</SubTitle>
            <EmojiChips items={topGiven} />
            {stats?.reactedToMost && (
              <Typography sx={{ mt: 2 }}>
                Reacts most to <b>{stats.reactedToMost.name}</b>: {fmtNum(stats.reactedToMost.count)} times, mostly {stats.reactedToMost.emoji}
              </Typography>
            )}
          </Grid>
          <Grid item xs={12} md={6}>
            <SubTitle>Gets most</SubTitle>
            <EmojiChips items={topReceived} />
            {stats?.receivedMostReactionsFrom && (
              <Typography sx={{ mt: 2 }}>
                Biggest fan: <b>{stats.receivedMostReactionsFrom.name}</b>, with {fmtNum(stats.receivedMostReactionsFrom.count)} reactions, mostly{' '}
                {stats.receivedMostReactionsFrom.emoji}
              </Typography>
            )}
          </Grid>
        </Grid>
      </Section>

      {hasTimes && (
        <Section title="When they text" subtitle={`Their messages by hour and day (${bundle.meta.timeZone} time)`} icon={<TimeIcon fontSize="small" />} accent={ACCENT.time}>
          <Grid container spacing={3}>
            <Grid item xs={12} md={8}>
              <SubTitle>By hour · peak {fmtHour(peakHour)}</SubTitle>
              <Bars values={byHour} labels={(h) => (h % 6 === 0 ? fmtHour(h) : '')} color={ACCENT.time} title={(h, v) => `${fmtHour(h)}: ${fmtNum(v)} messages`} />
            </Grid>
            <Grid item xs={12} md={4}>
              <SubTitle>By day</SubTitle>
              <Bars values={byDay} labels={(d) => DAY_LABELS[d]} color={ACCENT.time} title={(d, v) => `${DAY_NAMES[d]}: ${fmtNum(v)} messages`} />
            </Grid>
          </Grid>
        </Section>
      )}

      {words.length > 0 && (
        <Section title="Signature words" subtitle="Words they use far more than everyone else in the chat" icon={<ChatIcon fontSize="small" />} accent={ACCENT.words}>
          <Stack direction="row" flexWrap="wrap" gap={1}>
            {words.map((w, i) => (
              <Chip
                key={w.word}
                label={`${w.word}  ×${fmtNum(w.count)}`}
                sx={{ fontWeight: 700, fontSize: i === 0 ? '1.1rem' : '0.95rem', height: i === 0 ? 40 : undefined, bgcolor: i === 0 ? '#c9f2dd' : '#e9f7ef' }}
              />
            ))}
          </Stack>
        </Section>
      )}

      {stats?.mostPopularMessage && (
        <Section title="Most popular message" subtitle="The message of theirs that got the most reactions" icon={<QuoteIcon fontSize="small" />} accent={ACCENT.quote}>
          <Box sx={{ borderLeft: `4px solid ${ACCENT.quote}`, pl: 2 }}>
            <Typography sx={{ fontStyle: 'italic', fontSize: '1.2rem', whiteSpace: 'pre-wrap' }}>“{stats.mostPopularMessage.text}”</Typography>
          </Box>
          <Typography color="text.secondary" sx={{ mt: 1.5 }}>
            {fmtNum(stats.mostPopularMessage.reactionCount)} reactions: {stats.mostPopularMessage.reactions.map((r) => r.emoji).join(' ')}
          </Typography>
        </Section>
      )}
    </Box>
  );
};

export default PersonView;

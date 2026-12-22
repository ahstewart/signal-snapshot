import React from 'react';
import { Box, Chip, Grid, Stack, Typography } from '@mui/material';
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
  AutoAwesome as SparkleIcon,
} from '@mui/icons-material';
import type { Persona, PersonaPick, SnapshotBundle } from '../core/snapshot/types';
import { awardAmount } from '../utils/awardText';
import { fmtHour, fmtNum, GRADIENTS } from './format';
import { badgesFor, ordinalBadge, perDay, periodDays, talksMostWith } from './insights';
import { isImageDataUrl } from './personStats';
import { snapshotYear } from './storyCards';
import { ACCENT, Bars, EmojiChips, Section, Stat, SubTitle, Tiles } from './ui';

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A spirit unit or animal: portrait, name and the reason for it. */
const PersonaCard: React.FC<{ kind: string; pick: PersonaPick }> = ({ kind, pick }) => (
  <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', p: 2, borderRadius: 2, bgcolor: `${ACCENT.persona}0d`, border: `1px solid ${ACCENT.persona}33` }}>
    <Box
      role="img"
      aria-label={pick.name}
      sx={{
        flex: '0 0 auto',
        width: 96,
        height: 96,
        borderRadius: '50%',
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '3.2rem',
        border: '4px solid white',
        boxShadow: 2,
        background: `radial-gradient(circle at 35% 30%, ${pick.colors?.[1] ?? '#8e54e9'}, ${pick.colors?.[0] ?? '#4776e6'})`,
      }}
    >
      {isImageDataUrl(pick.image) ? <Box component="img" src={pick.image} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : pick.emoji}
    </Box>
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="body2" sx={{ fontWeight: 700, color: ACCENT.persona, textTransform: 'uppercase', letterSpacing: 1 }}>
        {kind}
      </Typography>
      <Typography sx={{ fontWeight: 900, fontSize: '1.25rem', lineHeight: 1.2 }}>{pick.name}</Typography>
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        {pick.blurb}
      </Typography>
    </Box>
  </Box>
);

/** One person's page in a snapshot. */
/** "Spirit unit, animal and wisdom", naming only the parts this person has. */
const personaTitle = (p: Persona) => {
  const parts = [p.unit && 'Spirit unit', p.bodyPart && 'body part', p.animal && 'animal', p.wisdom && 'wisdom'].filter((x): x is string => !!x);
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? '';
  return text.charAt(0).toUpperCase() + text.slice(1);
};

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
  const persona = bundle.personas?.[personId];
  const year = snapshotYear(bundle);
  const nextYear = year ? Number(year) + 1 : 'the year ahead';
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

  // Totals as everyday rates, over the whole period of the Wrapped.
  const days = periodDays(bundle.cube.days);
  const rate = (n: number) => perDay(n, days);
  const hint = (...parts: string[]) => parts.filter(Boolean).join(' · ') || undefined;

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
          <Stat label="Messages sent" value={fmtNum(person.messages)} icon={<ChatIcon fontSize="small" />} color="#4776e6" hint={hint(rate(person.messages), `${share}% of the chat`)} />
          <Stat label="Reactions given" value={fmtNum(person.reactionsGiven)} icon={<ThumbIcon fontSize="small" />} color="#1d976c" hint={hint(rate(person.reactionsGiven))} />
          <Stat label="Reactions received" value={fmtNum(person.reactionsReceived)} icon={<HeartIcon fontSize="small" />} color="#e0457b" hint={hint(rate(person.reactionsReceived), 'from other people')} />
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
                label={`${w.word} (${fmtNum(w.count)})`}
                sx={{ fontWeight: 700, fontSize: i === 0 ? '1.1rem' : '0.95rem', height: i === 0 ? 40 : undefined, bgcolor: i === 0 ? '#c9f2dd' : '#e9f7ef' }}
              />
            ))}
          </Stack>
        </Section>
      )}

      {persona && (persona.unit || persona.bodyPart || persona.animal || persona.wisdom) && (
        <Section title={personaTitle(persona)} subtitle="Assigned on deeply scientific grounds" icon={<SparkleIcon fontSize="small" />} accent={ACCENT.persona}>
          <Tiles min={300} phoneCols={1}>
            {persona.unit && <PersonaCard kind="Spirit unit" pick={persona.unit} />}
            {persona.bodyPart && <PersonaCard kind="Body part" pick={persona.bodyPart} />}
            {persona.animal && <PersonaCard kind="Animal doppelgänger" pick={persona.animal} />}
          </Tiles>
          {persona.wisdom && (
            <Box sx={{ mt: 2, borderLeft: `4px solid ${ACCENT.persona}`, pl: 2 }}>
              <SubTitle>Words of wisdom for {nextYear}</SubTitle>
              <Typography sx={{ fontWeight: 700, fontSize: '1.15rem' }}>“{persona.wisdom}”</Typography>
            </Box>
          )}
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

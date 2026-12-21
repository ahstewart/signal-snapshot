import React, { useState } from 'react';
import { Box, Button, Chip, Link, Typography } from '@mui/material';
import {
  AccessTime as TimeIcon,
  CalendarMonth as CalendarIcon,
  ChatBubble as ChatIcon,
  EmojiEvents as TrophyIcon,
  EmojiEmotions as ReactionIcon,
  Groups as PeopleIcon,
  Insights as InsightsIcon,
  LocalFireDepartment as StreakIcon,
  Leaderboard as RankIcon,
  Star as StarIcon,
  Today as DayIcon,
} from '@mui/icons-material';
import type { SnapshotBundle } from '../core/snapshot/types';
import type { EmotionUserData } from '../core/types';
import { featuredAwards } from '../core/snapshot/featured';
import { awardAmount } from '../utils/awardText';
import CubeExplorer from './CubeExplorer';
import { fmtHour, fmtNum, fmtRange } from './format';
import { busiestMonth, fmtMonth, longestStreak } from './insights';
import { per100, rankingRate, RANKING_DEFS, type RankingDef } from './rankings';
import { ACCENT, Section, Stat, SubTitle, Tiles } from './ui';

const MEDALS = ['#f2b705', '#a7b1bd', '#cd7f32'];
const RANK_COLORS = ['#ff9f1c', '#e0457b', '#00a6a6', '#6c63ff', '#d1495b', '#8e44ad'];

/** One reaction ranking as a card: what it counts, then a numbered list. */
const RankingCard: React.FC<{ def: RankingDef; rows: EmotionUserData[]; color: string }> = ({ def, rows, color }) => {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 10);
  return (
    <Box sx={{ borderRadius: 2, border: `1px solid ${color}40`, overflow: 'hidden', bgcolor: 'background.paper' }}>
      <Box sx={{ px: 2, py: 1.5, bgcolor: `${color}14`, borderBottom: `2px solid ${color}` }}>
        <Typography sx={{ fontWeight: 800, fontSize: '1.05rem' }}>{def.title}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.4 }}>
          {def.note}
        </Typography>
      </Box>
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 1 }}>
        {shown.map((u, i) => (
          <Box
            component="li"
            key={u.name}
            sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1, py: 0.75, borderRadius: 1.5, bgcolor: i < 3 ? `${color}0d` : undefined }}
          >
            <Box
              sx={{
                width: 26,
                height: 26,
                flexShrink: 0,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                fontSize: 12,
                fontWeight: 800,
                color: i < 3 ? 'white' : 'text.secondary',
                bgcolor: i < 3 ? MEDALS[i] : 'action.hover',
              }}
            >
              {i + 1}
            </Box>
            <Typography sx={{ fontWeight: i < 3 ? 700 : 500, flex: 1, minWidth: 0 }} noWrap>
              {u.name}
            </Typography>
            <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
              <Typography sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                {fmtNum(u.totalReacts)} <Typography component="span" variant="body2" color="text.secondary">{def.unit}</Typography>
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {per100(rankingRate(u))} per 100 msgs
              </Typography>
            </Box>
          </Box>
        ))}
      </Box>
      {rows.length > 10 && (
        <Box sx={{ px: 2, pb: 1.5 }}>
          <Button size="small" onClick={() => setAll(!all)}>
            {all ? 'Show top 10' : `Show all ${rows.length}`}
          </Button>
        </Box>
      )}
    </Box>
  );
};

/** The Wrapped's Explore tab: every number in the snapshot, in coloured, titled sections. */
const ExploreView: React.FC<{ bundle: SnapshotBundle; onPickPerson: (id: string) => void }> = ({ bundle, onPickPerson }) => {
  const { meta, analytics: a, people, cube } = bundle;
  const active = people.filter((p) => p.messages > 0);
  const totalMessages = a.kpis.total_messages;
  const totalReactions = a.reactions.total_reactions;
  const month = busiestMonth(bundle);
  const streak = longestStreak(cube.days);
  const byHour = Array.from({ length: 24 }, (_, h) => a.message_counts.by_hour[String(h).padStart(2, '0')] ?? 0);
  const peakHour = byHour.indexOf(Math.max(...byHour));
  const topEmojis = a.reactions.top_emojis.slice(0, 10);
  const emojiMax = Math.max(1, ...topEmojis.map((e) => e.count));
  const generous = [...active].sort((x, y) => y.reactionsGiven - x.reactionsGiven).slice(0, 5);
  const loved = [...active].sort((x, y) => y.reactionsReceived - x.reactionsReceived).slice(0, 5);
  const rankings = RANKING_DEFS.filter((r) => (a[r.key] ?? []).length > 0);
  const awards = Object.entries(a.awards).filter(([, aw]) => aw.winner);
  const featured = new Set(featuredAwards(a.awards, meta.featuredAwards));
  const nameOf = (id?: string | null) => people.find((p) => p.id === id)?.name;

  const PersonLink: React.FC<{ id?: string | null; name: string }> = ({ id, name }) =>
    id && nameOf(id) ? (
      <Link component="button" underline="hover" onClick={() => onPickPerson(id)} sx={{ font: 'inherit', color: 'inherit', verticalAlign: 'baseline' }}>
        {name}
      </Link>
    ) : (
      <>{name}</>
    );

  return (
    <Box data-testid="explore-view">
      {/* Header */}
      <Box
        sx={{
          background: 'linear-gradient(135deg, #4776e6 0%, #8e54e9 100%)',
          color: 'white',
          borderRadius: 3,
          p: { xs: 3, md: 4 },
          mb: 3,
          textShadow: '0 1px 8px rgba(0,0,0,0.2)',
        }}
      >
        <Typography sx={{ textTransform: 'uppercase', letterSpacing: 2, fontWeight: 700, opacity: 0.85, fontSize: '0.85rem' }}>All the stats</Typography>
        <Typography component="h2" sx={{ fontWeight: 900, fontSize: { xs: '2rem', md: '2.8rem' }, lineHeight: 1.1, my: 0.5 }}>
          {meta.title}
        </Typography>
        <Typography sx={{ fontSize: '1.05rem', fontWeight: 600 }}>
          {meta.conversations.map((c) => c.name).join(' · ')} · {fmtRange(meta)}
        </Typography>
      </Box>

      <Section title="At a glance" subtitle="The whole chat, the whole period" icon={<InsightsIcon fontSize="small" />} accent={ACCENT.glance}>
        <Tiles min={190}>
          <Stat label="Messages" value={fmtNum(totalMessages)} icon={<ChatIcon fontSize="small" />} color="#4776e6" hint={`${fmtNum(a.kpis.avg_messages_per_day)} a day on average`} />
          <Stat
            label="Reactions"
            value={fmtNum(totalReactions)}
            icon={<ReactionIcon fontSize="small" />}
            color="#e0457b"
            hint={totalMessages ? `${Math.round((totalReactions / totalMessages) * 10 * 10) / 10} per 10 messages` : undefined}
          />
          <Stat label="People" value={fmtNum(active.length)} icon={<PeopleIcon fontSize="small" />} color="#1d976c" hint="who sent at least one message" />
          {month && <Stat label="Busiest month" value={fmtMonth(month.month)} icon={<CalendarIcon fontSize="small" />} color="#c98a00" hint={`${fmtNum(month.messages)} messages`} />}
          {streak && <Stat label="Longest streak" value={`${fmtNum(streak.length)} days`} icon={<StreakIcon fontSize="small" />} color="#ff6a00" hint="in a row with at least one message" />}
          {totalMessages > 0 && (
            <Stat label="Peak hour" value={fmtHour(peakHour)} icon={<TimeIcon fontSize="small" />} color="#7b4fe0" hint="busiest hour of the day" />
          )}
          <Stat label="Active days" value={fmtNum(cube.days.length)} icon={<DayIcon fontSize="small" />} color="#0088a8" hint="days with at least one message" />
        </Tiles>
      </Section>

      <CubeExplorer bundle={bundle} />

      <Section title="Reactions" subtitle="The emojis the group reached for, and who handed them out" icon={<ReactionIcon fontSize="small" />} accent={ACCENT.reactions}>
        {topEmojis.length > 0 && (
          <>
            <SubTitle>Top emojis</SubTitle>
            <Tiles min={110} phoneCols={3} sx={{ mb: 3 }}>
              {topEmojis.map((e, i) => (
                <Box key={e.emoji} sx={{ p: 1.5, borderRadius: 2, textAlign: 'center', bgcolor: `${ACCENT.reactions}0f`, border: `1px solid ${ACCENT.reactions}26` }}>
                  <Typography sx={{ fontSize: '2rem', lineHeight: 1.2 }}>{e.emoji}</Typography>
                  <Typography sx={{ fontWeight: 800 }}>{fmtNum(e.count)}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    #{i + 1} · {Math.round((e.count / Math.max(1, totalReactions)) * 100)}%
                  </Typography>
                  <Box sx={{ height: 4, mt: 0.5, borderRadius: 2, bgcolor: `${ACCENT.reactions}1f` }}>
                    <Box sx={{ height: '100%', width: `${(e.count / emojiMax) * 100}%`, borderRadius: 2, bgcolor: ACCENT.reactions }} />
                  </Box>
                </Box>
              ))}
            </Tiles>
          </>
        )}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3 }}>
          {[
            { title: 'Most generous (reactions given)', rows: generous.map((p) => ({ p, n: p.reactionsGiven })) },
            { title: 'Most reacted to (reactions received)', rows: loved.map((p) => ({ p, n: p.reactionsReceived })) },
          ].map((list) => (
            <Box key={list.title}>
              <SubTitle>{list.title}</SubTitle>
              {list.rows.map(({ p, n }, i) => (
                <Box key={p.id} sx={{ display: 'flex', gap: 1, py: 0.5, borderBottom: '1px solid', borderColor: 'divider' }}>
                  <Typography sx={{ width: 22, color: 'text.secondary', fontWeight: 700 }}>{i + 1}</Typography>
                  <Typography sx={{ flex: 1, fontWeight: 600 }} noWrap>
                    <PersonLink id={p.id} name={p.name} />
                  </Typography>
                  <Typography color="text.secondary">{fmtNum(n)}</Typography>
                </Box>
              ))}
            </Box>
          ))}
        </Box>
      </Section>

      {rankings.length > 0 && (
        <Section
          title="Rankings"
          subtitle="Who gets which reactions from everyone else. Each card says what counts."
          icon={<RankIcon fontSize="small" />}
          accent="#00a6a6"
        >
          <Tiles min={320} phoneCols={1}>
            {rankings.map((r, i) => (
              <RankingCard key={r.key} def={r} rows={a[r.key]} color={RANK_COLORS[i % RANK_COLORS.length]} />
            ))}
          </Tiles>
        </Section>
      )}

      {awards.length > 0 && (
        <Section
          testId="explore-awards"
          title="Awards"
          subtitle={`${awards.length} awards. Starred ones also have a card in the story. Tap a name to see their page.`}
          icon={<TrophyIcon fontSize="small" />}
          accent={ACCENT.awards}
        >
          <Tiles min={250} phoneCols={1}>
            {awards.map(([key, aw]) => (
              <Box key={key} sx={{ p: 2, borderRadius: 2, background: 'linear-gradient(135deg, #fff8e1 0%, #ffe9a8 100%)', border: '1px solid #f3d27a', position: 'relative' }}>
                {featured.has(key) && (
                  <Chip
                    icon={<StarIcon sx={{ fontSize: 14 }} />}
                    label="In the story"
                    size="small"
                    sx={{ position: 'absolute', top: 10, right: 10, height: 22, fontSize: 11, fontWeight: 700, bgcolor: '#fff', color: '#a06b00' }}
                  />
                )}
                <Typography sx={{ fontWeight: 800, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: 0.8, color: '#a06b00', pr: featured.has(key) ? 11 : 0 }}>
                  🏆 {aw.title ?? key}
                </Typography>
                <Typography sx={{ fontWeight: 900, fontSize: '1.35rem', lineHeight: 1.25, mt: 0.5 }}>
                  {aw.coWinnerId && aw.winner === `${nameOf(aw.winnerId)} & ${nameOf(aw.coWinnerId)}` ? (
                    // A pair award named after both people: link each name.
                    <>
                      <PersonLink id={aw.winnerId} name={nameOf(aw.winnerId)!} />
                      {' & '}
                      <PersonLink id={aw.coWinnerId} name={nameOf(aw.coWinnerId)!} />
                    </>
                  ) : (
                    <PersonLink id={aw.winnerId} name={aw.winner ?? ''} />
                  )}
                </Typography>
                <Typography sx={{ fontWeight: 700, mt: 0.5 }}>{awardAmount(aw.count, aw.suffix)}</Typography>
                {aw.description && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {aw.description}
                  </Typography>
                )}
              </Box>
            ))}
          </Tiles>
        </Section>
      )}
    </Box>
  );
};

export default ExploreView;

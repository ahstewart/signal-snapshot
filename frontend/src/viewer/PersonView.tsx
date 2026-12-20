import React from 'react';
import { Box, Chip, Divider, Grid, Paper, Typography } from '@mui/material';
import type { SnapshotBundle } from '../core/snapshot/types';
import { fmtNum, GRADIENTS } from './format';
import { badgesFor, ordinalBadge, talksMostWith } from './insights';

/** One person's page in a snapshot: their numbers, awards, blurb and (if included) most popular message. */
const PersonView: React.FC<{ bundle: SnapshotBundle; personId: string }> = ({ bundle, personId }) => {
  const idx = bundle.people.findIndex((p) => p.id === personId);
  const person = bundle.people[idx];
  if (!person) return null;
  const stats = bundle.individual[personId];
  const blurb = bundle.blurbs[personId];
  const awards = Object.entries(bundle.analytics.awards).filter(([, a]) => a.winnerId === personId || a.coWinnerId === personId);
  const total = bundle.analytics.kpis.total_messages || 1;
  const rank = idx + 1;
  const topGiven = bundle.cube.topEmojiGiven[personId] ?? [];
  const topReceived = bundle.cube.topEmojiReceived[personId] ?? [];
  const badges = badgesFor(bundle, personId);
  const partner = talksMostWith(bundle, personId);
  const partnerName = partner && bundle.people.find((p) => p.id === partner.personId)?.name;
  const words = bundle.words?.[personId] ?? [];

  const Stat = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <Grid item xs={6} md={3}>
      <Paper sx={{ p: 2, textAlign: 'center', height: '100%' }}>
        <Typography sx={{ fontWeight: 800, fontSize: '1.6rem' }}>{value}</Typography>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
      </Paper>
    </Grid>
  );

  return (
    <Box data-testid="person-view">
      <Box sx={{ background: GRADIENTS[idx % GRADIENTS.length], color: 'white', borderRadius: 3, p: { xs: 3, md: 4 }, mb: 3 }}>
        <Typography sx={{ textTransform: 'uppercase', letterSpacing: 2, fontWeight: 700, opacity: 0.85 }}>{bundle.meta.title}</Typography>
        <Typography sx={{ fontWeight: 900, fontSize: { xs: '2.4rem', md: '3.2rem' }, lineHeight: 1.1 }}>{person.name}</Typography>
        <Typography sx={{ fontSize: '1.15rem', mt: 1 }}>
          #{rank} of {bundle.people.length} by messages · {Math.round((person.messages / total) * 1000) / 10}% of the chat
        </Typography>
        {awards.length > 0 && (
          <Typography sx={{ mt: 1.5, fontWeight: 700 }}>🏆 {awards.map(([k, a]) => a.title ?? k).join(' · ')}</Typography>
        )}
        {badges.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
            {badges.map((b) => (
              <Chip key={b.key} label={ordinalBadge(b)} sx={{ bgcolor: 'rgba(255,255,255,0.22)', color: 'white', fontWeight: 700 }} />
            ))}
          </Box>
        )}
      </Box>

      {blurb && (
        <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3, borderLeft: 4, borderColor: 'primary.main' }}>
          <Typography sx={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>{blurb}</Typography>
        </Paper>
      )}

      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Stat label="Messages sent" value={fmtNum(person.messages)} />
        <Stat label="Reactions given" value={fmtNum(person.reactionsGiven)} />
        <Stat label="Reactions received" value={fmtNum(person.reactionsReceived)} />
        <Stat label="Favourite day" value={stats?.mostPopularDay ?? '–'} />
      </Grid>

      <Grid container spacing={2}>
        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2, height: '100%' }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Reactions
            </Typography>
            <Typography sx={{ mt: 1 }}>Gives most: {topGiven.map((e) => `${e.emoji} ${e.count}`).join('   ') || '–'}</Typography>
            <Typography sx={{ mt: 1 }}>Gets most: {topReceived.map((e) => `${e.emoji} ${e.count}`).join('   ') || '–'}</Typography>
            <Divider sx={{ my: 1.5 }} />
            {stats?.reactedToMost && (
              <Typography>
                Reacts most to <b>{stats.reactedToMost.name}</b> ({stats.reactedToMost.count}×, mostly {stats.reactedToMost.emoji})
              </Typography>
            )}
            {stats?.receivedMostReactionsFrom && (
              <Typography sx={{ mt: 0.5 }}>
                Biggest fan: <b>{stats.receivedMostReactionsFrom.name}</b> ({stats.receivedMostReactionsFrom.count}×, mostly{' '}
                {stats.receivedMostReactionsFrom.emoji})
              </Typography>
            )}
          </Paper>
        </Grid>
        {(partnerName || words.length > 0) && (
          <Grid item xs={12} md={6}>
            <Paper sx={{ p: 2, height: '100%' }}>
              {partnerName && (
                <Typography>
                  Talks most with <b>{partnerName}</b> ({fmtNum(partner!.count)} back-and-forths)
                </Typography>
              )}
              {words.length > 0 && (
                <>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mt: partnerName ? 1.5 : 0 }}>
                    Signature words
                  </Typography>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
                    {words.map((w) => (
                      <Chip key={w.word} label={`${w.word} ×${fmtNum(w.count)}`} />
                    ))}
                  </Box>
                </>
              )}
            </Paper>
          </Grid>
        )}
        {stats?.mostPopularMessage && (
          <Grid item xs={12} md={6}>
            <Paper sx={{ p: 2, height: '100%' }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Most popular message
              </Typography>
              <Typography sx={{ fontStyle: 'italic', my: 1.5, fontSize: '1.1rem' }}>"{stats.mostPopularMessage.text}"</Typography>
              <Typography variant="body2" color="text.secondary">
                {stats.mostPopularMessage.reactionCount} reactions: {stats.mostPopularMessage.reactions.map((r) => r.emoji).join(' ')}
              </Typography>
            </Paper>
          </Grid>
        )}
      </Grid>
    </Box>
  );
};

export default PersonView;

import React from 'react';
import { Avatar, Box, Chip, Paper, Stack, Tooltip, Typography } from '@mui/material';
import { fmtNum } from './format';

/* Building blocks shared by the Wrapped's People and Explore pages: coloured, titled sections. */

/** Section accents: each part of the page gets its own colour so they don't blend together. */
export const ACCENT = {
  glance: '#4776e6',
  awards: '#e0a100',
  reactions: '#e0457b',
  time: '#7b4fe0',
  words: '#1d976c',
  quote: '#ff6a00',
  blurb: '#3a1c71',
  persona: '#8e2de2',
};

export const Section: React.FC<{
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  accent: string;
  children: React.ReactNode;
  testId?: string;
}> = ({ title, subtitle, icon, accent, children, testId }) => (
  <Paper data-testid={testId} elevation={0} sx={{ mb: 3, borderRadius: 3, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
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

export const Stat: React.FC<{ label: string; value: React.ReactNode; icon: React.ReactNode; color: string; hint?: string }> = ({ label, value, icon, color, hint }) => (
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
export const Tiles: React.FC<{ min: number; phoneCols?: number; children: React.ReactNode; sx?: object }> = ({ min, phoneCols = 2, children, sx }) => (
  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: `repeat(${phoneCols}, minmax(0, 1fr))`, sm: `repeat(auto-fill, minmax(${min}px, 1fr))` }, gap: 2, ...sx }}>{children}</Box>
);

export const SubTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography sx={{ fontWeight: 800, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: 1, color: 'text.secondary', mb: 1 }}>{children}</Typography>
);

export const EmojiChips: React.FC<{ items: { emoji: string; count: number }[] }> = ({ items }) =>
  items.length ? (
    <Stack direction="row" flexWrap="wrap" gap={1}>
      {items.map((e) => (
        <Chip key={e.emoji} label={`${e.emoji}  ${fmtNum(e.count)}`} sx={{ fontSize: '1rem', bgcolor: `${ACCENT.reactions}14` }} />
      ))}
    </Stack>
  ) : (
    <Typography color="text.secondary">None yet</Typography>
  );

export const Bars: React.FC<{ values: number[]; labels: (i: number) => string; color: string; title: (i: number, v: number) => string }> = ({ values, labels, color, title }) => {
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

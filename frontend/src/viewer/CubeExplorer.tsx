import React, { useMemo, useState } from 'react';
import { Box, Chip, FormControl, InputLabel, MenuItem, Select, Tooltip, Typography } from '@mui/material';
import { Timeline as ActivityIcon } from '@mui/icons-material';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import type { SnapshotBundle } from '../core/snapshot/types';
import { fmtHour, fmtNum } from './format';
import { fmtMonth, fmtShortMonth } from './insights';
import { ACCENT, Section, SubTitle } from './ui';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOUR_TICKS: Record<number, string> = { 0: '12a', 6: '6a', 12: '12p', 18: '6p' };

/** A short ranked list with proportional bars, e.g. who someone reacts to most. */
const RankedBars: React.FC<{ title: string; rows: { name: string; n: number }[]; color: string }> = ({ title, rows, color }) => {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <Box>
      <SubTitle>{title}</SubTitle>
      {rows.length === 0 && <Typography color="text.secondary">Nobody yet</Typography>}
      {rows.map((r) => (
        <Box key={r.name} sx={{ mb: 1 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
            <Typography sx={{ fontWeight: 600 }} noWrap>
              {r.name}
            </Typography>
            <Typography color="text.secondary">{fmtNum(r.n)}</Typography>
          </Box>
          <Box sx={{ height: 6, borderRadius: 3, bgcolor: `${color}1f` }}>
            <Box sx={{ height: '100%', width: `${(r.n / max) * 100}%`, borderRadius: 3, bgcolor: color }} />
          </Box>
        </Box>
      ))}
    </Box>
  );
};

/** Interactive exploration over the snapshot's pre-aggregated cube: filter by person and month. */
const CubeExplorer: React.FC<{ bundle: SnapshotBundle; initialPerson?: string }> = ({ bundle, initialPerson }) => {
  const { cube, people } = bundle;
  const [person, setPerson] = useState<string>(initialPerson ?? 'all');
  const [month, setMonth] = useState<string>('all');
  const pIndex = person === 'all' ? -1 : people.findIndex((p) => p.id === person);
  const who = pIndex >= 0 ? people[pIndex].name : 'everyone';
  const months = useMemo(() => [...new Set(cube.days.map((d) => d.slice(0, 7)))], [cube.days]);

  const series = useMemo(() => {
    const byKey = new Map<string, number>();
    for (const [p, d, n] of cube.messagesByPersonDay) {
      if (pIndex >= 0 && p !== pIndex) continue;
      const day = cube.days[d];
      if (month !== 'all' && !day.startsWith(month)) continue;
      const key = month === 'all' ? day.slice(0, 7) : day;
      byKey.set(key, (byKey.get(key) ?? 0) + n);
    }
    return [...byKey.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, count]) => ({ key, count }));
  }, [cube, pIndex, month]);
  const total = series.reduce((s, x) => s + x.count, 0);
  const tickLabel = (key: string) => (month === 'all' ? fmtShortMonth(key) : String(Number(key.slice(8))));
  const tooltipLabel = (key: string) =>
    month === 'all' ? fmtMonth(key) : new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

  const heat = useMemo(() => {
    const out = new Array(168).fill(0);
    for (const [pid, arr] of Object.entries(cube.hourWeekday)) {
      if (person !== 'all' && pid !== person) continue;
      arr.forEach((n, k) => (out[k] += n));
    }
    return out;
  }, [cube.hourWeekday, person]);
  const heatMax = Math.max(1, ...heat);

  const reactRows = useMemo(() => {
    if (pIndex < 0) return null;
    const to = new Map<number, number>();
    const from = new Map<number, number>();
    for (const [a, b, n] of cube.reactions) {
      if (a === b) continue;
      if (a === pIndex) to.set(b, (to.get(b) ?? 0) + n);
      if (b === pIndex) from.set(a, (from.get(a) ?? 0) + n);
    }
    const rank = (m: Map<number, number>) =>
      [...m.entries()]
        .sort((x, y) => y[1] - x[1])
        .slice(0, 5)
        .map(([i, n]) => ({ name: people[i]?.name ?? '?', n }));
    return { to: rank(to), from: rank(from) };
  }, [cube.reactions, pIndex, people]);
  const favourites = cube.topEmojiGiven[person] ?? [];

  return (
    <Section
      testId="explore-cube"
      title="Activity"
      subtitle="Pick a person or a month to dig into when the chat was busy"
      icon={<ActivityIcon fontSize="small" />}
      accent={ACCENT.time}
    >
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', mb: 3 }}>
        <FormControl size="small" sx={{ minWidth: 200 }}>
          <InputLabel id="cube-person">Person</InputLabel>
          <Select labelId="cube-person" label="Person" value={person} onChange={(e) => setPerson(e.target.value)}>
            <MenuItem value="all">Everyone</MenuItem>
            {people.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 180 }}>
          <InputLabel id="cube-month">Month</InputLabel>
          <Select labelId="cube-month" label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            <MenuItem value="all">Whole period</MenuItem>
            {months.map((m) => (
              <MenuItem key={m} value={m}>
                {fmtMonth(m)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Chip label={`${fmtNum(total)} messages`} sx={{ fontWeight: 700, bgcolor: `${ACCENT.time}1f`, color: ACCENT.time }} />
      </Box>

      <SubTitle>
        Messages per {month === 'all' ? 'month' : 'day'}
        {month !== 'all' ? ` · ${fmtMonth(month)}` : ''}
      </SubTitle>
      <Box sx={{ height: 240, mb: 3 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={series} margin={{ top: 5, right: 5, bottom: 0, left: -10 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="key" tickFormatter={tickLabel} tick={{ fontSize: 11 }} interval="preserveStartEnd" />
            <YAxis width={44} tick={{ fontSize: 11 }} allowDecimals={false} />
            <ChartTooltip labelFormatter={(k) => tooltipLabel(String(k))} formatter={(v) => [fmtNum(Number(v)), 'Messages']} />
            <Bar dataKey="count" name="Messages" fill={ACCENT.time} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Box>

      <SubTitle>When {who} texts · by weekday and hour</SubTitle>
      <Box sx={{ overflowX: 'auto', mb: reactRows ? 3 : 0 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: '34px repeat(24, minmax(9px, 1fr))', gap: '3px', minWidth: 300 }}>
          <Box />
          {Array.from({ length: 24 }, (_, h) => (
            <Typography key={h} variant="caption" color="text.secondary" sx={{ fontSize: 10, whiteSpace: 'nowrap' }}>
              {HOUR_TICKS[h] ?? ''}
            </Typography>
          ))}
          {DAYS.map((d, wd) => (
            <React.Fragment key={d}>
              <Typography variant="caption" color="text.secondary" sx={{ lineHeight: '18px' }}>
                {d}
              </Typography>
              {Array.from({ length: 24 }, (_, h) => {
                const n = heat[wd * 24 + h];
                return (
                  <Tooltip key={h} title={`${d} ${fmtHour(h)} · ${fmtNum(n)} messages`}>
                    <Box sx={{ height: 18, borderRadius: '3px', bgcolor: `rgba(123,79,224,${n ? 0.12 + 0.88 * (n / heatMax) : 0.05})` }} />
                  </Tooltip>
                );
              })}
            </React.Fragment>
          ))}
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          Whole period, {bundle.meta.timeZone} time. Darker = more messages.
        </Typography>
      </Box>

      {reactRows && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3 }}>
          <RankedBars title={`${who} reacts most to`} rows={reactRows.to} color={ACCENT.reactions} />
          <RankedBars title={`${who} gets most reactions from`} rows={reactRows.from} color={ACCENT.glance} />
          {favourites.length > 0 && (
            <Typography sx={{ gridColumn: '1 / -1' }}>
              Favourite reactions: <span style={{ fontSize: '1.2rem' }}>{favourites.map((e) => `${e.emoji} ${fmtNum(e.count)}`).join('   ')}</span>
            </Typography>
          )}
        </Box>
      )}
    </Section>
  );
};

export default CubeExplorer;

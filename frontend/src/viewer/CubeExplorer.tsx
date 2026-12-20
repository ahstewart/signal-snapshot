import React, { useMemo, useState } from 'react';
import { Box, FormControl, Grid, InputLabel, MenuItem, Paper, Select, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import type { SnapshotBundle } from '../core/snapshot/types';
import { fmtNum } from './format';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Interactive exploration over the snapshot's pre-aggregated cube: filter by person and month. */
const CubeExplorer: React.FC<{ bundle: SnapshotBundle; initialPerson?: string }> = ({ bundle, initialPerson }) => {
  const { cube, people } = bundle;
  const [person, setPerson] = useState<string>(initialPerson ?? 'all');
  const [month, setMonth] = useState<string>('all');
  const pIndex = person === 'all' ? -1 : people.findIndex((p) => p.id === person);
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
    const rank = (m: Map<number, number>) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([i, n]) => ({ name: people[i]?.name ?? '?', n }));
    return { to: rank(to), from: rank(from) };
  }, [cube.reactions, pIndex, people]);

  return (
    <Box data-testid="explore-cube">
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 2 }}>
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
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="cube-month">Month</InputLabel>
          <Select labelId="cube-month" label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            <MenuItem value="all">Whole period</MenuItem>
            {months.map((m) => (
              <MenuItem key={m} value={m}>
                {new Date(`${m}-15T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Typography sx={{ alignSelf: 'center' }} color="text.secondary">
          {fmtNum(total)} messages
        </Typography>
      </Box>

      <Grid container spacing={2}>
        <Grid item xs={12}>
          <Paper sx={{ p: 2, height: 300 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Messages per {month === 'all' ? 'month' : 'day'}
            </Typography>
            <ResponsiveContainer width="100%" height="88%">
              <BarChart data={series}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="key" tick={{ fontSize: 11 }} />
                <YAxis width={40} tick={{ fontSize: 11 }} allowDecimals={false} />
                <ChartTooltip />
                <Bar dataKey="count" name="Messages" fill="#7b4fe0" />
              </BarChart>
            </ResponsiveContainer>
          </Paper>
        </Grid>
        <Grid item xs={12} md={reactRows ? 7 : 12}>
          <Paper sx={{ p: 2, overflowX: 'auto' }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
              When {person === 'all' ? 'everyone' : people[pIndex]?.name} texts (whole period, {bundle.meta.timeZone})
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: '30px repeat(24, minmax(8px, 1fr))', gap: '2px', minWidth: 280 }}>
              <Box />
              {Array.from({ length: 24 }, (_, h) => (
                <Typography key={h} variant="caption" sx={{ textAlign: 'center', fontSize: 9 }}>
                  {h % 3 === 0 ? h : ''}
                </Typography>
              ))}
              {DAYS.map((d, wd) => (
                <React.Fragment key={d}>
                  <Typography variant="caption">{d}</Typography>
                  {Array.from({ length: 24 }, (_, h) => {
                    const n = heat[wd * 24 + h];
                    return (
                      <Tooltip key={h} title={`${d} ${h}:00 · ${n} messages`}>
                        <Box sx={{ height: 16, borderRadius: '2px', bgcolor: `rgba(123,79,224,${n ? 0.12 + 0.88 * (n / heatMax) : 0.04})` }} />
                      </Tooltip>
                    );
                  })}
                </React.Fragment>
              ))}
            </Box>
          </Paper>
        </Grid>
        {reactRows && (
          <Grid item xs={12} md={5}>
            <Paper sx={{ p: 2 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Reactions (whole period)
              </Typography>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Reacts most to</TableCell>
                    <TableCell>Gets most reactions from</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {Array.from({ length: Math.max(reactRows.to.length, reactRows.from.length) }, (_, k) => (
                    <TableRow key={k}>
                      <TableCell>{reactRows.to[k] ? `${reactRows.to[k].name} (${reactRows.to[k].n})` : ''}</TableCell>
                      <TableCell>{reactRows.from[k] ? `${reactRows.from[k].name} (${reactRows.from[k].n})` : ''}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Typography variant="body2" sx={{ mt: 1.5 }}>
                Favourite reactions: {(cube.topEmojiGiven[person] ?? []).map((e) => `${e.emoji}×${e.count}`).join('  ') || '–'}
              </Typography>
            </Paper>
          </Grid>
        )}
      </Grid>
    </Box>
  );
};

export default CubeExplorer;

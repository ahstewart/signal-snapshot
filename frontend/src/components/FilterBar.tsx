import React from 'react';
import { Box, FormControl, InputLabel, MenuItem, Select, TextField, Typography } from '@mui/material';
import type { Period } from '../utils/period';

interface FilterBarProps {
  period: Period;
  onPeriodChange: (p: Period) => void;
  years: number[];
  timeZone: string;
}

/** Period picker shared by every analytics page. All stats respect the chosen range and time zone. */
const FilterBar: React.FC<FilterBarProps> = ({ period, onPeriodChange, years, timeZone }) => {
  const value = period.kind === 'year' ? String(period.year) : period.kind;
  return (
    <Box
      data-testid="filter-bar"
      sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, mb: 2, px: { xs: 1, md: 3 }, pt: 1 }}
    >
      <FormControl size="small" sx={{ minWidth: 160 }}>
        <InputLabel id="period-label">Period</InputLabel>
        <Select
          labelId="period-label"
          label="Period"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'all') onPeriodChange({ kind: 'all' });
            else if (v === 'custom') onPeriodChange({ kind: 'custom', start: null, end: null });
            else onPeriodChange({ kind: 'year', year: Number(v) });
          }}
        >
          <MenuItem value="all">All time</MenuItem>
          {years.map((y) => (
            <MenuItem key={y} value={String(y)}>
              {y}
            </MenuItem>
          ))}
          <MenuItem value="custom">Custom range…</MenuItem>
        </Select>
      </FormControl>
      {period.kind === 'custom' && (
        <>
          <TextField
            size="small"
            type="date"
            label="From"
            value={period.start ?? ''}
            onChange={(e) => onPeriodChange({ ...period, start: e.target.value || null })}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            size="small"
            type="date"
            label="To"
            value={period.end ?? ''}
            onChange={(e) => onPeriodChange({ ...period, end: e.target.value || null })}
            InputLabelProps={{ shrink: true }}
          />
        </>
      )}
      <Typography variant="caption" color="text.secondary">
        Times shown in {timeZone}
      </Typography>
    </Box>
  );
};

export default FilterBar;

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  CircularProgress,
  Grid,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Conversation, DirectChatStats, Filters } from '../core/types';
import { getAnalyticsClient } from '../worker/client';
import { PageHeader } from './PageHeader';

interface OneOnOnesPageProps {
  conversations: Conversation[];
  filters: Filters;
  /** Bumped when a new data source is loaded. */
  dataVersion: number;
  selectedConversationId: string | null;
  onConversationSelect: (conversationId: string | null) => void;
}

const formatHour = (h: number) => `${((h + 11) % 12) + 1} ${h >= 12 ? 'PM' : 'AM'}`;

const OneOnOnesPage: React.FC<OneOnOnesPageProps> = ({ conversations, filters, dataVersion, selectedConversationId, onConversationSelect }) => {
  const [stats, setStats] = useState<DirectChatStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedConversationId) {
      setStats(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const client = await getAnalyticsClient();
        const s = await client.directChatStats(selectedConversationId, filters);
        if (!cancelled) setStats(s);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedConversationId, filters, dataVersion]);

  const renderKpiCard = (title: string, value: string | number) => (
    <Grid item xs={12} sm={6} md={3}>
      <Paper sx={{ p: { xs: 1.5, md: 2 }, textAlign: 'center', background: 'linear-gradient(135deg, #f4f7fa 70%, #e3ecf7 100%)', boxShadow: 3, borderRadius: 3, border: '1px solid #d6e0ef' }}>
        <Typography variant="h4" component="div" sx={{ fontSize: { xs: '1.75rem', md: '2.125rem' } }}>
          {value}
        </Typography>
        <Typography variant="body1" color="text.secondary" sx={{ fontSize: { xs: '0.875rem', md: '1rem' } }}>
          {title}
        </Typography>
      </Paper>
    </Grid>
  );

  const chartData = stats?.participants.map((p) => ({ name: p.name, Messages: p.messagesSent, Reactions: p.reactionsSent })) ?? [];

  return (
    <Box sx={{ p: { xs: 1, md: 3 } }}>
      <PageHeader title="1:1 Conversations" subtitle="Select a one-on-one conversation to compare both sides.">
        <Autocomplete
          size="medium"
          sx={{ width: '100%', maxWidth: { xs: '100%', md: 900 }, mt: { xs: 1, md: 0 } }}
          options={conversations.map((c) => c.id)}
          getOptionLabel={(id) => conversations.find((c) => c.id === id)?.name || id}
          value={selectedConversationId}
          onChange={(_event, value) => onConversationSelect(value)}
          renderInput={(params) => <TextField {...params} label="Select Conversation" variant="outlined" size="medium" />}
          isOptionEqualToValue={(option, value) => option === value}
        />
      </PageHeader>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {loading && !stats && (
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 200 }}>
          <CircularProgress />
        </Box>
      )}

      {selectedConversationId && stats && (
        <>
          <Grid container spacing={3} sx={{ mb: 4 }}>
            {renderKpiCard('Total Messages', stats.totalMessages.toLocaleString())}
            {renderKpiCard('Average Messages per Day', stats.avgMessagesPerDay)}
            {renderKpiCard('Most Active Day', stats.mostActiveDay ?? '–')}
            {renderKpiCard('Most Active Hour', stats.mostActiveHour != null ? formatHour(stats.mostActiveHour) : '–')}
          </Grid>

          <Paper sx={{ p: { xs: 2, md: 3 }, mt: 2 }}>
            <Typography variant="h6" gutterBottom>
              Who carries the conversation?
            </Typography>
            <Box sx={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: 24, right: 24 }}>
                  <XAxis type="number" allowDecimals={false} />
                  <YAxis type="category" dataKey="name" width={140} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="Messages" fill="#1976d2" />
                  <Bar dataKey="Reactions" fill="#90caf9" />
                </BarChart>
              </ResponsiveContainer>
            </Box>
            <TableContainer sx={{ mt: 2 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 'bold' }}>Person</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 'bold' }}>
                      Messages
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 'bold' }}>
                      Reactions given
                    </TableCell>
                    <TableCell sx={{ fontWeight: 'bold' }}>Favourite reaction</TableCell>
                    <TableCell sx={{ fontWeight: 'bold' }}>Reactions used</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {stats.participants.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>{p.name}</TableCell>
                      <TableCell align="right">{p.messagesSent.toLocaleString()}</TableCell>
                      <TableCell align="right">{p.reactionsSent.toLocaleString()}</TableCell>
                      <TableCell sx={{ fontSize: '1.2rem' }}>{p.topReaction ? `${p.topReaction.emoji} ×${p.topReaction.count}` : '–'}</TableCell>
                      <TableCell sx={{ fontSize: '1.1rem' }}>{p.uniqueReactions.join(' ') || '–'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </>
      )}
    </Box>
  );
};

export default OneOnOnesPage;

import React from 'react';
import { useLocation } from 'react-router-dom';
import {
  Alert,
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
  Typography,
  Chip,
  Tooltip as MuiTooltip,
  Divider,
  useTheme,
  useMediaQuery,
} from '@mui/material';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Autocomplete, TextField } from '@mui/material';
import { AutoAwesome as AutoAwesomeIcon } from '@mui/icons-material';

import type { AnalyticsData, Award, Conversation, EmotionUserData } from '../core/types';

// --- Internal Components ---

interface PageHeaderProps {
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}

const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, children }) => (
  <Box sx={{ mb: 4 }}>
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, justifyContent: 'space-between', alignItems: { xs: 'flex-start', md: 'flex-start' }, gap: 2 }}>
      <Box>
        <Typography variant="h4" component="h1" fontWeight="700" color="text.primary" gutterBottom>
          {title}
        </Typography>
        <Typography variant="body1" color="text.secondary">
          {subtitle}
        </Typography>
      </Box>
      <Box sx={{ width: { xs: '100%', md: 'auto' }, minWidth: 300 }}>
        {children}
      </Box>
    </Box>
    <Divider sx={{ mt: 3 }} />
  </Box>
);

// --- Dashboard Component ---

interface DashboardProps {
  data: AnalyticsData | null;
  loading: boolean;
  error: string | null;
  /** Conversations offered in the picker (group chats). */
  conversations: Conversation[];
  selectedConversationIds: string[];
  onConversationSelect: (ids: string[]) => void;
  /** Overrides for embedding (e.g. the snapshot viewer). */
  title?: string;
  subtitle?: string;
  hideConversationPicker?: boolean;
}

const Dashboard: React.FC<DashboardProps> = ({ 
  data, 
  loading, 
  error, 
  conversations,
  selectedConversationIds,
  onConversationSelect,
  title,
  subtitle,
  hideConversationPicker,
}: DashboardProps) => {
  const location = useLocation();
  const isSnapshotMode = location.pathname.startsWith('/s/');
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const tickFontSize = isMobile ? 10 : 12;
  const chartMargin = isMobile 
    ? { top: 5, right: 5, bottom: 20, left: -20 }
    : { top: 5, right: 20, bottom: 0, left: 0 };

  const handleConversationChange = (event: any, value: string | null) => {
    onConversationSelect(value ? [value] : []);
  };

  function formatHour(hour: number): string {
    return `${hour}:00`;
  }

  const analyticsData = data;

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  if (!analyticsData) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="info">No data available. Please upload a Signal database to get started.</Alert>
      </Box>
    );
  }

  function renderConversationSummary() {
    if (selectedConversationIds.length !== 1) {
      return null;
    }
    
    const conversationId = selectedConversationIds[0];
    const conversation = analyticsData?.all_conversations.find((c: Conversation) => c.id === conversationId);

    if (!conversation?.summary) {
      return null;
    }

    return (
      <Paper 
        elevation={0}
        sx={{ 
          p: { xs: 2, sm: 3 }, 
          mt: 3, 
          border: '1px solid', 
          borderColor: 'primary.main', 
          backgroundColor: 'rgba(25, 118, 210, 0.04)',
          borderRadius: 2,
          position: 'relative',
          overflow: 'hidden'
        }}
      >
        <Box sx={{ 
            position: 'absolute', 
            top: -20, 
            right: -20, 
            opacity: 0.1, 
            transform: 'rotate(15deg)' 
        }}>
            <AutoAwesomeIcon sx={{ fontSize: 100, color: 'primary.main' }} />
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
            <AutoAwesomeIcon color="primary" />
            <Typography variant="h6" color="primary.main" sx={{ fontWeight: 700 }}>
                AI Conversation Summary
            </Typography>
            <Chip label="BETA" size="small" color="primary" variant="outlined" sx={{ height: 20, fontSize: '0.65rem' }} />
        </Box>
        
        <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, color: 'text.primary', fontSize: { xs: '0.9rem', sm: '1rem' } }}>
          {conversation.summary}
        </Typography>
        
        <Typography variant="caption" sx={{ display: 'block', mt: 2, color: 'text.secondary', fontStyle: 'italic' }}>
          Included with this snapshot.
        </Typography>
      </Paper>
    );
  }

  function renderKpiCard(title: string, value: string | number) {
    return (
      <Grid item xs={12} sm={4}>
        <Paper sx={{ p: { xs: 1.5, md: 2 }, textAlign: 'center', background: 'linear-gradient(135deg, #f4f7fa 70%, #e3ecf7 100%)', boxShadow: 3, borderRadius: 3, border: '1px solid #d6e0ef' }}>
          <Typography variant="h4" component="div" sx={{ fontSize: { xs: '1.75rem', md: '2.125rem' } }}>{value}</Typography>
          <Typography variant="body1" color="text.secondary" sx={{ fontSize: { xs: '0.875rem', md: '1rem' } }}>{title}</Typography>
        </Paper>
      </Grid>
    );
  }

  function renderKpiSummary() {
    let totalMembers = 0;
    if (selectedConversationIds.length === 1) {
      const selectedConvo = analyticsData?.all_conversations.find((c: Conversation) => c.id === selectedConversationIds[0]);
      totalMembers = selectedConvo?.memberCount || 0;
    } else {
      totalMembers = analyticsData?.kpis.total_members || 0;
    }

    return (
      <Grid container spacing={3} sx={{ mb: 4, mt: 1 }}>
        {renderKpiCard('Total Messages', analyticsData?.kpis.total_messages ?? '...')}
        {renderKpiCard('Total Members', totalMembers)}
        {renderKpiCard('Avg Messages / Day', analyticsData?.kpis.avg_messages_per_day ?? '...')}
      </Grid>
    );
  }

  function renderDailyChart() {
    return (
      <Paper sx={{ p: { xs: 2, sm: 5 }, height: { xs: 300, md: 400 }, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Typography variant="h6" gutterBottom sx={{ fontSize: { xs: '1rem', md: '1.25rem' } }}>Daily Message Activity</Typography>
        <Box sx={{ flexGrow: 1, minHeight: 0, width: '100%' }}>
        {analyticsData?.message_counts?.by_day ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={Object.entries(analyticsData.message_counts.by_day)} margin={chartMargin}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis 
                dataKey="0" 
                angle={-45}
                textAnchor="end"
                height={60}
                tick={{ fontSize: tickFontSize }}
              />
              <YAxis width={40} tick={{ fontSize: tickFontSize }} />
              <Tooltip />
              <Line type="monotone" dataKey="1" stroke="#8884d8" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        ) : <Typography variant="body2" color="text.secondary">No data</Typography>}
        </Box>
      </Paper>
    );
  }

  function renderHourlyChart() {
    // Engine output is bucketed in the viewer's time zone (meta.hourBuckets === 'local').
    // The legacy static snapshot stored UTC hours and was displayed in Pacific time (UTC-7).
    const isLocal = analyticsData?.meta?.hourBuckets === 'local';
    const zoneLabel = isLocal ? analyticsData?.meta?.timeZone ?? '' : 'Pacific Time';
    const hourly: { hour: number; count: number }[] = [];
    const byHour = analyticsData?.message_counts?.by_hour;
    if (byHour) {
      for (let h = 0; h < 24; h++) {
        const key = (isLocal ? h : (h + 7) % 24).toString().padStart(2, '0');
        hourly.push({ hour: h, count: byHour[key] || 0 });
      }
    }
    const pacificData = hourly;

    return (
      <Paper sx={{ p: { xs: 2, sm: 5 }, height: { xs: 300, md: 400 }, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Typography variant="h6" gutterBottom sx={{ fontSize: { xs: '1rem', md: '1.25rem' } }}>Messages by Hour of Day ({zoneLabel})</Typography>
        <Box sx={{ flexGrow: 1, minHeight: 0, width: '100%' }}>
        {pacificData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={pacificData} margin={chartMargin}>
              <XAxis 
                dataKey="hour" 
                tickFormatter={(v) => formatHour(parseInt(v as string, 10))} 
                type="number"
                domain={[0, 23]}
                tickCount={12}
                tick={{ fontSize: tickFontSize }}
              />
              <YAxis width={40} tick={{ fontSize: tickFontSize }} />
              <Tooltip labelFormatter={(v) => formatHour(v)} />
              <Line type="monotone" dataKey="count" stroke="#8884d8" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        ) : <Typography variant="body2" color="text.secondary">No data</Typography>}
        </Box>
      </Paper>
    );
  }

  function renderReactionAnalytics() {
    return (
      <Grid container spacing={3} sx={{ mt: 2 }}>
        <Grid item xs={12} md={4}>
          <Paper sx={{ p: 2, height: '100%', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <Typography variant="h4" component="div">{analyticsData?.reactions.total_reactions ?? '...'}</Typography>
            <Typography variant="body1" color="text.secondary">Total Reactions</Typography>
          </Paper>
        </Grid>
        <Grid item xs={12} md={8}>
          <Paper sx={{ p: 2, overflowX: 'auto' }}>
            <Typography variant="h6" gutterBottom sx={{ fontSize: { xs: '1rem', md: '1.25rem' } }}>Top 10 Emojis</Typography>
            {analyticsData?.reactions?.top_emojis && analyticsData.reactions.top_emojis.length > 0 ? (
              <TableContainer>
                <Table size="small" sx={{ minWidth: { xs: 200, md: 300 } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 'bold', fontSize: { xs: '0.75rem', md: '0.875rem' } }}>Emoji</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 'bold', fontSize: { xs: '0.75rem', md: '0.875rem' } }}>Count</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {analyticsData.reactions.top_emojis.map((reaction: { emoji: string; count: number }) => (
                      <TableRow key={reaction.emoji}>
                        <TableCell component="th" scope="row" sx={{ fontSize: { xs: '1rem', md: '1.2rem' } }}>{reaction.emoji}</TableCell>
                        <TableCell align="right" sx={{ fontSize: { xs: '0.75rem', md: '0.875rem' } }}>{reaction.count}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            ) : <Typography variant="body2" color="text.secondary">No data</Typography>}
          </Paper>
        </Grid>
      </Grid>
    );
  }

  function renderAwardCard(title: string, award: Award, suffix: string = "", tooltip: string = "", perDayRate?: number) {
    return (
      <Grid item xs={12} sm={4} key={title}>
        <Paper sx={{ p: { xs: 1.5, md: 2 }, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', boxSizing: 'border-box' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', mb: 1 }}>
            <MuiTooltip title={tooltip} arrow placement="top" disableHoverListener={isMobile}>
              <Typography 
                  variant="h6" 
                  component="div" 
                  sx={{ 
                      textAlign: 'center', 
                      fontSize: '1.0rem',
                      textDecoration: 'underline dotted',
                      textDecorationColor: 'text.secondary',
                      cursor: isMobile ? 'default' : 'help',
                      width: 'fit-content',
                      fontWeight: 800,
                      color: 'text.secondary'
                  }}
              >
                  {title}
              </Typography>
            </MuiTooltip>
            {isMobile && tooltip && (
              <Typography 
                variant="caption" 
                sx={{ 
                  textAlign: 'center', 
                  color: 'text.secondary',
                  fontSize: '0.7rem',
                  mt: 0.5,
                  px: 1,
                  maxWidth: '100%',
                  lineHeight: 1.2
                }}
              >
                {tooltip}
              </Typography>
            )}
          </Box>
          {award.winner ? (
            <>
              <Typography 
                variant="h4" 
                component="div" 
                sx={{ 
                  fontWeight: 800, 
                  fontSize: { xs: '1.3rem', md: '1.5rem' },
                  overflowWrap: 'break-word', 
                  my: 0.5, 
                  maxWidth: '100%', 
                  textAlign: 'center',
                  color: 'primary.main'
                }}
              >
                {award.winner}
              </Typography>
              <Typography variant="h6" component="div" sx={{ fontWeight: 'medium', color: 'text.secondary', fontSize: '1rem' }}>
                {award.count.toLocaleString()}{suffix && <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: suffix.startsWith('%') ? 0 : 0.5 }}>{suffix}</Typography>}
              </Typography>
              {perDayRate !== undefined && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, fontSize: '0.875rem' }}>
                  ({perDayRate.toFixed(1)} per day)
                </Typography>
              )}
            </>
          ) : (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              No data
            </Typography>
          )}
        </Paper>
      </Grid>
    );
  }

  function renderAwards() {
    if (!analyticsData?.awards) return null;

    const totalDays = analyticsData?.message_counts?.by_day
      ? Math.max(1, Object.keys(analyticsData.message_counts.by_day).length)
      : 1;

    const awardsWithPerDayRate = new Set([
      'most_messages_sent',
      'most_reactions_given', 
      'most_reactions_received',
      'most_mentions_made',
      'most_mentioned',
      'most_media_sent'
    ]);

    const legacyAwardTitles: Record<string, string> = {
      most_messages_sent: "Most Messages Sent",
      most_reactions_given: "Most Reactions Given",
      most_reactions_received: "Most Reactions Received",
      most_mentioned: "Most Mentioned",
      most_mentions_made: "Most Mentions Made",
      most_media_sent: "Most Media Sent",
      most_night_owl: "Night Bird",
      most_early_bird: "Early Owl",
      longest_avg_message: "The Rambler",
      hottest_newbie: "Newb of the Year",
      lurker: "The Lurker",
      most_unique_emojis: "The Fuzz",
      quiet_guy: "Gregorian Monk",
      emotion_freak: "Stuff It Down, James Brown",
      gayest: "Gayest",
      putting_from_the_rough: "Putting From the Rough",
    };

    const legacyAwardSuffixes: Record<string, string> = {
        most_messages_sent: "messages",
        most_reactions_given: "reactions",
        most_reactions_received: "received",
        most_mentioned: "mentions",
        most_mentions_made: "mentions",
        most_media_sent: "images, videos, and GIFs sent",
        most_night_owl: "%", 
        most_early_bird: "%", 
        longest_avg_message: "chars/msg",
        hottest_newbie: "messages/day since joining",
        lurker: "reacts/msg",
        most_unique_emojis: "folder emojis sent",
        quiet_guy: "messages",
        emotion_freak: "reaction",
        gayest: "messages containing 'happy'",
        putting_from_the_rough: "messages containing 'balls'",
    };

    const legacyAwardTooltips: Record<string, string> = {
      most_messages_sent: "Total count of messages sent.",
      most_reactions_given: "Total count of reaction emojis added to others' messages.",
      most_reactions_received: "Total count of reaction emojis received on their messages.",
      most_mentioned: "Total times tagged/mentioned by others.",
      most_mentions_made: "Total times they tagged/mentioned others.",
      most_media_sent: "Total count of images, videos, or files sent.",
      most_night_owl: "Percentage of their messages sent between 12 AM and 5 AM (Pacific).",
      most_early_bird: "Percentage of their messages sent between 5 AM and 9 AM (Pacific).",
      longest_avg_message: "Highest average character count per message.",
      hottest_newbie: "Highest message rate by a user who joined in 2025.",
      lurker: "Highest ratio of reactions given to messages sent.",
      most_unique_emojis: "Highest number of folder emojis used in reactions.",
      quiet_guy: "Least number of messages sent (but not zero).",
      emotion_freak: "Least number of reactions given (requires at least one message sent).",
      gayest: "Most messages containing the word 'happy'.",
      putting_from_the_rough: "Most messages containing the word 'balls'.",
    };

    return (
      <Box sx={{ mt: 4 }}>
         <Typography variant="h4" sx={{ 
            fontWeight: 'bold', 
            borderLeft: '6px solid #1976d2', 
            pl: 2, 
            mb: 2, 
            color: '#222', 
            background: 'linear-gradient(90deg, #f4f7fa 0%, #e3ecf7 100%)', 
            borderRadius: 2, 
            boxShadow: 1,
            fontSize: { xs: '1.5rem', md: '2.125rem' }
         }}>
            Awards
         </Typography>
        <Grid container spacing={3}>
          {Object.entries(analyticsData.awards).map(([key, award]) => {
            const awardData = award as Award;
            const perDayRate = awardsWithPerDayRate.has(key) && totalDays > 0
              ? awardData.count / totalDays
              : undefined;
            
            // Engine awards carry their own title/suffix/description; the maps cover the legacy snapshot.
            return renderAwardCard(
              awardData.title ?? legacyAwardTitles[key] ?? key,
              awardData,
              awardData.suffix ?? legacyAwardSuffixes[key] ?? "",
              awardData.description ?? legacyAwardTooltips[key] ?? "",
              perDayRate
            );
          })}
        </Grid>
      </Box>
    );
  }

  function EmotionRankings({ title, subtitle, data, scoreLabel, totalReactsLabel, showAdjustedRate }: {
    title: string;
    subtitle?: string;
    data: EmotionUserData[];
    scoreLabel: string;
    totalReactsLabel: string;
    showAdjustedRate?: boolean;
  }) {
    if (!data || data.length === 0) {
      return null;
    }

    return (
      <Box sx={{ mt: 4 }}>
        <Typography variant="h5" gutterBottom sx={{ fontSize: { xs: '1.25rem', md: '1.5rem' } }}>{title}</Typography>
        <Typography variant="subtitle2" color="text.secondary">{subtitle}</Typography>
        <Paper sx={{ p: 0, overflow: 'hidden' }}>
          <TableContainer sx={{ maxHeight: { xs: 400, md: 'none' }, overflowX: 'auto' }}>
            <Table stickyHeader size="small" sx={{ minWidth: { xs: 400, md: 650 } }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 'bold', fontSize: { xs: '0.75rem', md: '0.875rem' }, whiteSpace: 'nowrap' }}>User</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 'bold', fontSize: { xs: '0.75rem', md: '0.875rem' }, whiteSpace: 'nowrap' }}>{totalReactsLabel}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 'bold', fontSize: { xs: '0.75rem', md: '0.875rem' }, whiteSpace: 'nowrap' }}>Raw Rate</TableCell>
                  {showAdjustedRate && <TableCell align="right" sx={{ fontWeight: 'bold', fontSize: { xs: '0.75rem', md: '0.875rem' }, whiteSpace: 'nowrap' }}>Adjusted Rate</TableCell>}
                  <TableCell align="right" sx={{ fontWeight: 'bold', fontSize: { xs: '0.75rem', md: '0.875rem' }, whiteSpace: 'nowrap' }}>{scoreLabel}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.slice(0, 50).map((user: EmotionUserData) => (
                  <TableRow key={user.name}>
                    <TableCell component="th" scope="row" sx={{ fontSize: { xs: '0.75rem', md: '0.875rem' } }}>{user.name}</TableCell>
                    <TableCell align="right" sx={{ fontSize: { xs: '0.75rem', md: '0.875rem' } }}>{user.totalReacts}</TableCell>
                    <TableCell align="right" sx={{ fontSize: { xs: '0.75rem', md: '0.875rem' } }}>{(showAdjustedRate ? (user.rawRate ?? 0) : user.rate).toFixed(3)}</TableCell>
                    {showAdjustedRate && <TableCell align="right" sx={{ fontSize: { xs: '0.75rem', md: '0.875rem' } }}>{user.rate.toFixed(3)}</TableCell>}
                    <TableCell align="right" sx={{ fontSize: { xs: '0.75rem', md: '0.875rem' } }}>{user.score.toFixed(3)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      </Box>
    );
  }

  return (
    <Box sx={{ p: { xs: 2, md: 4 }, overflowX: 'hidden', width: '100%', boxSizing: 'border-box' }}>
      <PageHeader 
        title={title ?? (isSnapshotMode ? "🍆 Absolute Units 🍆 Year in Review" : "Group Chat Analytics")}
        subtitle={subtitle ?? (isSnapshotMode ? "" : "Showing all conversations. Pick a group chat to focus on it.")}
      >
        {!isSnapshotMode && !hideConversationPicker && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%', mt: { xs: 1, md: 2 } }}>
            <Autocomplete
              fullWidth
              options={conversations.map((convo: Conversation) => convo.id)}
              getOptionLabel={(id) => {
                const conversation = conversations.find((c: Conversation) => c.id === id);
                return conversation ? `${conversation.name} (${(conversation.messageCount ?? 0).toLocaleString()})` : id;
              }}
              value={selectedConversationIds[0] || null}
              onChange={handleConversationChange}
              renderInput={(params) => (
                <TextField 
                  {...params} 
                  label="Select Group Chat" 
                  variant="outlined" 
                  size="small"
                  sx={{ fontSize: { xs: '0.875rem', md: '1rem' } }}
                />
              )}
              isOptionEqualToValue={(option, value) => option === value}
            />
          </Box>
        )}
      </PageHeader>

      {renderConversationSummary()}

      {renderKpiSummary()}
      <Grid container spacing={3} sx={{ mt: 2 }}>
        <Grid item xs={12}>
          {renderDailyChart()}
        </Grid>
        <Grid item xs={12} sx={{ mb: 2 }}>
           {renderHourlyChart()}
        </Grid>

        <Grid item xs={12} sx={{ mb: 2 }}>
          {renderReactionAnalytics()}
        </Grid>
        
        <Grid item xs={12}>
          {renderAwards()}
        </Grid>


        {analyticsData && (
            <>
                <Grid item xs={12} md={6} lg={4}>
                <EmotionRankings
                    title="😂 Who is the Funniest? 😂"
                    subtitle="Laugh reactions received per message sent. Only counts messages with at least 1 laugh."
                    data={analyticsData.funniestUsers}
                    scoreLabel="Humor Score"
                    totalReactsLabel="Total Laugh Reacts"
                    showAdjustedRate
                />
                </Grid>
                <Grid item xs={12} md={6} lg={4}>
                <EmotionRankings
                    title="❤️ Who is the Most Loved? ❤️"
                    subtitle="Hearts received per message sent."
                    data={analyticsData.mostLovedUsers}
                    scoreLabel="Love Score"
                    totalReactsLabel="Total Love Reacts"
                />
                </Grid>
                <Grid item xs={12} md={6} lg={4}>
                <EmotionRankings
                    title="😮 Who is the Most Shocking? 😮"
                    subtitle="Shock reactions received per message sent."
                    data={analyticsData.mostShockingUsers}
                    scoreLabel="Shock Score"
                    totalReactsLabel="Total Shock Reacts"
                />
                </Grid>
                <Grid item xs={12} md={6} lg={4}>
                <EmotionRankings
                    title="👎 Who is the Most Disliked? 👎"
                    subtitle="Downvotes received per message sent."
                    data={analyticsData.mostDislikedUsers}
                    scoreLabel="Dislike Score"
                    totalReactsLabel="Total Dislikes"
                />
                </Grid>
                <Grid item xs={12} md={6} lg={4}>
                <EmotionRankings
                    title="😩 Who is Just Kinda Begging for It? 😩"
                    subtitle="Eggplants recieved per message sent."
                    data={analyticsData.mostThirstyUsers}
                    scoreLabel="Thirst Score"
                    totalReactsLabel="Total Eggplants"
                />
                </Grid>
                <Grid item xs={12} md={6} lg={4}>
                <EmotionRankings
                    title="🍆 Who is the Most Randy? 🍆"
                    subtitle="Eggplants given."
                    data={analyticsData.mostRandyUsers}
                    scoreLabel="Randy Score"
                    totalReactsLabel="Total Eggplants"
                />
                </Grid>
            </>
        )}
      </Grid>
    </Box>
  );
};

export default Dashboard;
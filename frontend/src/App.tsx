import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation, useParams } from 'react-router-dom';
import ProgressDialog from './components/ProgressDialog';
import Dashboard from './components/Dashboard';
import IndividualStats from './components/IndividualStats';
import SummaryPage from './components/SummaryPage';
import OneOnOnesPage from './components/OneOnOnesPage';
import FilterBar from './components/FilterBar';
import AppLayout from './components/layout/AppLayout';
import ImportPanel from './components/ImportPanel';
import MergeDialog from './components/MergeDialog';
import SourcesDialog from './components/SourcesDialog';
import type { MergeCandidate } from './core/merge';
import './App.css';
import type { AnalyticsData, Conversation, Filters, IndividualStatsData, SourceInfo, User } from './core/types';
import { defaultTimeZone } from './core/time';
import { type Period, periodLabel, periodRange, yearsBetween } from './utils/period';
import { pickSource } from './utils/pickSource';
import { getAnalyticsClient, progressProxy } from './worker/client';

/** Wrapped creation is local-only: in the public build this is null and the builder's code isn't emitted at all. */
const SnapshotBuilder = __WRAPPED_BUILDER__ ? React.lazy(() => import('./components/SnapshotBuilder')) : null;

const HARDCODED_SNAPSHOT_ID = '953c51df-299b-482d-a417-063640626354';

const SnapshotRoute: React.FC<{ error: string | null; loading: boolean; analyticsData: AnalyticsData | null }> = ({
  error,
  loading,
  analyticsData,
}) => {
  const { snapshotId } = useParams();
  const basePath = snapshotId ? `/s/${snapshotId}` : '/s';
  return (
    <AppLayout
      hasData
      currentDbName="Shared Snapshot"
      onOpenSources={() => {}}
      error={error}
      loading={loading}
      showWelcome={false}
      onCloseWelcome={() => {}}
      basePath={basePath}
    />
  );
};

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Run an async loader whenever deps change, ignoring results from superseded runs. */
function useLatest() {
  const counter = useRef(0);
  return useCallback(() => {
    const id = ++counter.current;
    return () => id === counter.current;
  }, []);
}

function App() {
  const timeZone = useMemo(defaultTimeZone, []);
  const navigate = useNavigate();
  const location = useLocation();
  const isSnapshotMode = location.pathname.startsWith('/s/');

  const [hasData, setHasData] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [currentDbName, setCurrentDbName] = useState('No data loaded');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showWelcome, setShowWelcome] = useState(true);

  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState('');
  const [showProgress, setShowProgress] = useState(false);

  const [period, setPeriod] = useState<Period>({ kind: 'all' });
  const [years, setYears] = useState<number[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [summaryData, setSummaryData] = useState<AnalyticsData | null>(null);
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [selectedConversationIds, setSelectedConversationIds] = useState<string[]>([]);
  const [selectedUser, setSelectedUser] = useState<string>('');
  const [statsData, setStatsData] = useState<IndividualStatsData | null>(null);
  const [selectedDirectId, setSelectedDirectId] = useState<string | null>(null);
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [merge, setMerge] = useState<{ autoMerged: MergeCandidate[]; suggestions: MergeCandidate[] } | null>(null);

  // Legacy static snapshot (Phase 3 replaces this with encrypted snapshot bundles).
  const [staticIndividualStats, setStaticIndividualStats] = useState<Record<string, IndividualStatsData> | null>(null);

  const filters: Filters = useMemo(() => ({ timeZone, ...periodRange(period, timeZone) }), [period, timeZone]);

  const filteredUsersForIndividualStats = useMemo(() => {
    if (!isSnapshotMode) return users;
    const keys = new Set(Object.keys(staticIndividualStats || {}));
    if (keys.size === 0) return users;
    return users.filter((u) => keys.has(u.id) || (!!u.fromId && keys.has(u.fromId)));
  }, [isSnapshotMode, users, staticIndividualStats]);

  // Snapshot mode initialisation.
  useEffect(() => {
    if (!isSnapshotMode || staticIndividualStats) return;
    let cancelled = false;
    // Loaded on demand so the legacy 2025 data isn't part of the main bundle.
    import('./utils/staticSnapshot').then(({ STATIC_SNAPSHOT }) => {
      if (cancelled || !STATIC_SNAPSHOT) return;
      setAnalyticsData(STATIC_SNAPSHOT.analytics);
      setSummaryData(STATIC_SNAPSHOT.analytics);
      setUsers(STATIC_SNAPSHOT.users);
      setStaticIndividualStats(STATIC_SNAPSHOT.individualStats || {});
      setShowWelcome(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isSnapshotMode, staticIndividualStats]);

  useEffect(() => {
    if (!isSnapshotMode && (location.pathname === '/' || location.pathname === '/app' || location.pathname === '/app/')) {
      setShowWelcome(true);
    }
  }, [location.pathname, isSnapshotMode]);

  const refreshAfterDataChange = async () => {
    const client = await getAnalyticsClient();
    const [range, srcs] = await Promise.all([client.dataRange(), client.sources()]);
    setYears(yearsBetween(range.minSentAt, range.maxSentAt, timeZone));
    setSources(srcs);
    setCurrentDbName(srcs.length === 1 ? srcs[0].label : `${srcs.length} sources`);
    setHasData(srcs.length > 0);
    setDataVersion((v) => v + 1);
  };

  /** Import dropped/picked files as a new source (the first import replaces nothing). */
  const importFiles = async (files: File[], folderName?: string) => {
    setError(null);
    setSourcesOpen(false);
    setShowProgress(true);
    setProgress(0);
    setProgressMessage('Reading…');
    try {
      const source = await pickSource(files, folderName);
      const client = await getAnalyticsClient();
      const onProgress = progressProxy((p, m) => {
        setProgress(p);
        setProgressMessage(m);
      });
      const outcome =
        source.kind === 'json-export'
          ? await client.importJsonExport(source.file, source.label, !hasData, onProgress)
          : await client.importSignalDesktopDb(source.file, source.label, !hasData, onProgress);
      if (!hasData) {
        setSelectedConversationIds([]);
        setSelectedUser('');
        setStatsData(null);
        setSelectedDirectId(null);
      }
      await refreshAfterDataChange();
      if (outcome.suggestions.length || outcome.autoMerged.length) setMerge({ autoMerged: outcome.autoMerged, suggestions: outcome.suggestions });
      setShowWelcome(false);
      if (!location.pathname.startsWith('/app/') || location.pathname === '/app/') navigate('/app/summary');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setShowProgress(false);
    }
  };

  const applyMerges = async (accepted: MergeCandidate[]) => {
    setMerge(null);
    if (!accepted.length) return;
    const client = await getAnalyticsClient();
    await client.mergeConversations(accepted.map((m) => ({ fromId: m.fromId, intoId: m.intoId })));
    setSelectedConversationIds((ids) => ids.map((id) => accepted.find((m) => m.fromId === id)?.intoId ?? id));
    await refreshAfterDataChange();
  };

  const startOver = async () => {
    const client = await getAnalyticsClient();
    await client.reset();
    setSourcesOpen(false);
    setSelectedConversationIds([]);
    setSelectedUser('');
    setStatsData(null);
    setSelectedDirectId(null);
    setSummaryData(null);
    setAnalyticsData(null);
    setConversations([]);
    setUsers([]);
    setPeriod({ kind: 'all' });
    await refreshAfterDataChange();
    setCurrentDbName('No data loaded');
  };

  // Conversations, overview and people for the current period.
  const latestOverview = useLatest();
  useEffect(() => {
    if (isSnapshotMode || !hasData) return;
    const isLatest = latestOverview();
    setLoading(true);
    (async () => {
      try {
        const client = await getAnalyticsClient();
        const [convos, summary, people] = await Promise.all([client.conversations(filters), client.analytics(filters), client.users(filters)]);
        if (!isLatest()) return;
        setConversations(convos);
        setSummaryData(summary);
        setUsers(people);
        setError(null);
      } catch (err) {
        if (isLatest()) setError(`Error analyzing data: ${errorMessage(err)}`);
      } finally {
        if (isLatest()) setLoading(false);
      }
    })();
  }, [filters, hasData, dataVersion, isSnapshotMode, latestOverview]);

  // Group-chat dashboard for the selected conversation(s).
  const latestDashboard = useLatest();
  useEffect(() => {
    if (isSnapshotMode || !hasData) return;
    const isLatest = latestDashboard();
    (async () => {
      try {
        const client = await getAnalyticsClient();
        const data = await client.analytics({ ...filters, conversationIds: selectedConversationIds });
        if (isLatest()) setAnalyticsData(data);
      } catch (err) {
        if (isLatest()) setError(`Error analyzing data: ${errorMessage(err)}`);
      }
    })();
  }, [filters, selectedConversationIds, hasData, dataVersion, isSnapshotMode, latestDashboard]);

  // Individual stats.
  const latestStats = useLatest();
  useEffect(() => {
    if (!selectedUser) return;
    if (isSnapshotMode) {
      if (!staticIndividualStats) return;
      const userObj = users.find((u) => u.id === selectedUser || u.fromId === selectedUser);
      const candidates = [selectedUser, userObj?.fromId, userObj?.id].filter((x): x is string => !!x);
      const resolved = candidates.map((id) => staticIndividualStats[id]).find(Boolean);
      setStatsData(resolved ?? null);
      setError(resolved ? null : `No individual stats found for this person.`);
      return;
    }
    if (!hasData) return;
    const isLatest = latestStats();
    (async () => {
      try {
        const client = await getAnalyticsClient();
        const stats = await client.individualStats(selectedUser, filters);
        if (isLatest()) setStatsData(stats);
      } catch (err) {
        if (isLatest()) setError(`Error loading stats: ${errorMessage(err)}`);
      }
    })();
  }, [selectedUser, filters, hasData, dataVersion, isSnapshotMode, staticIndividualStats, users, latestStats]);

  const filterBar = hasData ? <FilterBar period={period} onPeriodChange={setPeriod} years={years} timeZone={timeZone} /> : null;
  const groupConversations = useMemo(() => conversations.filter((c) => c.type === 'group'), [conversations]);
  const directConversations = useMemo(() => conversations.filter((c) => c.type === 'private'), [conversations]);

  return (
    <>
      <ProgressDialog open={showProgress} progress={progress} message={progressMessage} title="Processing your data" />
      <MergeDialog open={!!merge} suggestions={merge?.suggestions ?? []} autoMerged={merge?.autoMerged ?? []} onDone={applyMerges} />
      <SourcesDialog open={sourcesOpen} sources={sources} onClose={() => setSourcesOpen(false)} onAddFiles={importFiles} onStartOver={startOver} />
      <Routes>
        <Route path="/" element={<Navigate to="/app/summary" replace />} />
        <Route path="/app" element={<Navigate to="/app/summary" replace />} />

        {/* SNAPSHOT ROUTES (legacy static snapshot) */}
        <Route path="/snapshot/*" element={<Navigate to={`/s/${HARDCODED_SNAPSHOT_ID}/groupchats`} replace />} />
        <Route path="/s/:snapshotId/*" element={<SnapshotRoute error={error} loading={loading} analyticsData={analyticsData} />}>
          <Route index element={<Navigate to="groupchats" replace />} />
          <Route
            path="groupchats"
            element={
              <Dashboard
                data={analyticsData}
                loading={loading}
                error={null}
                conversations={[]}
                selectedConversationIds={selectedConversationIds}
                onConversationSelect={setSelectedConversationIds}
              />
            }
          />
          <Route
            path="individual"
            element={
              <IndividualStats
                data={statsData}
                loading={loading}
                error={null}
                users={filteredUsersForIndividualStats}
                selectedUser={selectedUser}
                onUserSelect={setSelectedUser}
              />
            }
          />
          <Route path="*" element={<Navigate to="groupchats" replace />} />
        </Route>

        {/* LIVE APP ROUTES */}
        <Route
          path="/app"
          element={
            <AppLayout
              hasData={hasData}
              currentDbName={currentDbName}
              onOpenSources={() => setSourcesOpen(true)}
              emptyState={<ImportPanel onFiles={importFiles} />}
              error={error}
              loading={loading}
              showWelcome={showWelcome}
              onCloseWelcome={() => setShowWelcome(false)}
              filterBar={filterBar}
              basePath="/app"
            />
          }
        >
          <Route index element={<Navigate to="summary" replace />} />
          <Route path="summary" element={<SummaryPage data={summaryData} loading={loading && !summaryData} error={null} users={users} />} />
          <Route
            path="groupchats"
            element={
              <Dashboard
                data={analyticsData}
                loading={!analyticsData && hasData}
                error={null}
                conversations={groupConversations}
                selectedConversationIds={selectedConversationIds}
                onConversationSelect={setSelectedConversationIds}
              />
            }
          />
          <Route
            path="oneonones"
            element={
              <OneOnOnesPage
                conversations={directConversations}
                filters={filters}
                dataVersion={dataVersion}
                selectedConversationId={selectedDirectId}
                onConversationSelect={setSelectedDirectId}
              />
            }
          />
          <Route
            path="individual"
            element={<IndividualStats data={statsData} loading={false} error={null} users={users} selectedUser={selectedUser} onUserSelect={setSelectedUser} />}
          />
          {SnapshotBuilder && (
            <Route
              path="snapshot"
              element={
                <React.Suspense fallback={null}>
                  <SnapshotBuilder
                    conversations={groupConversations}
                    filters={filters}
                    periodLabel={periodLabel(period)}
                    defaultConversationIds={selectedConversationIds}
                  />
                </React.Suspense>
              }
            />
          )}
        </Route>
        <Route path="*" element={<Navigate to="/app/summary" replace />} />
      </Routes>
    </>
  );
}

export default App;

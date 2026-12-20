import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation, useParams } from 'react-router-dom';
import ProgressDialog from './components/ProgressDialog';
import Dashboard from './components/Dashboard';
import IndividualStats from './components/IndividualStats';
import SummaryPage from './components/SummaryPage';
import OneOnOnesPage from './components/OneOnOnesPage';

import AppLayout from './components/layout/AppLayout';
import './App.css';
import { AnalyticsData, IndividualStatsData, loadDatabase, loadIndividualStats, loadUsers, User } from './utils/database';
import * as gtag from './gtag';
import { STATIC_SNAPSHOT } from './utils/staticSnapshot';

const HARDCODED_SNAPSHOT_ID = '953c51df-299b-482d-a417-063640626354';

const SnapshotRoute: React.FC<{
  dbBuffer: ArrayBuffer | null;
  currentDbName: string;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  error: string | null;
  loading: boolean;
  originalAnalyticsData: AnalyticsData | null;
  analyticsData: AnalyticsData | null;
  selectedConversationIds: string[];
  setSelectedConversationIds: React.Dispatch<React.SetStateAction<string[]>>;
  users: User[];
  selectedUser: string;
  setSelectedUser: React.Dispatch<React.SetStateAction<string>>;
  statsData: IndividualStatsData | null;
}> = ({
  dbBuffer,
  currentDbName,
  onFileChange,
  error,
  loading,
  originalAnalyticsData,
  analyticsData,
  selectedConversationIds,
  setSelectedConversationIds,
  users,
  selectedUser,
  setSelectedUser,
  statsData,
}) => {
  const { snapshotId } = useParams();
  const basePath = snapshotId ? `/s/${snapshotId}` : '/s';

  return (
    <AppLayout
      dbBuffer={dbBuffer}
      currentDbName={currentDbName}
      onFileChange={onFileChange}
      error={error}
      loading={loading}
      showWelcome={false}
      onCloseWelcome={() => {}}
      originalAnalyticsData={originalAnalyticsData}
      basePath={basePath}
    />
  );
};

function App() {
  const [dbBuffer, setDbBuffer] = useState<ArrayBuffer | null>(null);
  const [dbKey, setDbKey] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentDbName, setCurrentDbName] = useState<string>('No database loaded');

  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState('');
  const [showProgress, setShowProgress] = useState(false);

  // Analytics State
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData | null>(null);
  const [originalAnalyticsData, setOriginalAnalyticsData] = useState<AnalyticsData | null>(null);
  const [initialDataLoaded, setInitialDataLoaded] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [selectedConversationIds, setSelectedConversationIds] = useState<string[]>([]);

  // Individual Stats State
  const [selectedUser, setSelectedUser] = useState<string>('');
  const [statsData, setStatsData] = useState<IndividualStatsData | null>(null);

  // Snapshot Data State
  const [staticIndividualStats, setStaticIndividualStats] = useState<Record<string, IndividualStatsData> | null>(null);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [showWelcome, setShowWelcome] = useState(true);

  const navigate = useNavigate();
  const location = useLocation();
  const isSnapshotMode = location.pathname.startsWith('/s/');

  const filteredUsersForIndividualStats = React.useMemo(() => {
    if (!isSnapshotMode) return users;
    const keys = new Set(Object.keys(staticIndividualStats || {}));
    if (keys.size === 0) return users;
    return users.filter(u => keys.has(u.id) || (!!u.fromId && keys.has(u.fromId)));
  }, [isSnapshotMode, users, staticIndividualStats]);

  // Handle Snapshot Mode Initialization
  useEffect(() => {
    if (isSnapshotMode && !initialDataLoaded && STATIC_SNAPSHOT) {
      setLoading(true);
      try {
        console.log("Loading Static Snapshot...");
        console.log("[Snapshot Init] STATIC_SNAPSHOT.users:", STATIC_SNAPSHOT.users?.length, STATIC_SNAPSHOT.users?.slice(0, 2));
        console.log("[Snapshot Init] STATIC_SNAPSHOT.individualStats keys:", Object.keys(STATIC_SNAPSHOT.individualStats || {}).slice(0, 5));
        setAnalyticsData(STATIC_SNAPSHOT.analytics);
        setOriginalAnalyticsData(STATIC_SNAPSHOT.analytics);
        setUsers(STATIC_SNAPSHOT.users);

        // Load pre-calculated individual stats from snapshot
        setStaticIndividualStats(STATIC_SNAPSHOT.individualStats || {});

        setDbBuffer(new ArrayBuffer(0)); // Dummy buffer to satisfy checks
        setCurrentDbName("Shared Snapshot");
        setInitialDataLoaded(true);
        setShowWelcome(false);
      } catch (err: any) {
        setError("Failed to load snapshot data: " + err.message);
      } finally {
        setLoading(false);
      }
    }
  }, [isSnapshotMode, initialDataLoaded]);

  useEffect(() => {
    if (!isSnapshotMode && (location.pathname === '/' || location.pathname === '/app' || location.pathname === '/app/')) {
      setShowWelcome(true);
    }
  }, [location.pathname, isSnapshotMode]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const selectedFile = e.target.files?.[0] ?? null;
    if (!selectedFile) return;
    setCurrentDbName(selectedFile.name);
    setError(null);
    setShowProgress(true);
    setProgress(0);
    setProgressMessage('Reading file...');

    try {
      const buffer = await selectedFile.arrayBuffer();
      setDbBuffer(buffer);
      const header = new Uint8Array(buffer, 0, 16);
      const headerStr = Array.from(header).map(b => String.fromCharCode(b)).join('');
      if (!headerStr.startsWith('SQLite format 3\0')) {
        const key = window.prompt('Enter database decryption key:');
        if (!key) throw new Error('Decryption key is required');
        setDbKey(key);
      } else {
        setDbKey(undefined);
      }
      navigate('/app/summary');
    } catch (err) {
      setError(`Error reading file: ${err instanceof Error ? err.message : 'Unknown error'}`);
      setShowProgress(false);
    }
  };

  // Effect 1: Load initial data (Skipped in Snapshot Mode)
  useEffect(() => {
    if (isSnapshotMode) return; 
    const loadInitialData = async () => {
      if (!dbBuffer) return;
      setLoading(true);
      setError(null);
      setShowProgress(true);
      try {
        setProgressMessage('Loading users...');
        const loadedUsers = await loadUsers(dbBuffer, dbKey, (p: number, m: string) => {
          setProgress(p * 0.3);
          setProgressMessage(m);
        });
        setUsers(loadedUsers);
        setProgressMessage('Loading database...');
        const analytics = await loadDatabase(
          dbBuffer, 
          dbKey, 
          undefined,
          undefined,
          (p: number, m: string) => {
            setProgress(30 + p * 0.7);
            setProgressMessage(m);
          }
        );
        setAnalyticsData(analytics);
        setOriginalAnalyticsData(analytics);
        setInitialDataLoaded(true);
        setProgress(100);
        setTimeout(() => setShowProgress(false), 500);
      } catch (err) {
        setError(`Error loading data: ${err instanceof Error ? err.message : 'Unknown error'}`);
        setShowProgress(false);
      } finally {
        setLoading(false);
      }
    };
    if (!initialDataLoaded) loadInitialData();
  }, [dbBuffer, dbKey, initialDataLoaded, isSnapshotMode]);

  // Effect 2: Re-run analysis with filters (Skipped in Snapshot Mode)
  useEffect(() => {
    if (isSnapshotMode || !initialDataLoaded || !dbBuffer) return;
    const reAnalyzeWithFilter = async () => {
      setLoading(true);
      setError(null);
      setShowProgress(true);
      try {
        setProgressMessage('Applying filters...');
        const filteredAnalytics = await loadDatabase(
          dbBuffer, 
          dbKey, 
          selectedConversationIds.length > 0 ? selectedConversationIds : undefined,
          undefined,
          (p: number, m: string) => {
            setProgress(p);
            setProgressMessage(m);
          }
        );
        setAnalyticsData(filteredAnalytics);
        setProgress(100);
        setTimeout(() => setShowProgress(false), 500);
      } catch (err) {
        setError(`Error filtering data: ${err instanceof Error ? err.message : 'Unknown error'}`);
        setShowProgress(false);
      } finally {
        setLoading(false);
      }
    };
    reAnalyzeWithFilter();
  }, [selectedConversationIds, initialDataLoaded, dbBuffer, dbKey, isSnapshotMode]);

  // Effect 3: Load individual stats (Modified for Snapshot Mode support)
  useEffect(() => {
    if (!selectedUser) return;

    // --- SNAPSHOT MODE LOGIC ---
    if (isSnapshotMode) {
      // Wait for snapshot data to be loaded
      if (!staticIndividualStats) {
        return;
      }

      const statsKeys = Object.keys(staticIndividualStats);
      console.log('[Snapshot] selectedUser:', selectedUser);
      console.log('[Snapshot] statsKeys sample:', statsKeys.slice(0, 3));
      console.log('[Snapshot] users sample:', users.slice(0, 3).map(u => ({ id: u.id, name: u.name })));
      
      // Direct lookup by selectedUser
      const direct = staticIndividualStats[selectedUser];
      console.log('[Snapshot] direct lookup result:', !!direct);
      if (direct) {
        console.log('[Snapshot] direct summary present:', !!(direct as any).summary);
        setStatsData(direct);
        setError(null);
        return;
      }

      // Try to find user object and check alternate IDs
      const selectedUserObj = users.find(u => u.id === selectedUser || u.fromId === selectedUser);
      console.log('[Snapshot] selectedUserObj:', selectedUserObj);
      const candidateIds: string[] = [selectedUser];
      if (selectedUserObj?.fromId) candidateIds.push(selectedUserObj.fromId);
      if (selectedUserObj?.id) candidateIds.push(selectedUserObj.id);
      console.log('[Snapshot] candidateIds:', candidateIds);

      // Dedupe candidates
      const seen = new Set<string>();
      const dedupedCandidates = candidateIds.filter(id => {
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });

      const resolved = dedupedCandidates
        .map(id => staticIndividualStats[id])
        .find(Boolean);

      if (resolved) {
        console.log('[Snapshot] resolved summary present:', !!(resolved as any).summary);
        setStatsData(resolved);
        setError(null);
      } else {
        setStatsData(null);
        setError(`No Individual Stats found for this user. Stats available for ${statsKeys.length} users.`);
      }
      return;
    }

    // --- NORMAL MODE LOGIC ---
    if (!dbBuffer) return;
    const fetchStats = async () => {
      setLoading(true);
      setError(null);
      setShowProgress(true);
      setProgress(0);
      setProgressMessage('Loading user stats...');
      try {
        const stats = await loadIndividualStats(
          dbBuffer, 
          dbKey, 
          selectedUser,
          (p: number, m: string) => {
            setProgress(p);
            setProgressMessage(m);
          }
        );
        setStatsData(stats);
        setProgress(100);
        setTimeout(() => setShowProgress(false), 500);
      } catch (err) {
        setError(`Error loading user stats: ${err instanceof Error ? err.message : 'Unknown error'}`);
        setShowProgress(false);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, [dbBuffer, dbKey, selectedUser, isSnapshotMode, staticIndividualStats, users]);

  const progressDialog = (
    <ProgressDialog open={showProgress} progress={progress} message={progressMessage} title="Processing Database" />
  );

  useEffect(() => {
    gtag.pageview(location.pathname + location.search);
  }, [location]);

  return (
    <>
      {progressDialog}
      <Routes>
        <Route path="/" element={<Navigate to="/app/summary" replace />} />
        <Route path="/app" element={<Navigate to="/app/summary" replace />} />
        
        {/* SNAPSHOT ROUTES */}
        <Route path="/snapshot/*" element={<Navigate to={`/s/${HARDCODED_SNAPSHOT_ID}/groupchats`} replace />} />
        <Route
          path="/s/:snapshotId/*"
          element={
            <SnapshotRoute
              dbBuffer={dbBuffer}
              currentDbName={currentDbName}
              onFileChange={handleFileChange}
              error={error}
              loading={loading}
              originalAnalyticsData={originalAnalyticsData}
              analyticsData={analyticsData}
              selectedConversationIds={selectedConversationIds}
              setSelectedConversationIds={setSelectedConversationIds}
              users={users}
              selectedUser={selectedUser}
              setSelectedUser={setSelectedUser}
              statsData={statsData}
            />
          }
        >
          <Route index element={<Navigate to="groupchats" replace />} />
          <Route
            path="groupchats"
            element={
              <Dashboard
                data={analyticsData}
                loading={loading}
                error={error}
                selectedConversationIds={selectedConversationIds}
                onConversationSelect={setSelectedConversationIds}
                users={users}
                selectedUser={selectedUser}
                onUserSelect={setSelectedUser}
              />
            }
          />
          <Route
            path="individual"
            element={
              <IndividualStats
                data={statsData}
                loading={loading}
                error={error}
                users={filteredUsersForIndividualStats}
                selectedUser={selectedUser}
                onUserSelect={setSelectedUser}
              />
            }
          />
          <Route path="*" element={<Navigate to="groupchats" replace />} />
        </Route>

        {/* NORMAL APP ROUTES */}
        <Route 
          path="/app"
          element={
            <AppLayout 
              dbBuffer={dbBuffer}
              currentDbName={currentDbName}
              onFileChange={handleFileChange}
              error={error}
              loading={loading}
              showWelcome={showWelcome}
              onCloseWelcome={() => setShowWelcome(false)}
              originalAnalyticsData={originalAnalyticsData}
              basePath="/app"
            />
          }
        >
          <Route index element={<Navigate to="summary" replace />} />
          <Route path="summary" element={<SummaryPage data={originalAnalyticsData} loading={loading} error={error} users={users} />} />
          <Route path="groupchats" element={<Dashboard data={analyticsData} loading={loading} error={error} selectedConversationIds={selectedConversationIds} onConversationSelect={setSelectedConversationIds} users={users} selectedUser={selectedUser} onUserSelect={setSelectedUser} />} />
          <Route path="oneonones" element={<OneOnOnesPage data={analyticsData} loading={loading} error={error} users={users} dbBuffer={dbBuffer || undefined} dbKey={dbKey} selectedConversationId={selectedConversationId} onConversationSelect={setSelectedConversationId} />} />
          <Route path="individual" element={<IndividualStats data={statsData} loading={loading} error={error} users={users} selectedUser={selectedUser} onUserSelect={setSelectedUser} />} />
        </Route>
        <Route path="*" element={<Navigate to="/app/summary" replace />} />
      </Routes>
    </>
  );
};

export default App;
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, AppBar, Autocomplete, Box, Button, CircularProgress, Container, Tab, Tabs, TextField, Toolbar, Typography } from '@mui/material';
import Dashboard from '../components/Dashboard';
import { decodeSnapshotFile, decryptSnapshot } from '../core/snapshot/codec';
import type { SnapshotBundle } from '../core/snapshot/types';
import CubeExplorer from './CubeExplorer';
import { fmtRange } from './format';
import PersonView from './PersonView';
import StoryMode from './StoryMode';

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Fetch `snapshots/<id>.snap` from this site and decrypt it with the key from the URL fragment. */
async function loadFromLink(id: string, key: string): Promise<SnapshotBundle> {
  if (!ID_RE.test(id)) throw new Error('This snapshot link is malformed.');
  const res = await fetch(new URL(`snapshots/${id}.snap`, document.baseURI), { cache: 'no-cache' });
  if (res.status === 404) throw new Error("This snapshot doesn't exist (yet). If you just made it, it may not be published.");
  if (!res.ok) throw new Error(`Couldn't load the snapshot (HTTP ${res.status}).`);
  return decryptSnapshot(new Uint8Array(await res.arrayBuffer()), key);
}

type View = 'story' | 'explore' | 'people';

export const SnapshotView: React.FC<{ bundle: SnapshotBundle; banner?: React.ReactNode }> = ({ bundle, banner }) => {
  const [view, setView] = useState<View>('story');
  const [person, setPerson] = useState<string>(bundle.people[0]?.id ?? '');
  const pickPerson = (id: string) => {
    setPerson(id);
    setView('people');
    window.scrollTo(0, 0);
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#f4f5fb' }}>
      <AppBar position="sticky" color="inherit" elevation={1}>
        <Toolbar sx={{ gap: 2, flexWrap: 'wrap' }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 800 }} noWrap>
              {bundle.meta.title}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap component="div">
              {fmtRange(bundle.meta)}
            </Typography>
          </Box>
          <Tabs value={view} onChange={(_e, v) => setView(v)} textColor="secondary" indicatorColor="secondary">
            <Tab value="story" label="Story" />
            <Tab value="explore" label="Explore" />
            <Tab value="people" label="People" />
          </Tabs>
        </Toolbar>
      </AppBar>
      {banner}
      <Container maxWidth="lg" sx={{ py: { xs: 0, md: 3 }, px: { xs: 0, md: 3 } }}>
        {view === 'story' && <StoryMode bundle={bundle} onPickPerson={pickPerson} />}
        {view === 'explore' && (
          <Box sx={{ px: { xs: 1.5, md: 0 }, py: 2 }}>
            <CubeExplorer bundle={bundle} />
            <Dashboard
              data={bundle.analytics}
              loading={false}
              error={null}
              conversations={[]}
              selectedConversationIds={[]}
              onConversationSelect={() => {}}
              title="All the stats"
              subtitle={bundle.meta.conversations.map((c) => c.name).join(' · ')}
              hideConversationPicker
            />
          </Box>
        )}
        {view === 'people' && (
          <Box sx={{ px: { xs: 1.5, md: 0 }, py: 2 }}>
            <Autocomplete
              sx={{ maxWidth: 400, mb: 3 }}
              options={bundle.people.map((p) => p.id)}
              getOptionLabel={(id) => bundle.people.find((p) => p.id === id)?.name ?? id}
              value={person}
              onChange={(_e, v) => v && setPerson(v)}
              disableClearable
              renderInput={(params) => <TextField {...params} label="Person" size="small" />}
            />
            {person && <PersonView bundle={bundle} personId={person} />}
          </Box>
        )}
        <Typography variant="caption" color="text.secondary" component="div" sx={{ textAlign: 'center', py: 3 }}>
          Made with Signal Snapshot. This page decrypted the snapshot in your browser; the key never left this device.
        </Typography>
      </Container>
    </Box>
  );
};

/** Route: #/w/:id/:key — encrypted snapshot hosted on this site. */
export const SnapshotLinkPage: React.FC = () => {
  const { id = '', key = '' } = useParams();
  const [bundle, setBundle] = useState<SnapshotBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setBundle(null);
    setError(null);
    loadFromLink(id, key).then(
      (b) => !cancelled && setBundle(b),
      (e) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [id, key]);
  if (error)
    return (
      <Container maxWidth="sm" sx={{ py: 8 }}>
        <Alert severity="error">{error}</Alert>
      </Container>
    );
  if (!bundle)
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 12 }}>
        <CircularProgress />
      </Box>
    );
  return <SnapshotView bundle={bundle} />;
};

/** Route: #/open — open a .snapshot file someone sent you. */
export const SnapshotFilePage: React.FC = () => {
  const [bundle, setBundle] = useState<SnapshotBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (bundle) return <SnapshotView bundle={bundle} />;
  return (
    <Container maxWidth="sm" sx={{ py: 8, textAlign: 'center' }}>
      <Typography variant="h4" sx={{ fontWeight: 800, mb: 2 }}>
        Open a Signal Snapshot
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Pick the <code>.snapshot</code> file you were sent. It's opened right here in your browser and never uploaded.
      </Typography>
      <Button variant="contained" component="label" sx={{ textTransform: 'none' }}>
        Choose file…
        <input
          id="snapshot-file"
          hidden
          type="file"
          accept=".snapshot"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              setError(null);
              setBundle(await decodeSnapshotFile(new Uint8Array(await file.arrayBuffer())));
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      </Button>
      {error && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {error}
        </Alert>
      )}
    </Container>
  );
};

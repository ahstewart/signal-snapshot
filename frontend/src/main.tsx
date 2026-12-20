import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

// Two separate chunks: people opening a shared Wrapped (#/w/..., #/open) never download the
// analytics engine, the importers or the live app.
const App = lazy(() => import('./App'));
const SnapshotLinkPage = lazy(() => import('./viewer/SnapshotViewer').then((m) => ({ default: m.SnapshotLinkPage })));
const SnapshotFilePage = lazy(() => import('./viewer/SnapshotViewer').then((m) => ({ default: m.SnapshotFilePage })));
import Seo from './components/seo/Seo';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HelmetProvider>
      <HashRouter>
        <Seo />
        <Suspense fallback={null}>
          <Routes>
            <Route path="/w/:id/:key/*" element={<SnapshotLinkPage />} />
            <Route path="/open" element={<SnapshotFilePage />} />
            <Route path="*" element={<App />} />
          </Routes>
        </Suspense>
      </HashRouter>
    </HelmetProvider>
  </React.StrictMode>
);

import { useEffect } from 'react';
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Toaster } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { CapturePage } from './pages/Capture';
import { UploadPage } from './pages/Upload';
import { LibraryPage, ImageDetailPage } from './pages/Library';
import { JournalPage } from './pages/Journal';
import { ModelsPage } from './pages/Models';
import { SettingsPage } from './pages/Settings';
import { useApp } from './state/app';
import { useModel } from './state/model';

function AppShell() {
  const init = useApp((s) => s.init);
  const ready = useApp((s) => s.ready);
  const error = useApp((s) => s.error);
  const loadModel = useModel((s) => s.load);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (!ready) return;
    // Preload the model after the shell paints. Failure is surfaced in the UI.
    const timer = window.setTimeout(() => void loadModel(), 400);
    return () => window.clearTimeout(timer);
  }, [ready, loadModel]);

  if (!ready) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--green-950)',
          color: '#e9f3e6',
          fontFamily: 'var(--font)',
        }}
      >
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 16,
              background: 'var(--accent)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--accent-ink)',
              fontWeight: 800,
              fontSize: 22,
            }}
          >
            L
          </div>
          <strong style={{ fontSize: 18 }}>Opening LeafOpen</strong>
          <span style={{ fontSize: 12, opacity: 0.55 }}>Loading your local workspace…</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: 'var(--bg)' }}>
        <div className="card card-pad" style={{ maxWidth: 480, textAlign: 'center' }}>
          <h2 style={{ marginBottom: 8 }}>Local storage is blocked</h2>
          <p className="fine muted" style={{ lineHeight: 1.6 }}>
            {error} LeafOpen keeps photos in IndexedDB. Use a normal browser tab (not private mode)
            and allow site data for this origin.
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }

  return <Layout />;
}

const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'capture', element: <CapturePage /> },
      { path: 'upload', element: <UploadPage /> },
      { path: 'library', element: <LibraryPage /> },
      { path: 'library/:id', element: <ImageDetailPage /> },
      { path: 'journal', element: <JournalPage /> },
      { path: 'models', element: <ModelsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

function App() {
  return (
    <>
      <RouterProvider router={router} />
      <Toaster />
    </>
  );
}

export default App;

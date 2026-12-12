import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Camera,
  ClipboardCheck,
  Cpu,
  HelpCircle,
  Images,
  LayoutDashboard,
  Menu,
  Plus,
  Settings,
  Smartphone,
  UploadCloud,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../state/app';
import { CROPS, CROPS_BY_ID, getCrop } from '../data/taxonomy';
import { Modal, Spinner, Wordmark, toast } from './ui';
import { formatDate } from '../lib/format';
import { formatBytes } from '../lib/pipeline';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/capture', label: 'Field capture', icon: Camera },
  { to: '/upload', label: 'Bulk upload', icon: UploadCloud },
  { to: '/library', label: 'Session library', icon: Images },
  { to: '/journal', label: 'Journal export', icon: ClipboardCheck },
  { to: '/models', label: 'Models & coverage', icon: Cpu },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/capture': 'Field capture',
  '/upload': 'Bulk upload',
  '/library': 'Session library',
  '/journal': 'Journal export',
  '/models': 'Models & coverage',
  '/settings': 'Settings',
};

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

function useInstallPrompt() {
  const [prompt, setPrompt] = useState<Event | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  const install = async () => {
    if (!prompt) {
      toast('Use your browser menu → “Install app” or “Add to Home screen”.', 'info');
      return;
    }
    // The event is a BeforeInstallPromptEvent in Chromium.
    const anyPrompt = prompt as Event & { prompt?: () => Promise<void> };
    await anyPrompt.prompt?.();
    setPrompt(null);
  };
  return { install, installed, available: Boolean(prompt) };
}

export function NewSessionModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const createSession = useApp((s) => s.createSession);
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [cropId, setCropId] = useState('rice');
  const [busy, setBusy] = useState(false);
  const crop = getCrop(cropId);

  useEffect(() => {
    if (open) {
      setName('');
      setCropId('rice');
    }
  }, [open]);

  const create = async () => {
    setBusy(true);
    try {
      const label = getCrop(cropId)?.label ?? 'Rice';
      await createSession({ name: name.trim() || `${label} field · ${formatDate(Date.now())}`, cropId });
      toast('New session started. Lock the crop, then capture.', 'success');
      onClose();
      navigate('/capture');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start a new field session"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={create} disabled={busy}>
            {busy ? <Spinner /> : <Plus />}
            Start session
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field-label" htmlFor="session-name">
            Session name
          </label>
          <input
            id="session-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`${crop?.label ?? 'Rice'} field · ${formatDate(Date.now())}`}
          />
          <span className="field-hint">One session per field visit, plot, or photo batch.</span>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="session-crop">
            Crop lock
          </label>
          <select
            id="session-crop"
            className="select"
            value={cropId}
            onChange={(e) => setCropId(e.target.value)}
          >
            <optgroup label="Core 33 crops">
              {CROPS.filter((c) => c.tier === 'core33').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} — {c.modelStatus === 'live' ? 'model ready' : 'model queued'}
                </option>
              ))}
            </optgroup>
            <optgroup label="Extended">
              {CROPS.filter((c) => c.tier === 'extended').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} — {c.modelStatus === 'live' ? 'model ready' : 'model queued'}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <div className={`upload-note`} style={crop?.modelStatus === 'live' ? { background: 'var(--teal-bg)', color: 'var(--teal)' } : undefined}>
          <HelpCircle />
          {crop?.modelStatus === 'live' ? (
            <span>
              <strong>{crop.label} model is live.</strong> Photos will be classified on-device by the {crop.classes.filter((c) => c.support !== 'unsupported').length}-class bootstrap model. Beta classes are gated.
            </span>
          ) : (
            <span>
              <strong>{crop?.label ?? 'This crop'} has no validated model yet.</strong> Images are still quality-checked, hash-checked and stored. You can add manual labels and export them.
            </span>
          )}
        </div>
      </div>
    </Modal>
  );
}

function SessionMenu() {
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const selectSession = useApp((s) => s.selectSession);
  const [open, setOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const current = sessions.find((s) => s.id === currentSessionId);
  const wrapRef = useState(() => ({ current: null as HTMLDivElement | null }))[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open, wrapRef]);

  return (
    <div className="dropdown-wrap" ref={(el) => { wrapRef.current = el; }}>
      <button
        type="button"
        className="btn btn-secondary"
        style={{ maxWidth: 260, height: 38 }}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span
          className="status-dot"
          style={{ background: getCrop(current?.cropId ?? 'rice')?.modelStatus === 'live' ? 'var(--teal)' : 'var(--amber)' }}
        />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {current?.name ?? 'Select session'}
        </span>
      </button>
      {open ? (
        <div className="dropdown">
          <div className="dropdown-label">Sessions</div>
          {sessions.slice(0, 8).map((session) => {
            const crop = CROPS_BY_ID.get(session.cropId);
            return (
              <button
                key={session.id}
                type="button"
                className={`dropdown-item ${session.id === currentSessionId ? 'active' : ''}`}
                onClick={async () => {
                  await selectSession(session.id);
                  setOpen(false);
                }}
              >
                <span className={`status-dot ${crop?.modelStatus === 'live' ? 'green' : 'amber'}`} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {session.name}
                  </span>
                  <span className="meta" style={{ display: 'block' }}>
                    {crop?.label} · {session.stats.total} shots · {formatDate(session.createdAt)}
                  </span>
                </span>
                {session.id === currentSessionId ? <span className="status-dot green" /> : null}
              </button>
            );
          })}
          <div className="dropdown-sep" />
          <button
            type="button"
            className="dropdown-item"
            onClick={() => {
              setOpen(false);
              setNewOpen(true);
            }}
          >
            <Plus size={15} /> New session
          </button>
          <Link to="/settings" className="dropdown-item" onClick={() => setOpen(false)}>
            <Settings size={15} /> Manage sessions
          </Link>
        </div>
      ) : null}
      <NewSessionModal open={newOpen} onClose={() => setNewOpen(false)} />
    </div>
  );
}

export function Layout() {
  const location = useLocation();
  const samples = useApp((s) => s.samples);
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const storage = useApp((s) => s.storage);
  const [drawer, setDrawer] = useState(false);
  const online = useOnline();
  const { install, available } = useInstallPrompt();
  const current = sessions.find((s) => s.id === currentSessionId);
  const crop = current ? CROPS_BY_ID.get(current.cropId) : undefined;
  const reviewCount = samples.filter((s) => s.status === 'review' || s.status === 'unusable').length;
  const title = location.pathname.startsWith('/library/')
    ? 'Image detail'
    : (PAGE_TITLES[location.pathname] ?? 'LeafOpen');

  const percentUsed = storage.quota ? Math.min(100, (storage.usage / storage.quota) * 100) : 0;

  useEffect(() => {
    setDrawer(false);
  }, [location.pathname]);

  useEffect(() => {
    document.title = `${title} · LeafOpen`;
  }, [title]);

  const nav = useMemo(
    () =>
      NAV.map((item) => {
        const active =
          item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to);
        return { ...item, active };
      }),
    [location.pathname],
  );

  return (
    <div className="app-shell">
      <aside className={`sidebar ${drawer ? 'open' : ''}`}>
        <Wordmark />
        <div className="sidebar-section-label">Workspace</div>
        <nav className="nav">
          {nav.slice(0, 5).map((item) => (
            <Link key={item.to} to={item.to} className={`nav-link ${item.active ? 'active' : ''}`}>
              <item.icon />
              {item.label}
              {item.to === '/library' && reviewCount > 0 ? (
                <span className="nav-badge">{reviewCount > 99 ? '99+' : reviewCount}</span>
              ) : null}
            </Link>
          ))}
        </nav>
        <div className="sidebar-section-label" style={{ marginTop: 6 }}>System</div>
        <nav className="nav">
          {nav.slice(5).map((item) => (
            <Link key={item.to} to={item.to} className={`nav-link ${item.active ? 'active' : ''}`}>
              <item.icon />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-session">
          <div className="sidebar-session-label">Active session</div>
          <div className="sidebar-session-name">{current?.name ?? 'No session'}</div>
          <div className="sidebar-session-meta">
            <span className={`status-dot ${crop?.modelStatus === 'live' ? 'green' : 'amber'}`} />
            {crop?.label ?? 'No crop'}
            <span style={{ marginLeft: 'auto' }}>{current?.stats.total ?? 0} shots</span>
          </div>
        </div>
        <div className="sidebar-model">
          <span className="sidebar-model-dot" />
          <div className="sidebar-model-text">
            <strong>Rice model live</strong>
            On-device · 16 MB · no upload
          </div>
        </div>
        {storage.quota ? (
          <div style={{ padding: '10px 8px 0' }}>
            <div className="meter" style={{ height: 4 }}>
              <span style={{ width: `${percentUsed}%`, background: 'var(--accent)' }} />
            </div>
            <div className="tiny" style={{ color: 'rgba(220,232,223,0.42)', marginTop: 5, fontSize: 9.5 }}>
              {formatBytes(storage.usage)} local storage
            </div>
          </div>
        ) : null}
      </aside>
      {drawer ? <div className="nav-backdrop show" onClick={() => setDrawer(false)} /> : null}

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setDrawer((v) => !v)} aria-label="Open navigation">
            {drawer ? <X /> : <Menu />}
          </button>
          <div className="topbar-title">
            <span className="topbar-crumb">LeafOpen / </span>
            {title}
          </div>
          <div className="topbar-spacer" />
          <div className="topbar-actions">
            {!online ? (
              <span className="badge badge-beta" title="No network. On-device inference still works.">
                <WifiOff /> Offline
              </span>
            ) : null}
            {available ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={install} style={{ height: 34 }}>
                <Smartphone /> Install
              </button>
            ) : null}
            <SessionMenu />
            <Link to="/settings" className="icon-btn" aria-label="Settings">
              <Settings />
            </Link>
          </div>
        </header>

        <main className="page">
          <Outlet />
        </main>

        <nav className="mobile-nav" aria-label="Primary">
          <div className="mobile-nav-inner">
            {[
              { to: '/', label: 'Home', icon: LayoutDashboard },
              { to: '/upload', label: 'Upload', icon: UploadCloud },
              { to: '/capture', label: 'Capture', icon: Camera, capture: true },
              { to: '/library', label: 'Library', icon: Images },
              { to: '/journal', label: 'Journal', icon: ClipboardCheck },
            ].map((item) => {
              const active = item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`mobile-nav-link ${active ? 'active' : ''} ${item.capture ? 'capture-highlight' : ''}`}
                >
                  {item.capture ? (
                    <span className="cap-icon">
                      <item.icon />
                    </span>
                  ) : (
                    <item.icon />
                  )}
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}

export function RequireSession({ children }: { children: React.ReactNode }) {
  const ready = useApp((s) => s.ready);
  const currentSessionId = useApp((s) => s.currentSessionId);
  if (!ready) {
    return (
      <div className="empty" style={{ minHeight: '60vh' }}>
        <Spinner dark />
        <span>Opening local workspace…</span>
      </div>
    );
  }
  if (!currentSessionId) return <Navigate to="/" replace />;
  return <>{children}</>;
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Database,
  Download,
  HardDrive,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../state/app';
import { useModel } from '../state/model';
import { RICE_MODEL } from '../data/taxonomy';
import { ConfirmDialog, Modal, Spinner, toast } from '../components/ui';
import { clearAllData } from '../lib/db';
import { formatBytes } from '../lib/pipeline';
import { formatDate } from '../lib/format';
import { NewSessionModal } from '../components/Layout';

function ToggleRow({
  title,
  detail,
  on,
  onChange,
  disabled,
}: {
  title: string;
  detail: string;
  on: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="toggle-row">
      <div className="toggle-copy">
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      <button
        type="button"
        className={`switch ${on ? 'on' : ''}`}
        onClick={onChange}
        role="switch"
        aria-checked={on}
        aria-label={title}
        disabled={disabled}
        style={disabled ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
      />
    </div>
  );
}

export function SettingsPage() {
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const storage = useApp((s) => s.storage);
  const refreshStorage = useApp((s) => s.refreshStorage);
  const renameSession = useApp((s) => s.renameSession);
  const deleteSession = useApp((s) => s.deleteSession);
  const selectSession = useApp((s) => s.selectSession);
  const model = useModel();
  const [newOpen, setNewOpen] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);

  const session = sessions.find((s) => s.id === currentSessionId);
  const percentUsed = storage.quota ? Math.min(100, (storage.usage / storage.quota) * 100) : 0;

  useEffect(() => {
    void refreshStorage();
  }, [refreshStorage]);

  const clearEverything = async () => {
    setClearBusy(true);
    try {
      await clearAllData();
      localStorage.clear();
      toast('All local data removed. Reloading…', 'success');
      window.setTimeout(() => window.location.reload(), 700);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not clear data.', 'error');
    } finally {
      setClearBusy(false);
    }
  };

  const persist = async () => {
    if (!navigator.storage?.persist) {
      toast('Persistent storage is not available in this browser.', 'info');
      return;
    }
    const granted = await navigator.storage.persist();
    await refreshStorage();
    toast(
      granted
        ? 'Persistent storage granted. Your sessions will not be evicted silently.'
        : 'The browser did not grant persistent storage. Export important sessions as ZIPs.',
      granted ? 'success' : 'info',
    );
  };

  const resetThresholds = () => {
    updateSettings({ confidenceThreshold: 0.6, marginThreshold: 0.25, nearDuplicateDistance: 0 });
    toast('Thresholds reset to the measured defaults.', 'info');
  };

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Settings · this device only</div>
          <h1 className="display">
            Tune it without <em>faking it.</em>
          </h1>
          <p className="page-sub">
            Thresholds control when the model is allowed to name a disease. Lower thresholds mean
            more automatic labels and more risk — the review gate is here to be honest, not to be
            bypassed.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setNewOpen(true)}>
            <Plus /> New session
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void persist()}>
            <ShieldCheck /> Request persistent storage
          </button>
        </div>
      </div>

      <div className="settings-grid">
        <div className="stack">
          <section className="card settings-card">
            <div className="section-head">
              <h2>Classification gate</h2>
              <span className="spacer" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetThresholds}>
                <RefreshCw /> Reset
              </button>
            </div>
            <p className="settings-sub">
              A prediction is only promoted to a disease label when it clears both thresholds. Never
              force certainty: the app is designed to send weak results to review.
            </p>

            <div className="field" style={{ marginTop: 12 }}>
              <div className="row-between">
                <label className="field-label" htmlFor="conf-threshold">
                  Minimum confidence
                </label>
                <span className="mono" style={{ fontSize: 13 }}>{Math.round(settings.confidenceThreshold * 100)}%</span>
              </div>
              <input
                id="conf-threshold"
                type="range"
                className="range"
                min={0.3}
                max={0.95}
                step={0.01}
                value={settings.confidenceThreshold}
                onChange={(e) => updateSettings({ confidenceThreshold: Number(e.target.value) })}
              />
              <span className="field-hint">
                Below this the image is stored as Needs review. 60% is the measured field default;
                higher values reduce wrong labels and increase manual work.
              </span>
            </div>

            <div className="divider" />

            <div className="field">
              <div className="row-between">
                <label className="field-label" htmlFor="margin-threshold">
                  Minimum top-2 margin
                </label>
                <span className="mono" style={{ fontSize: 13 }}>{Math.round(settings.marginThreshold * 100)} pts</span>
              </div>
              <input
                id="margin-threshold"
                type="range"
                className="range"
                min={0.02}
                max={0.35}
                step={0.01}
                value={settings.marginThreshold}
                onChange={(e) => updateSettings({ marginThreshold: Number(e.target.value) })}
              />
              <span className="field-hint">
                The top class must lead the runner-up by at least this gap, or the image goes to
                review. 25 points catches the worst confusion pairs without rejecting clean field photos.
              </span>
            </div>

            <div className="divider" />

            <ToggleRow
              title="Front-leaf focus"
              detail="Find the dominant green leaf near the centre and classify that crop, reducing background blending. Disable if it crops out the lesion."
              on={settings.focusCrop}
              onChange={() => updateSettings({ focusCrop: !settings.focusCrop })}
            />
            <ToggleRow
              title="Live capture guidance"
              detail="Sample the viewfinder every ~0.9s and warn about blur, glare or poor exposure before you shoot. This does not upload frames."
              on={settings.autoCaptureGuidance}
              onChange={() => updateSettings({ autoCaptureGuidance: !settings.autoCaptureGuidance })}
            />
          </section>

          <section className="card settings-card">
            <div className="section-head">
              <h2>Duplicates</h2>
            </div>
            <p className="settings-sub">
              LeafOpen never auto-skips. Exact copies are flagged and counted until you exclude
              them. Different photos of the same leaf are not duplicates.
            </p>
            <div className="field" style={{ marginTop: 8 }}>
              <div className="row-between">
                <label className="field-label" htmlFor="dup-threshold">
                  Perceptual similarity advisory
                </label>
                <span className="mono" style={{ fontSize: 13 }}>
                  {settings.nearDuplicateDistance === 0 ? 'Off (exact only)' : `≤ ${settings.nearDuplicateDistance} bits`}
                </span>
              </div>
              <input
                id="dup-threshold"
                type="range"
                className="range"
                min={0}
                max={12}
                step={1}
                value={settings.nearDuplicateDistance}
                onChange={(e) => updateSettings({ nearDuplicateDistance: Number(e.target.value) })}
              />
              <span className="field-hint">
                Default 0 = only byte-identical SHA-256 copies are flagged. Raising this adds an
                advisory “visually similar” badge; it never skips or merges anything automatically.
              </span>
            </div>
            <div className="upload-note" style={{ marginTop: 12, background: 'var(--surface-2)', color: 'var(--ink-2)' }}>
              <Info />
              <span>
                pHash can collide on flat or very dark images. It is deliberately disabled by default
                so a normal field photo is never mistaken for a duplicate.
              </span>
            </div>
          </section>

          <section className="card settings-card">
            <div className="section-head">
              <h2>Reviewer identity</h2>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="reviewer">
                Name shown on manual labels
              </label>
              <input
                id="reviewer"
                className="input"
                value={settings.reviewerName}
                placeholder="e.g. Parth Anand"
                onChange={(e) => updateSettings({ reviewerName: e.target.value })}
              />
              <span className="field-hint">
                Stored locally and written into the export manifest for human-reviewed labels.
              </span>
            </div>
          </section>

          <section className="card settings-card">
            <div className="section-head">
              <h2>Sessions</h2>
              <span className="spacer" />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNewOpen(true)}>
                <Plus /> New
              </button>
            </div>
            <p className="settings-sub">One session per field visit, plot or upload batch.</p>
            <div className="session-list">
              {sessions.map((item) => (
                <div className="session-row" key={item.id}>
                  <span className={`status-dot ${item.id === currentSessionId ? 'green' : 'grey'}`} />
                  <button
                    type="button"
                    className="session-name-btn"
                    onClick={() => {
                      void selectSession(item.id);
                      toast(`Switched to ${item.name}.`, 'success');
                    }}
                  >
                    <strong>{item.name}</strong>
                    <span>
                      {item.stats.total} images · {item.stats.verified + item.stats.manual} labelled ·{' '}
                      {formatDate(item.createdAt)}
                    </span>
                  </button>
                  {item.id === currentSessionId ? <span className="badge badge-verified">Active</span> : null}
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 30, height: 30 }}
                    onClick={() => {
                      setRenameId(item.id);
                      setRenameValue(item.name);
                    }}
                    aria-label={`Rename ${item.name}`}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 30, height: 30, color: 'var(--red)' }}
                    onClick={() => setDeleteId(item.id)}
                    aria-label={`Delete ${item.name}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="stack">
          <section className="card settings-card">
            <div className="section-head">
              <h2>Local storage</h2>
              <span className="spacer" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refreshStorage()}>
                <RefreshCw /> Refresh
              </button>
            </div>
            <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
              <span className="model-mini-icon" style={{ width: 38, height: 38 }}>
                <HardDrive size={17} />
              </span>
              <div>
                <div className="mono" style={{ fontSize: 19 }}>{formatBytes(storage.usage)}</div>
                <div className="tiny muted">of {storage.quota ? formatBytes(storage.quota) : 'unknown'} available</div>
              </div>
            </div>
            <div className="storage-bar">
              <span style={{ width: `${percentUsed}%` }} />
            </div>
            <p className="tiny muted" style={{ lineHeight: 1.5 }}>
              Photos are stored as original blobs in IndexedDB plus generated thumbnails. The model
              file and app shell are cached by the service worker.
            </p>
            <div className="divider" />
            <div className="about-list">
              <div><span>Active session</span><strong>{session?.name ?? '—'}</strong></div>
              <div><span>Sessions</span><strong>{sessions.length}</strong></div>
              <div><span>Images</span><strong>{session?.stats.total ?? 0}</strong></div>
            </div>
            {storage.quota && percentUsed > 80 ? (
              <div className="upload-note" style={{ marginTop: 12, background: 'var(--red-bg)', color: '#8b403a' }}>
                <AlertTriangle />
                <span>Storage is above 80%. Export and delete finished sessions soon.</span>
              </div>
            ) : null}
          </section>

          <section className="card settings-card">
            <div className="section-head">
              <h2>On-device engine</h2>
              <span className="spacer" />
              <span className={`badge ${model.status === 'ready' ? 'badge-verified' : model.status === 'error' ? 'badge-unusable' : 'badge-unlabeled'}`}>
                {model.status}
              </span>
            </div>
            <div className="about-list">
              <div><span>Model</span><strong>{RICE_MODEL.name}</strong></div>
              <div><span>Version</span><strong className="mono">{RICE_MODEL.version}</strong></div>
              <div><span>Architecture</span><strong>{RICE_MODEL.architecture}</strong></div>
              <div><span>Parameters</span><strong>{RICE_MODEL.parameters}</strong></div>
              <div><span>Runtime</span><strong>ONNX Runtime Web</strong></div>
              <div><span>Backend</span><strong>{model.info?.backend ?? 'WASM'}</strong></div>
              <div><span>Data leaves device</span><strong>Never</strong></div>
            </div>
            {model.status === 'error' ? (
              <>
                <p className="tiny" style={{ color: 'var(--red)', marginTop: 10 }}>{model.error}</p>
                <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => void model.retry()}>
                  <RefreshCw /> Retry loading
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={() => void model.load()}>
                <Download /> Preload model
              </button>
            )}
          </section>

          <section className="card settings-card">
            <div className="section-head">
              <h2>Install & offline</h2>
            </div>
            <div className="reason-list">
              <div className="reason">
                <Smartphone />
                <span>Install from Chrome’s menu → “Install app”. Works as a standalone PWA on the Pixel 7 Pro.</span>
              </div>
              <div className="reason">
                <WifiOff />
                <span>The app shell, model and existing sessions work offline. Only new model versions need a connection.</span>
              </div>
              <div className="reason">
                <ShieldCheck />
                <span>No account, no cloud bucket, no Gemini calls. Everything is local unless you export.</span>
              </div>
            </div>
            <div className="row" style={{ marginTop: 10, gap: 8 }}>
              <Link to="/models" className="btn btn-secondary btn-sm">
                <Database /> Model card
              </Link>
              <Link to="/journal" className="btn btn-secondary btn-sm">
                <Download /> Export
              </Link>
            </div>
          </section>

          <section className="card settings-card">
            <div className="section-head">
              <h2>About</h2>
            </div>
            <div className="about-list">
              <div><span>App</span><strong>LeafOpen 0.1.0</strong></div>
              <div><span>Build</span><strong>PWA · static · free hosting</strong></div>
              <div><span>Taxonomy</span><strong>37 crops</strong></div>
              <div><span>On-device model</span><strong>Rice Bootstrap v1</strong></div>
              <div><span>Training data</span><strong>Public, attributed</strong></div>
            </div>
            <p className="tiny muted" style={{ marginTop: 10, lineHeight: 1.5 }}>
              LeafOpen is a field aid, not a laboratory diagnosis. Confirm important decisions with
              an agronomist or extension officer.
            </p>
            <a
              className="btn btn-ghost btn-sm"
              href="/privacy.html"
              target="_blank"
              rel="noreferrer"
              style={{ marginTop: 12 }}
            >
              <ShieldCheck size={15} /> Privacy policy
            </a>
          </section>

          <div className="danger-zone">
            <h3>Danger zone</h3>
            <p>Delete every session, image, label and setting stored on this device.</p>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setClearOpen(true)}>
              <Trash2 /> Clear all local data
            </button>
          </div>
        </aside>
      </div>

      <NewSessionModal open={newOpen} onClose={() => setNewOpen(false)} />

      <Modal
        open={Boolean(renameId)}
        onClose={() => setRenameId(null)}
        title="Rename session"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setRenameId(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                if (!renameId) return;
                await renameSession(renameId, renameValue);
                toast('Session renamed.', 'success');
                setRenameId(null);
              }}
              disabled={!renameValue.trim()}
            >
              <Check /> Save
            </button>
          </>
        }
      >
        <div className="field">
          <label className="field-label" htmlFor="rename-session">Session name</label>
          <input
            id="rename-session"
            className="input"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        title="Delete session?"
        message="This permanently deletes the session, its images and their labels from this device. Export first if you need the photos."
        confirmLabel="Delete session"
        danger
        onConfirm={async () => {
          if (!deleteId) return;
          await deleteSession(deleteId);
          setDeleteId(null);
          toast('Session deleted.', 'success');
        }}
      />

      <ConfirmDialog
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        title="Clear all local data?"
        message="Every session, photo, manual label and setting on this device will be deleted. This cannot be undone."
        confirmLabel="Delete everything"
        danger
        busy={clearBusy}
        onConfirm={() => void clearEverything()}
      />

      {model.status === 'loading' ? (
        <div className="toast" style={{ position: 'fixed', bottom: 24, left: 24 }}>
          <Spinner /> Loading on-device model…
        </div>
      ) : null}
    </>
  );
}

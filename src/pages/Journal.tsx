import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileDown,
  FileSpreadsheet,
  FolderTree,
  Info,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../state/app';
import { getCrop } from '../data/taxonomy';
import { classCounts, exportSession, type ExportOptions } from '../lib/export';
import { journalScore } from '../lib/journal';
import { statsFromSamples } from '../types';
import { EmptyState, Spinner, toast } from '../components/ui';
import { formatBytes } from '../lib/pipeline';

function FolderPreview({ options }: { options: ExportOptions }) {
  return (
    <div className="folder-tree">
      <div>
        <span className="folder">leafopen_session_20261210-1430.zip</span>
      </div>
      <div>
        {'  '}
        <span className="folder">verified/</span>
      </div>
      <div>
        {'    '}
        <span className="folder">Rice/</span>
      </div>
      <div>
        {'      '}
        <span className="folder">Leaf Blast/</span>
      </div>
      <div>
        {'        '}
        <span className="file">IMG_0421.jpg</span>
      </div>
      <div>
        {'        '}
        <span className="file">IMG_0422.jpg</span>
      </div>
      <div>
        {'    '}
        <span className="folder">Brown Spot/</span>
      </div>
      <div>
        {'      '}
        <span className="file">IMG_0430.jpg</span>
      </div>
      {options.includeBeta ? (
        <>
          <div>
            {'  '}
            <span className="folder">beta/</span>
          </div>
          <div>
            {'    '}
            <span className="folder">Rice/</span>
          </div>
          <div>
            {'      '}
            <span className="folder">Bacterial Leaf Streak/</span>
          </div>
        </>
      ) : null}
      {options.includeReview ? (
        <>
          <div>
            {'  '}
            <span className="folder">review/</span>
          </div>
          <div>
            {'    '}
            <span className="folder">Rice/</span>
          </div>
        </>
      ) : null}
      {options.includeUnusable ? (
        <>
          <div>
            {'  '}
            <span className="folder">unusable/</span>
          </div>
        </>
      ) : null}
      {options.includeUnlabeled ? (
        <>
          <div>
            {'  '}
            <span className="folder">needs_model/</span>
          </div>
        </>
      ) : null}
      <div>
        {'  '}
        <span className="file">manifest.csv</span>
      </div>
      <div>
        {'  '}
        <span className="file">session_summary.csv</span>
      </div>
      <div>
        {'  '}
        <span className="file">MODEL_CARD.md</span>
      </div>
      <div>
        {'  '}
        <span className="file">README.txt</span>
      </div>
    </div>
  );
}

export function JournalPage() {
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const samples = useApp((s) => s.samples);
  const session = sessions.find((s) => s.id === currentSessionId);
  const crop = session ? getCrop(session.cropId) : undefined;
  const [options, setOptions] = useState<ExportOptions>({
    mode: 'journal',
    includeBeta: true,
    includeReview: false,
    includeUnusable: false,
    includeUnlabeled: false,
  });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastExport, setLastExport] = useState<{ exported: number; skipped: number; fileName: string } | null>(null);

  const score = useMemo(() => journalScore(samples), [samples]);
  const stats = useMemo(() => statsFromSamples(samples), [samples]);
  const counts = useMemo(() => classCounts(samples), [samples]);

  const countsByStatus = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of samples) {
      if (s.excluded) continue;
      map.set(s.status, (map.get(s.status) ?? 0) + 1);
    }
    return map;
  }, [samples]);

  const issues = useMemo(() => {
    const map = new Map<string, { label: string; count: number; severity: 'block' | 'warn' }>();
    for (const sample of samples) {
      if (sample.excluded) continue;
      for (const flag of sample.journal) {
        if (flag.severity === 'info') continue;
        const existing = map.get(flag.code);
        if (existing) existing.count++;
        else map.set(flag.code, { label: flag.label, count: 1, severity: flag.severity });
      }
    }
    return [...map.values()].sort(
      (a, b) => (a.severity === b.severity ? b.count - a.count : a.severity === 'block' ? -1 : 1),
    );
  }, [samples]);

  const attention = useMemo(
    () =>
      samples
        .filter(
          (s) =>
            !s.excluded &&
            (s.journal.some((f) => f.severity === 'block') || s.status === 'review'),
        )
        .slice(0, 6),
    [samples],
  );

  const estimatedBytes = useMemo(() => {
    const included = samples.filter((s) => {
      if (s.excluded) return false;
      if (options.mode === 'archive') return true;
      if (s.status === 'beta') return options.includeBeta;
      if (s.status === 'review') return options.includeReview;
      if (s.status === 'unusable') return options.includeUnusable;
      if (s.status === 'unlabeled') return options.includeUnlabeled;
      return s.status === 'verified' || s.status === 'manual';
    });
    return included.reduce((acc, s) => acc + s.size, 0);
  }, [samples, options]);

  const includedCount = useMemo(
    () =>
      samples.filter((s) => {
        if (s.excluded) return false;
        if (options.mode === 'archive') return true;
        if (s.status === 'beta') return options.includeBeta;
        if (s.status === 'review') return options.includeReview;
        if (s.status === 'unusable') return options.includeUnusable;
        if (s.status === 'unlabeled') return options.includeUnlabeled;
        return s.status === 'verified' || s.status === 'manual';
      }).length,
    [samples, options],
  );

  const toggle = (key: keyof ExportOptions) => {
    if (key === 'mode') return;
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const runExport = async () => {
    if (!session) return;
    setBusy(true);
    setProgress({ done: 0, total: includedCount });
    try {
      const result = await exportSession(session, samples, options, (done, total) => {
        setProgress({ done, total });
      });
      setLastExport(result);
      toast(`Export ready: ${result.exported} images, ${result.skipped} skipped.`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Export failed.', 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (!session) return null;

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Journal export · {crop?.label ?? session.cropId}</div>
          <h1 className="display">
            Publication-ready <em>folders.</em>
          </h1>
          <p className="page-sub">
            Crop/disease folders, a complete CSV manifest, per-class counts and a model card. Exact
            duplicates and QC failures are documented, not hidden.
          </p>
        </div>
        <div className="page-actions">
          <Link to="/library" className="btn btn-secondary">
            <Layers /> Review images
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void runExport()} disabled={busy || !samples.length}>
            {busy ? <Spinner /> : <Download />}
            Export ZIP
          </button>
        </div>
      </div>

      <div className="journal-hero">
        <section className="card card-pad">
          <div className="section-head">
            <h2>What is in this session</h2>
            <span className="spacer" />
            <span className={`badge ${score.percent >= 70 ? 'badge-verified' : score.percent >= 40 ? 'badge-beta' : 'badge-unusable'}`}>
              {score.percent}% journal-ready
            </span>
          </div>
          <div className="grid-4">
            <div className="stat-card">
              <div className="stat-label">Images</div>
              <div className="stat-value">{stats.total}</div>
              <div className="stat-sub">{formatBytes(samples.reduce((a, s) => a + s.size, 0))} stored</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Clean</div>
              <div className="stat-value">{score.ready}</div>
              <div className="stat-sub">no warnings or blocks</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Review</div>
              <div className="stat-value">{stats.review}</div>
              <div className="stat-sub">model unsure</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Duplicate</div>
              <div className="stat-value">{stats.duplicates}</div>
              <div className="stat-sub">flagged, not dropped</div>
            </div>
          </div>

          <div className="divider" />

          <div className="section-head">
            <h2>Issue breakdown</h2>
            <span className="spacer" />
            <span className="tiny muted">QC flags across included images</span>
          </div>
          {issues.length ? (
            <div className="issue-breakdown">
              {issues.map((item) => (
                <div className="issue-breakdown-row" key={item.label}>
                  <AlertTriangle
                    size={13}
                    style={{ color: item.severity === 'block' ? 'var(--red)' : 'var(--amber)' }}
                  />
                  <span className="name">{item.label}</span>
                  <strong>{item.count}</strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="upload-note" style={{ background: 'var(--teal-bg)', color: 'var(--teal)' }}>
              <CheckCircle2 />
              <span>No blocking journal flags in this session.</span>
            </div>
          )}

          <div className="divider" />

          <div className="section-head">
            <h2>Counts by status</h2>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 7 }}>
            {[
              ['verified', 'Verified'],
              ['beta', 'Beta'],
              ['manual', 'Manual'],
              ['review', 'Review'],
              ['unusable', 'Unusable'],
              ['unlabeled', 'Needs model'],
            ].map(([id, label]) => (
              <span className="pill" key={id}>
                <span className="pill-dot" style={{ background: id === 'verified' || id === 'manual' ? 'var(--teal)' : id === 'review' ? 'var(--blue)' : id === 'unusable' ? 'var(--red)' : 'var(--amber)' }} />
                {label}
                <strong className="mono" style={{ fontSize: 11 }}>{countsByStatus.get(id) ?? 0}</strong>
              </span>
            ))}
            <span className="pill">
              <span className="pill-dot" style={{ background: 'var(--muted-2)' }} />
              Excluded
              <strong className="mono" style={{ fontSize: 11 }}>{stats.excluded}</strong>
            </span>
          </div>

          {counts.length ? (
            <>
              <div className="divider" />
              <div className="section-head">
                <h2>Class counts</h2>
                <span className="spacer" />
                <span className="tiny muted">{counts.length} classes · excluded images omitted</span>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Class</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {counts.map((item) => (
                      <tr key={item.label}>
                        <td>{item.label}</td>
                        <td className="tiny muted">{item.status}</td>
                        <td className="mono" style={{ textAlign: 'right' }}>{item.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>

        <aside className="stack">
          <section className="card score-card">
            <div className="eyebrow">Journal readiness</div>
            <div
              className="score-ring"
              style={{
                background: `conic-gradient(var(--green-600) ${score.percent}%, var(--surface-3) ${score.percent}% 100%)`,
              }}
            >
              <div className="score-ring-copy">
                <strong>{score.percent}%</strong>
                <span>ready</span>
              </div>
            </div>
            <div className="tiny muted" style={{ lineHeight: 1.5 }}>
              {score.ready} of {score.total} included images have no QC warnings or block flags and a
              confident label. Readiness is a self-check, not a journal decision.
            </div>
            {attention.length ? (
              <Link to="/library" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }}>
                Fix {attention.length === 6 ? 'flagged images' : `${attention.length} images`}
                <ArrowRight />
              </Link>
            ) : null}
          </section>

          <section className="card export-card">
            <div className="section-head">
              <h2>Export options</h2>
            </div>
            <div className="journal-option">
              <input
                type="radio"
                name="export-mode"
                checked={options.mode === 'journal'}
                onChange={() => setOptions((p) => ({ ...p, mode: 'journal' }))}
                style={{ accentColor: 'var(--green-700)' }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ fontSize: 12.5 }}>Journal set</strong>
                <div className="tiny muted">Clean labels and images only; failures stay out unless chosen.</div>
              </div>
            </div>
            <div className="journal-option">
              <input
                type="radio"
                name="export-mode"
                checked={options.mode === 'archive'}
                onChange={() => setOptions((p) => ({ ...p, mode: 'archive' }))}
                style={{ accentColor: 'var(--green-700)' }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ fontSize: 12.5 }}>Full archive</strong>
                <div className="tiny muted">Every image including review, unusable and needs-model.</div>
              </div>
            </div>
            <div className="divider" />
            {(
              [
                ['includeBeta', 'Include beta classes', 'Limited held-out evidence. Review before publication.'],
                ['includeReview', 'Include needs-review', 'The model was not confident; flagged in the manifest.'],
                ['includeUnusable', 'Include unusable', 'Blurred, unreadable or too degraded for a reliable label.'],
                ['includeUnlabeled', 'Include needs-model', 'Crops without a validated classifier yet.'],
              ] as const
            ).map(([key, label, detail]) => (
              <label className="journal-option" key={key} style={{ cursor: options.mode === 'archive' ? 'not-allowed' : 'pointer', opacity: options.mode === 'archive' ? 0.5 : 1 }}>
                <input
                  type="checkbox"
                  checked={options[key] as boolean}
                  disabled={options.mode === 'archive'}
                  onChange={() => toggle(key)}
                  style={{ accentColor: 'var(--green-700)' }}
                />
                <span style={{ flex: 1 }}>
                  <span style={{ fontWeight: 650, fontSize: 12.5 }}>{label}</span>
                  <span className="tiny muted" style={{ display: 'block' }}>{detail}</span>
                </span>
                <span className="count">{countsByStatus.get(key.replace('include', '').toLowerCase()) ?? 0}</span>
              </label>
            ))}
            <div className="divider" />
            <div className="row-between tiny">
              <span className="muted">Included</span>
              <strong className="mono">{includedCount} images · {formatBytes(estimatedBytes)}</strong>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-block"
              style={{ marginTop: 12 }}
              onClick={() => void runExport()}
              disabled={busy || includedCount === 0}
            >
              {busy ? <Spinner /> : <FileDown />}
              {busy && progress ? `Building ZIP ${progress.done}/${progress.total}` : 'Export ZIP'}
            </button>
            {progress ? (
              <div className="progress-track" style={{ marginTop: 10, height: 7 }}>
                <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
              </div>
            ) : null}
            {lastExport ? (
              <div className="upload-note" style={{ marginTop: 10, background: 'var(--teal-bg)', color: 'var(--teal)' }}>
                <FileSpreadsheet />
                <span>
                  <strong>{lastExport.fileName}</strong> created: {lastExport.exported} images,{' '}
                  {lastExport.skipped} skipped. Check your downloads.
                </span>
              </div>
            ) : null}
            <p className="export-note">
              Export streams to disk on Chromium (OPFS) and falls back to an in-memory ZIP. For
              2,000 full-size photos, export only the clean set or use a desktop browser.
            </p>
          </section>
        </aside>
      </div>

      <div className="grid-2" style={{ marginTop: 18 }}>
        <section className="card card-pad">
          <div className="section-head">
            <h2>Folder structure</h2>
            <span className="spacer" />
            <span className="badge badge-outline">crop / disease / file</span>
          </div>
          <FolderPreview options={options} />
          <div className="upload-note" style={{ marginTop: 12, background: 'var(--surface-2)', color: 'var(--ink-2)' }}>
            <FolderTree />
            <span>
              Folder names are derived from the taxonomy labels and sanitised for Windows, macOS and
              Linux. Filename collisions get a numeric suffix; nothing is overwritten.
            </span>
          </div>
        </section>

        <section className="card card-pad">
          <div className="section-head">
            <h2>Needs attention first</h2>
            <span className="spacer" />
            <Link to="/library" className="link tiny">
              Open library <ArrowRight size={13} />
            </Link>
          </div>
          {attention.length ? (
            <div>
              {attention.map((sample) => (
                <Link key={sample.id} to={`/library/${sample.id}`} className="attention-row" style={{ color: 'inherit' }}>
                  {sample.thumbnail ? (
                    <img className="attention-thumb" src={sample.thumbnail} alt="" />
                  ) : (
                    <span className="attention-thumb" />
                  )}
                  <span className="attention-name">
                    {sample.fileName}
                    <span className="tiny muted" style={{ display: 'block' }}>
                      {sample.journal.find((f) => f.severity === 'block')?.label ?? 'Model needs review'}
                    </span>
                  </span>
                  <ArrowRight size={14} style={{ color: 'var(--muted)' }} />
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<ClipboardCheck />}
              title={samples.length ? 'Nothing blocking' : 'No images yet'}
            >
              {samples.length
                ? 'Every included image has a confident label and no QC warnings or block flags.'
                : 'Capture or import images first, then export journal-style folders.'}
            </EmptyState>
          )}

          <div className="divider" />
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2>Manifest includes</h2>
          </div>
          <div className="reason-list">
            <div className="reason">
              <FileSpreadsheet />
              <span>prediction, confidence, margin, support gate and model version</span>
            </div>
            <div className="reason">
              <ShieldCheck />
              <span>quality level, issue labels, duplicate flags, journal flags and SHA-256</span>
            </div>
            <div className="reason">
              <Info />
              <span>manual label and reviewer note when a human corrected the model</span>
            </div>
          </div>
        </section>
      </div>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <div className="section-head">
          <h2>Honest export policy</h2>
          <span className="spacer" />
          <span className="badge badge-accent">
            <Sparkles /> No silent exclusions
          </span>
        </div>
        <div className="grid-3">
          <div>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Duplicates</div>
            <p className="tiny muted" style={{ lineHeight: 1.55 }}>
              Exact byte-identical re-uploads are flagged in the manifest and still counted until
              you click Exclude. Different angles, resolutions or lighting are never treated as
              duplicates.
            </p>
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Uncertain predictions</div>
            <p className="tiny muted" style={{ lineHeight: 1.55 }}>
              Low-confidence or ambiguous images are exported only if you opt into review, and they
              keep their review flag. LeafOpen never promotes them to a disease folder to look good.
            </p>
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Crops without models</div>
            <p className="tiny muted" style={{ lineHeight: 1.55 }}>
              Non-rice crops are stored in <span className="mono">needs_model/</span> with original
              filenames until a validated model and manual labels exist. No fake predictions.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

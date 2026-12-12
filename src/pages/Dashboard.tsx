import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Database,
  ImagePlus,
  Images,
  Leaf,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  Sprout,
  UploadCloud,
} from 'lucide-react';
import { useApp } from '../state/app';
import { useModel } from '../state/model';
import {
  CROPS,
  LIVE_CROPS,
  RICE_MODEL,
  TOTAL_CLASSES,
  TOTAL_CROPS,
  VERIFIED_CLASSES,
  getCrop,
} from '../data/taxonomy';
import { ClassCountList, EmptyState, Spinner } from '../components/ui';
import { NewSessionModal } from '../components/Layout';
import { classCounts } from '../lib/export';
import { statsFromSamples } from '../types';
import { journalScore } from '../lib/journal';
import { formatDuration, gregorianName, relativeTime } from '../lib/format';

export function Dashboard() {
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const samples = useApp((s) => s.samples);
  const model = useModel();
  const [newOpen, setNewOpen] = useState(false);
  const session = sessions.find((s) => s.id === currentSessionId);
  const crop = session ? getCrop(session.cropId) : undefined;
  const stats = useMemo(() => statsFromSamples(samples), [samples]);
  const counts = useMemo(() => classCounts(samples), [samples]);
  const score = useMemo(() => journalScore(samples), [samples]);
  const recent = samples.filter((s) => !s.excluded && s.thumbnail).slice(0, 6);
  const duplicates = samples.filter((s) => s.duplicate.exact).length;
  const reviewed = samples.filter((s) => s.reviewed).length;
  const strongCrops = CROPS.filter((c) => c.coverage === 'strong').length;

  const donut = useMemo(() => {
    const total = samples.length;
    if (!total) return 'var(--surface-3)';
    const segments = [
      { n: stats.verified + stats.manual, color: '#1d8a6a' },
      { n: stats.beta, color: '#d58c2a' },
      { n: stats.review, color: '#3f6fc4' },
      { n: stats.unusable, color: '#c94f45' },
      { n: stats.unlabeled, color: '#cbd5c5' },
    ].filter((s) => s.n > 0);
    let acc = 0;
    const stops: string[] = [];
    for (const segment of segments) {
      const start = (acc / total) * 100;
      acc += segment.n;
      const end = (acc / total) * 100;
      stops.push(`${segment.color} ${start}% ${end}%`);
    }
    return `conic-gradient(${stops.join(', ')})`;
  }, [samples.length, stats]);

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">
            {gregorianName()} ·{' '}
            {new Date().toLocaleDateString(undefined, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </div>
          <h1 className="display" style={{ marginTop: 8 }}>
            Field diagnostics, <em>measured.</em>
          </h1>
          <p className="page-sub">
            Capture, count and quality-check leaf images on this device. No cloud upload, no
            invented labels — uncertain images go to review.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setNewOpen(true)}>
            <Plus /> New session
          </button>
          <Link className="btn btn-primary" to="/capture">
            <Camera /> Open camera
          </Link>
        </div>
      </div>

      <section className="hero-session" aria-label="Current session">
        <div className="hero-top">
          <div>
            <div className="hero-eyebrow">Active session</div>
            <h1>{session?.name ?? 'Field session'}</h1>
            <div className="hero-meta">
              <span className="hero-pill">
                <Lock size={11} /> {crop?.label ?? 'No crop lock'}
              </span>
              <span className="hero-pill">
                <span className={`status-dot ${crop?.modelStatus === 'live' ? 'green' : 'amber'}`} />
                {crop?.modelStatus === 'live' ? 'Model live' : 'Model queued'}
              </span>
              <span className="hero-pill">
                <Images size={11} /> {stats.total} captures
              </span>
              <span className="hero-pill">
                <ShieldCheck size={11} /> {score.percent}% journal-ready
              </span>
            </div>
          </div>
          <div className="hero-crop-thumb">
            {session?.cropScan?.thumbnail ? (
              <img src={session.cropScan.thumbnail} alt={`${crop?.label} crop lock reference`} />
            ) : (
              <div style={{ display: 'grid', placeItems: 'center', height: '100%', color: 'var(--accent)' }}>
                <Sprout size={26} />
              </div>
            )}
          </div>
        </div>

        <div className="hero-actions">
          <Link to="/capture" className="btn btn-accent">
            <Camera /> Continue capture
          </Link>
          <Link to="/upload" className="btn btn-secondary">
            <UploadCloud /> Bulk upload
          </Link>
          <Link to="/journal" className="btn btn-secondary">
            <ArrowRight /> Export journal set
          </Link>
        </div>

        <div className="hero-stats">
          <div className="hero-stat">
            <div className="hero-stat-value">{stats.total}</div>
            <div className="hero-stat-label">Total images</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value">{stats.verified + stats.beta + stats.manual}</div>
            <div className="hero-stat-label">Model-labelled</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value">{stats.review + stats.unusable}</div>
            <div className="hero-stat-label">Need attention</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value">{score.ready}</div>
            <div className="hero-stat-label">Journal-ready</div>
          </div>
        </div>
      </section>

      {stats.total === 0 ? (
        <div className="onboarding-grid" style={{ marginTop: 18 }}>
          <div className="onboard-card">
            <div className="onboard-step">STEP 01</div>
            <h3>Lock the crop</h3>
            <p>
              Open capture, scan the crop once and lock it. The locked crop appears in the corner of
              every diagnosis.
            </p>
          </div>
          <div className="onboard-card">
            <div className="onboard-step">STEP 02</div>
            <h3>Photograph leaves</h3>
            <p>
              Fill the frame with the front leaf. Live counts update after every shot, and blur or
              glare warnings appear before you save.
            </p>
          </div>
          <div className="onboard-card">
            <div className="onboard-step">STEP 03</div>
            <h3>Export clean folders</h3>
            <p>
              Download journal-style <span className="mono">crop/disease</span> folders with a full
              CSV manifest and publication-risk flags.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid-2" style={{ marginTop: 18 }}>
        <section className="card card-pad">
          <div className="section-head">
            <h2>Class counts</h2>
            <span className="section-sub">
              {crop?.label ?? 'Rice'} · counted from this session
            </span>
            <span className="spacer" />
            <Link to="/library" className="link fine">
              Library <ChevronRight size={14} />
            </Link>
          </div>
          <ClassCountList counts={counts} limit={8} />
          {counts.length === 0 ? (
            <EmptyState
              icon={<Leaf />}
              title="No counted leaves yet"
              action={
                <Link to="/capture" className="btn btn-primary btn-sm" style={{ marginTop: 6 }}>
                  <Camera /> Take the first photo
                </Link>
              }
            >
              Live counts appear here per disease class as you capture or upload.
            </EmptyState>
          ) : (
            <div
              className="row"
              style={{ justifyContent: 'space-between', marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line)' }}
            >
              <span className="tiny muted">
                {counts.length} classes represented · {stats.beta} beta · {stats.manual} manual
              </span>
              <Link className="link tiny" to="/journal">
                Review before export <ArrowRight size={13} />
              </Link>
            </div>
          )}
        </section>

        <section className="card card-pad">
          <div className="section-head">
            <h2>Session health</h2>
            <span className="spacer" />
            <span className="badge badge-outline">{reviewed} reviewed</span>
          </div>
          <div className="donut-wrap">
            <div className="donut" style={{ background: donut }}>
              <div className="donut-center">
                <strong>{stats.total}</strong>
                <span>images</span>
              </div>
            </div>
            <div className="legend" style={{ flex: 1 }}>
              <div className="legend-item">
                <span className="status-dot green" /> Model verified <strong>{stats.verified + stats.manual}</strong>
              </div>
              <div className="legend-item">
                <span className="status-dot amber" /> Beta class <strong>{stats.beta}</strong>
              </div>
              <div className="legend-item">
                <span className="status-dot blue" /> Needs review <strong>{stats.review}</strong>
              </div>
              <div className="legend-item">
                <span className="status-dot red" /> Unusable <strong>{stats.unusable}</strong>
              </div>
              <div className="legend-item">
                <span className="status-dot grey" /> Needs model <strong>{stats.unlabeled}</strong>
              </div>
            </div>
          </div>
          <div className="divider" />
          <div className="row-between">
            <div>
              <div className="eyebrow">Duplicates</div>
              <div className="fine" style={{ marginTop: 3 }}>
                {duplicates} exact {duplicates === 1 ? 'copy' : 'copies'} flagged
              </div>
            </div>
            <span className="badge badge-verified">
              <CheckCircle2 /> Never auto-skipped
            </span>
          </div>
          <div className="divider" />
          <div>
            <div className="row-between tiny muted">
              <span>Journal readiness</span>
              <span className="mono">{score.ready}/{score.total}</span>
            </div>
            <div className="meter" style={{ marginTop: 7 }}>
              <span style={{ width: `${score.percent}%` }} />
            </div>
          </div>
        </section>
      </div>

      <div className="grid-2" style={{ marginTop: 18 }}>
        <section className="card card-pad">
          <div className="section-head">
            <h2>Recent captures</h2>
            <span className="spacer" />
            <Link to="/library" className="link fine">
              See all <ChevronRight size={14} />
            </Link>
          </div>
          {recent.length ? (
            <div className="recent-strip">
              {recent.map((sample) => (
                <Link to={`/library/${sample.id}`} key={sample.id} className="recent-item">
                  <img src={sample.thumbnail} alt={sample.fileName} loading="lazy" />
                  <span className="recent-badge">
                    <span
                      className="status-dot"
                      style={{
                        width: 5,
                        height: 5,
                        background:
                          sample.status === 'verified' || sample.status === 'manual'
                            ? 'var(--accent)'
                            : sample.status === 'review'
                              ? '#7fa7ff'
                              : sample.status === 'unusable'
                                ? '#ff8a80'
                                : '#e2c26a',
                      }}
                    />
                    {sample.manual?.label ?? sample.prediction?.label ?? 'Stored'}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState icon={<ImagePlus />} title="Nothing captured yet">
              Photos you take on the capture screen show up here instantly.
            </EmptyState>
          )}
          <div className="divider" />
          <div className="row-between">
            <span className="tiny muted">
              {samples.length ? `Last activity ${relativeTime(samples[0].createdAt)}` : 'Start with a crop scan'}
            </span>
            <Link to="/upload" className="link tiny">
              <UploadCloud size={13} /> Import from gallery
            </Link>
          </div>
        </section>

        <section className="card card-pad">
          <div className="section-head">
            <h2>On-device model</h2>
            <span className="spacer" />
            {model.status === 'ready' ? (
              <span className="badge badge-verified">Ready</span>
            ) : model.status === 'loading' ? (
              <span className="badge badge-review">
                <Spinner dark /> Loading
              </span>
            ) : model.status === 'error' ? (
              <span className="badge badge-unusable">Error</span>
            ) : (
              <span className="badge badge-unlabeled">Idle</span>
            )}
          </div>
          <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
            <div className="model-mini-icon" style={{ width: 44, height: 44, borderRadius: 13 }}>
              <Cpu size={20} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 750, fontSize: 15 }}>{RICE_MODEL.name}</div>
              <div className="tiny muted" style={{ marginTop: 2 }}>
                {RICE_MODEL.architecture} · {RICE_MODEL.parameters} params · Apache-2.0
              </div>
            </div>
          </div>
          <div className="metric-row" style={{ marginTop: 16 }}>
            <div className="metric-tile" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
              <strong style={{ color: 'var(--green-700)' }}>{(RICE_MODEL.heldOutAccuracy * 100).toFixed(1)}%</strong>
              <span style={{ color: 'var(--muted)' }}>Held-out accuracy</span>
            </div>
            <div className="metric-tile" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
              <strong style={{ color: 'var(--green-700)' }}>{(RICE_MODEL.heldOutMacroF1 * 100).toFixed(1)}%</strong>
              <span style={{ color: 'var(--muted)' }}>Macro F1</span>
            </div>
            <div className="metric-tile" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
              <strong style={{ color: 'var(--green-700)' }}>{RICE_MODEL.labels.length}</strong>
              <span style={{ color: 'var(--muted)' }}>Rice classes</span>
            </div>
            <div className="metric-tile" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
              <strong style={{ color: 'var(--green-700)' }}>100%</strong>
              <span style={{ color: 'var(--muted)' }}>On-device</span>
            </div>
          </div>
          <div className="upload-note" style={{ marginTop: 14 }}>
            <ShieldCheck />
            <span>
              <strong>Bootstrap checkpoint.</strong> Measurements come from the model author's grouped
              held-out set. Field validation on your Drive photos is the next gate.
            </span>
          </div>
          {model.status === 'error' ? (
            <p className="tiny" style={{ color: 'var(--red)', marginTop: 10 }}>
              {model.error}
            </p>
          ) : null}
          <div className="row" style={{ marginTop: 14, justifyContent: 'space-between' }}>
            <span className="tiny muted">
              {model.status === 'ready' && model.info
                ? `WASM · loaded in ${formatDuration(model.info.loadMs)}`
                : 'Loading is cached after the first visit'}
            </span>
            <Link to="/models" className="link tiny">
              Model card <ArrowRight size={13} />
            </Link>
          </div>
        </section>
      </div>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <div className="section-head">
          <h2>Coverage, without exaggeration</h2>
          <span className="spacer" />
          <Link to="/models" className="link fine">
            All 37 crops <ChevronRight size={14} />
          </Link>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <span className="pill">
            <span className="pill-dot" /> {LIVE_CROPS} / {TOTAL_CROPS} crops model-live
          </span>
          <span className="pill">
            <span className="pill-dot amber" /> {VERIFIED_CLASSES} verified / {TOTAL_CLASSES} classes
          </span>
          <span className="pill">
            <Database size={12} /> {strongCrops} crops with strong public data
          </span>
          <span className="pill">
            <Sparkles size={12} /> Full taxonomy shipped
          </span>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {CROPS.slice(0, 12).map((c) => (
            <Link
              key={c.id}
              to={`/models?crop=${c.id}`}
              className="badge"
              style={{
                background: c.modelStatus === 'live' ? 'var(--green-100)' : 'var(--surface-3)',
                color: c.modelStatus === 'live' ? 'var(--green-700)' : 'var(--muted)',
                height: 27,
                padding: '0 9px',
              }}
            >
              {c.modelStatus === 'live' ? <CheckCircle2 /> : <span className="status-dot grey" style={{ width: 5, height: 5 }} />}
              {c.label}
            </Link>
          ))}
          <Link to="/models" className="badge badge-outline" style={{ height: 27 }}>
            + {TOTAL_CROPS - 12} more
          </Link>
        </div>
        <p className="tiny muted" style={{ marginTop: 12, maxWidth: 780 }}>
          The taxonomy is complete, but model support is gated per class. Dates, claims and metrics
          are published in the model card; classes without enough field evidence are marked beta or
          manual, never guessed.
        </p>
      </section>

      <NewSessionModal open={newOpen} onClose={() => setNewOpen(false)} />
    </>
  );
}

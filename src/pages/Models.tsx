import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  CircleAlert,
  Cpu,
  Database,
  FileText,
  Leaf,
  Microscope,
  ShieldCheck,
  Sprout,
  XCircle,
} from 'lucide-react';
import {
  ALL_CLASSES,
  BETA_CLASSES,
  CROPS,
  LIVE_CROPS,
  RICE_MODEL,
  TOTAL_CLASSES,
  TOTAL_CROPS,
  VERIFIED_CLASSES,
  coverageLabel,
  getCrop,
} from '../data/taxonomy';
import { useModel } from '../state/model';
import { Spinner, SupportBadge, toast } from '../components/ui';
import { formatDuration, percent } from '../lib/format';
import { ModelDownloadCard } from '../components/ModelDownload';

const COVERAGE_CLASS: Record<string, string> = {
  strong: 'coverage-dot strong',
  partial: 'coverage-dot partial',
  gap: 'coverage-dot gap',
  none: 'coverage-dot none',
};

export function ModelsPage() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('crop') ?? 'rice';
  const selected = getCrop(selectedId) ?? getCrop('rice')!;
  const model = useModel();
  const [tab, setTab] = useState<'classes' | 'dataset'>('classes');

  const riceClasses = useMemo(
    () => (getCrop('rice')?.classes ?? []).filter((c) => c.modelIndex !== undefined),
    [],
  );
  const liveClasses = riceClasses.length;
  const strong = CROPS.filter((c) => c.coverage === 'strong').length;
  const partial = CROPS.filter((c) => c.coverage === 'partial').length;
  const gap = CROPS.filter((c) => c.coverage === 'gap' || c.coverage === 'none').length;

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Models & coverage · measured, not promised</div>
          <h1 className="display">
            What the app can <em>actually</em> recognise.
          </h1>
          <p className="page-sub">
            One validated on-device model (rice), one complete taxonomy, and a published gate for
            every other crop. Classes without evidence are labelled unsupported — never guessed.
          </p>
        </div>
        <div className="page-actions">
          <ModelDownloadCard />
          <Link to="/capture" className="btn btn-primary">
            <Sprout /> Open capture
          </Link>
        </div>
      </div>

      <section className="model-hero">
        <div style={{ flex: 1, minWidth: 280 }}>
          <div className="eyebrow" style={{ color: 'rgba(205,243,109,0.7)' }}>Live on-device classifier</div>
          <h1>{RICE_MODEL.name}</h1>
          <div className="model-meta">
            <span className="badge badge-dark">{RICE_MODEL.architecture}</span>
            <span className="badge badge-dark">{RICE_MODEL.parameters} parameters</span>
            <span className="badge badge-dark">{RICE_MODEL.license}</span>
            <span className="badge badge-dark">{RICE_MODEL.inputSize}×{RICE_MODEL.inputSize} RGB</span>
            <span className="badge badge-dark">{liveClasses} enabled classes</span>
          </div>
          <div className="metric-row">
            <div className="metric-tile">
              <strong>{percent(RICE_MODEL.heldOutAccuracy, 1)}</strong>
              <span>Held-out accuracy</span>
            </div>
            <div className="metric-tile">
              <strong>{percent(RICE_MODEL.heldOutMacroF1, 1)}</strong>
              <span>Macro F1</span>
            </div>
            <div className="metric-tile">
              <strong>{RICE_MODEL.heldOutImages.toLocaleString()}</strong>
              <span>Held-out images</span>
            </div>
            <div className="metric-tile">
              <strong>{model.status === 'ready' ? 'Ready' : model.status === 'loading' ? 'Loading' : 'Idle'}</strong>
              <span>Browser backend: WASM</span>
            </div>
          </div>
        </div>
        <div style={{ minWidth: 240, maxWidth: 330 }}>
          <div className="upload-note" style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(238,246,234,0.82)' }}>
            <ShieldCheck />
            <span>
              <strong>Bootstrap checkpoint.</strong> Metrics are from the author's group-aware
              held-out split. LeafOpen field validation is a separate gate and is reported in the
              repository benchmark file.
            </span>
          </div>
          <div className="row" style={{ marginTop: 12, gap: 6 }}>
            <button type="button" className="btn btn-accent btn-sm" onClick={() => void model.load()}>
              <Cpu /> {model.status === 'ready' ? 'Model loaded' : 'Load model'}
            </button>
            <a
              className="btn btn-secondary btn-sm"
              href={RICE_MODEL.sourceUrl}
              target="_blank"
              rel="noreferrer"
              style={{ background: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.16)', color: '#f0f7ee' }}
            >
              <FileText /> Source
            </a>
          </div>
          {model.status === 'ready' && model.info ? (
            <div className="tiny" style={{ color: 'rgba(235,244,231,0.55)', marginTop: 8 }}>
              Loaded in {formatDuration(model.info.loadMs)} · warm-up {formatDuration(model.info.warmupMs)}
            </div>
          ) : model.status === 'error' ? (
            <div className="tiny" style={{ color: '#ffb4ac', marginTop: 8 }}>{model.error}</div>
          ) : null}
        </div>
      </section>

      <div className="grid-4" style={{ marginTop: 16 }}>
        <div className="stat-card">
          <div className="stat-label">Crop models live</div>
          <div className="stat-value">{LIVE_CROPS} <span style={{ fontSize: 15, color: 'var(--muted)' }}>/ {TOTAL_CROPS}</span></div>
          <div className="stat-sub">Rice only, deliberately</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Verified classes</div>
          <div className="stat-value">{VERIFIED_CLASSES}</div>
          <div className="stat-sub">pass the confidence + evidence gate</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Beta classes</div>
          <div className="stat-value">{BETA_CLASSES}</div>
          <div className="stat-sub">limited held-out images</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Taxonomy classes</div>
          <div className="stat-value">{TOTAL_CLASSES}</div>
          <div className="stat-sub">all 37 crops shipped</div>
        </div>
      </div>

      <div className="taxonomy-panel" style={{ marginTop: 18 }}>
        <aside className="crop-picker" aria-label="Crop list">
          <div className="sidebar-section-label" style={{ padding: '10px 12px 6px', color: 'var(--muted)', background: 'var(--surface-2)' }}>
            All crops
          </div>
          {CROPS.map((crop) => (
            <button
              key={crop.id}
              type="button"
              className={`crop-picker-item ${crop.id === selected.id ? 'active' : ''}`}
              onClick={() => setParams({ crop: crop.id })}
            >
              <span className={COVERAGE_CLASS[crop.coverage]} />
              <span style={{ flex: 1 }}>
                {crop.label}
                <span className="sci">{crop.scientificName}</span>
              </span>
              <span className="count">{crop.classes.length}</span>
              {crop.modelStatus === 'live' ? (
                <CheckCircle2 size={13} style={{ color: 'var(--teal)' }} />
              ) : null}
            </button>
          ))}
        </aside>

        <section className="card card-pad">
          <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div className="row" style={{ gap: 8 }}>
                <h2 style={{ fontSize: 22 }}>{selected.label}</h2>
                {selected.modelStatus === 'live' ? (
                  <span className="badge badge-verified"><CheckCircle2 /> Model live</span>
                ) : (
                  <span className="badge badge-unlabeled">Model queued</span>
                )}
              </div>
              <div className="tiny muted" style={{ fontStyle: 'italic', marginTop: 2 }}>{selected.scientificName}</div>
              <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                <span className={`badge ${selected.coverage === 'strong' ? 'badge-verified' : selected.coverage === 'partial' ? 'badge-beta' : 'badge-unusable'}`}>
                  {coverageLabel(selected.coverage)}
                </span>
                <span className="badge badge-neutral">{selected.classes.length} classes</span>
                {selected.verifiedClasses ? <span className="badge badge-verified">{selected.verifiedClasses} verified</span> : null}
                {selected.betaClasses ? <span className="badge badge-beta">{selected.betaClasses} beta</span> : null}
                {selected.unsupportedClasses ? <span className="badge badge-unlabeled">{selected.unsupportedClasses} unsupported</span> : null}
              </div>
            </div>
            <div className="tabs">
              <button type="button" className={`tab ${tab === 'classes' ? 'active' : ''}`} onClick={() => setTab('classes')}>
                Classes
              </button>
              <button type="button" className={`tab ${tab === 'dataset' ? 'active' : ''}`} onClick={() => setTab('dataset')}>
                Evidence
              </button>
            </div>
          </div>

          <div className="divider" />

          {tab === 'classes' ? (
            <>
              {selected.modelStatus !== 'live' ? (
                <div className="upload-note" style={{ marginBottom: 12 }}>
                  <CircleAlert />
                  <span>
                    No validated classifier for {selected.label}. Every class below is marked
                    unsupported, which means the app will not predict it. Photos are stored,
                    quality-checked and can be manually labelled and exported.
                  </span>
                </div>
              ) : (
                <div className="upload-note" style={{ marginBottom: 12, background: 'var(--teal-bg)', color: 'var(--teal)' }}>
                  <ShieldCheck />
                  <span>
                    Only classes with a model index can be predicted. Confidence and margin
                    thresholds gate every result; weak results become <strong>Needs review</strong>.
                    Leaf Smut is present in the taxonomy but disabled because public training labels
                    are corrupted.
                  </span>
                </div>
              )}
              <div className="class-list">
                {selected.classes.map((cls) => (
                  <div className="class-row" key={cls.id}>
                    <span style={{ width: 8 }}>
                      {cls.support === 'verified' ? (
                        <CheckCircle2 size={14} style={{ color: 'var(--teal)' }} />
                      ) : cls.support === 'beta' ? (
                        <CircleAlert size={14} style={{ color: 'var(--amber)' }} />
                      ) : (
                        <XCircle size={14} style={{ color: 'var(--muted-2)' }} />
                      )}
                    </span>
                    <div className="class-name">
                      <strong>{cls.label}</strong>
                      <span>{cls.causalAgent} · {cls.pathogenType}</span>
                      {cls.supportNote ? <span style={{ fontSize: 10.5, color: 'var(--amber)' }}>{cls.supportNote}</span> : null}
                    </div>
                    {cls.metrics ? (
                      <div className="class-metric">
                        F1 {(cls.metrics.f1 * 100).toFixed(1)}%
                        <br />
                        n={cls.metrics.support}
                      </div>
                    ) : (
                      <div className="class-metric">not trained</div>
                    )}
                    <SupportBadge support={cls.support} />
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="stack">
              <div className="upload-note" style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}>
                <Database />
                <span>
                  <strong>Public dataset audit.</strong> {selected.datasetNote}
                </span>
              </div>
              <div className="grid-2">
                <div>
                  <div className="eyebrow" style={{ marginBottom: 6 }}>Coverage verdict</div>
                  <div className="row" style={{ gap: 8 }}>
                    <span className={COVERAGE_CLASS[selected.coverage]} />
                    <strong>{coverageLabel(selected.coverage)}</strong>
                  </div>
                  <p className="tiny muted" style={{ marginTop: 8, lineHeight: 1.55 }}>
                    Coverage is a dataset audit, not an accuracy claim. Classes can have public
                    images and still need field validation before release.
                  </p>
                </div>
                <div>
                  <div className="eyebrow" style={{ marginBottom: 6 }}>Model status</div>
                  <div className="row" style={{ gap: 8 }}>
                    <span className={`status-dot ${selected.modelStatus === 'live' ? 'green' : 'amber'}`} />
                    <strong>{selected.modelStatus === 'live' ? 'Live on-device' : 'Queued for training'}</strong>
                  </div>
                  <p className="tiny muted" style={{ marginTop: 8, lineHeight: 1.55 }}>
                    {selected.modelStatus === 'live'
                      ? 'Classification runs locally in a Web Worker. No photos leave this device.'
                      : 'Until a model passes field validation, these classes are never predicted automatically.'}
                  </p>
                </div>
              </div>
              <div className="divider" />
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Distinguishing traits</div>
                <p className="fine" style={{ lineHeight: 1.6 }}>{selected.distinguishingTraits}</p>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <div className="section-head">
          <h2>Coverage across 37 crops</h2>
          <span className="spacer" />
          <span className="pill"><span className="pill-dot" /> {strong} strong</span>
          <span className="pill"><span className="pill-dot amber" /> {partial} partial</span>
          <span className="pill"><span className="pill-dot red" /> {gap} gap</span>
        </div>
        <div className="coverage-grid">
          {CROPS.map((crop) => (
            <button
              key={crop.id}
              type="button"
              className={`crop-card ${crop.id === selected.id ? 'active' : ''}`}
              onClick={() => {
                setParams({ crop: crop.id });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <div className="crop-card-head">
                <h3>{crop.label}</h3>
                <span className={COVERAGE_CLASS[crop.coverage]} />
              </div>
              <div className="sci">{crop.scientificName}</div>
              <div className="crop-card-footer">
                <span>{crop.classes.length} classes</span>
                <span style={{ opacity: 0.4 }}>·</span>
                <span>{coverageLabel(crop.coverage)}</span>
                <span style={{ marginLeft: 'auto' }}>
                  {crop.modelStatus === 'live' ? (
                    <span className="badge badge-verified">Live</span>
                  ) : (
                    <span className="badge badge-unlabeled">Queued</span>
                  )}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <div className="section-head">
          <h2>Model card & limitations</h2>
          <span className="spacer" />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const rows = ALL_CLASSES.filter((c) => c.cropId === 'rice' && c.metrics)
                .map((c) => `${c.label}\t${c.support}\t${(c.metrics!.f1 * 100).toFixed(1)}%\t${c.metrics!.support}`)
                .join('\n');
              void navigator.clipboard
                ?.writeText(
                  `LeafOpen model card\n${RICE_MODEL.name} v${RICE_MODEL.version}\nHeld-out accuracy ${(RICE_MODEL.heldOutAccuracy * 100).toFixed(2)}% | macro F1 ${(RICE_MODEL.heldOutMacroF1 * 100).toFixed(2)}% | n=${RICE_MODEL.heldOutImages}\n\nClass\tGate\tTest F1\tSupport\n${rows}`,
                )
                .then(() => toast('Model card metrics copied.', 'success'))
                .catch(() => toast('Could not copy to the clipboard.', 'error'));
            }}
          >
            <BarChart3 /> Copy metrics
          </button>
        </div>
        <div className="grid-2">
          <div className="reason-list">
            <div className="reason">
              <Microscope />
              <span>
                Held-out accuracy {percent(RICE_MODEL.heldOutAccuracy, 1)} and macro-F1{' '}
                {percent(RICE_MODEL.heldOutMacroF1, 1)} on {RICE_MODEL.heldOutImages.toLocaleString()}{' '}
                images, using a group-aware split so augmented copies of one leaf cannot cross
                train/test.
              </span>
            </div>
            <div className="reason">
              <CircleAlert />
              <span>
                Rare classes have only 15 held-out images. They are beta: usable for counting with
                review, not for a publication claim.
              </span>
            </div>
            <div className="reason">
              <Leaf />
              <span>
                Leaf Smut is disabled because the public training set contains mislabelled blast
                images under that name. A real Leaf Smut class requires new, verified data.
              </span>
            </div>
            <div className="reason">
              <Cpu />
              <span>
                Lab-to-field accuracy will drop. Field benchmark results against the user's Drive
                folders and public field datasets are stored in the repository, not invented here.
              </span>
            </div>
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Class metric table</div>
            <div className="table-wrap" style={{ maxHeight: 310, overflow: 'auto' }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Gate</th>
                    <th style={{ textAlign: 'right' }}>F1</th>
                    <th style={{ textAlign: 'right' }}>n</th>
                  </tr>
                </thead>
                <tbody>
                  {riceClasses.map((cls) => (
                    <tr key={cls.id}>
                      <td>{cls.label}</td>
                      <td><SupportBadge support={cls.support} /></td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {cls.metrics ? `${(cls.metrics.f1 * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>{cls.metrics?.support ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
              <Link to="/models?crop=rice" className="link tiny">
                Rice taxonomy <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <div className="section-head">
          <h2>How support is gated</h2>
          <span className="spacer" />
          <span className="badge badge-outline">deterministic rules</span>
        </div>
        <div className="grid-3">
          <div>
            <div className="row" style={{ gap: 6, marginBottom: 6 }}>
              <CheckCircle2 size={15} style={{ color: 'var(--teal)' }} />
              <strong style={{ fontSize: 13 }}>Verified</strong>
            </div>
            <p className="tiny muted" style={{ lineHeight: 1.55 }}>
              Class has ≥50 held-out images and F1 ≥ 90%. Prediction must clear the confidence and
              margin thresholds and the image must pass quality checks.
            </p>
          </div>
          <div>
            <div className="row" style={{ gap: 6, marginBottom: 6 }}>
              <CircleAlert size={15} style={{ color: 'var(--amber)' }} />
              <strong style={{ fontSize: 13 }}>Beta</strong>
            </div>
            <p className="tiny muted" style={{ lineHeight: 1.55 }}>
              Class has weak held-out support (for example 15 images) or a known label caveat. It is
              predicted but always marked beta and flagged for review before export.
            </p>
          </div>
          <div>
            <div className="row" style={{ gap: 6, marginBottom: 6 }}>
              <XCircle size={15} style={{ color: 'var(--muted-2)' }} />
              <strong style={{ fontSize: 13 }}>Unsupported</strong>
            </div>
            <p className="tiny muted" style={{ lineHeight: 1.55 }}>
              No model output exists for the class, or the training labels are known to be corrupt.
              Images are stored and can receive manual labels; the app must not invent a prediction.
            </p>
          </div>
        </div>
      </section>

      {model.status === 'loading' ? (
        <div className="card card-pad" style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Spinner dark />
          <span className="fine">Loading the on-device model in a worker…</span>
        </div>
      ) : null}
    </>
  );
}

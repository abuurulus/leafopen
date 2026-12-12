import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileImage,
  ImageOff,
  Images,
  Info,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../state/app';
import { CROPS_BY_ID, getCrop } from '../data/taxonomy';
import type { Sample, SampleStatus } from '../types';
import { counted, statsFromSamples } from '../types';
import { getSampleFile } from '../lib/db';
import { ConfidenceBars, EmptyState, Spinner, StatusBadge, SupportBadge, QualityChip, toast, ConfirmDialog } from '../components/ui';
import { LabelModal } from '../components/LabelModal';
import { excludedPatch, sampleClassLabel, sampleCropLabel } from '../lib/sample-actions';
import { blockFlags } from '../lib/journal';
import { formatDateTime, percent } from '../lib/format';
import { formatBytes } from '../lib/pipeline';

const FILTERS: { id: 'all' | SampleStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'verified', label: 'Verified' },
  { id: 'beta', label: 'Beta' },
  { id: 'review', label: 'Needs review' },
  { id: 'manual', label: 'Manual' },
  { id: 'unusable', label: 'Unusable' },
  { id: 'unlabeled', label: 'Needs model' },
];

const PAGE_SIZE = 48;

function statusCount(samples: Sample[], status: 'all' | SampleStatus): number {
  if (status === 'all') return samples.length;
  return samples.filter((s) => s.status === status).length;
}

export function LibraryPage() {
  const samples = useApp((s) => s.samples);
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const session = sessions.find((s) => s.id === currentSessionId);
  const crop = session ? getCrop(session.cropId) : undefined;
  const [filter, setFilter] = useState<'all' | SampleStatus>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const stats = useMemo(() => statsFromSamples(samples), [samples]);
  const labelledCount = useMemo(
    () =>
      samples.filter(
        (sample) =>
          !sample.excluded &&
          (sample.status === 'verified' || sample.status === 'beta' || sample.status === 'manual'),
      ).length,
    [samples],
  );
  const attentionCount = useMemo(
    () =>
      samples.filter(
        (sample) => !sample.excluded && (sample.status === 'review' || sample.status === 'unusable'),
      ).length,
    [samples],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return samples.filter((sample) => {
      if (filter !== 'all' && sample.status !== filter) return false;
      if (onlyDuplicates && !sample.duplicate.exact) return false;
      if (onlyFlagged && !sample.journal.some((f) => f.severity === 'block' || f.severity === 'warn')) return false;
      if (!q) return true;
      const haystack = [
        sample.fileName,
        sampleClassLabel(sample),
        sampleCropLabel(sample),
        sample.manual?.note ?? '',
        sample.note ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [samples, filter, query, onlyDuplicates, onlyFlagged]);

  const shown = filtered.slice(0, limit);

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">
            Session library · {session?.name ?? 'No session'}
          </div>
          <h1 className="display">
            Every photo, <em>accounted for.</em>
          </h1>
          <p className="page-sub">
            {session ? (
              <>
                {crop?.label} · {stats.total} images · {labelledCount}{' '}
                counted with a label · {attentionCount}{' '}
                {attentionCount === 1 ? 'needs' : 'need'} attention.
              </>
            ) : (
              'No active session.'
            )}
          </p>
        </div>
        <div className="page-actions">
          <Link to="/capture" className="btn btn-secondary">
            <Camera /> Capture
          </Link>
          <Link to="/journal" className="btn btn-primary">
            <Download /> Export
          </Link>
        </div>
      </div>

      <div className="filter-bar">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`chip ${filter === item.id ? 'active' : ''}`}
            onClick={() => {
              setFilter(item.id);
              setLimit(PAGE_SIZE);
            }}
          >
            {item.label}
            <span className="chip-count">{statusCount(samples, item.id)}</span>
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <label className="chip" style={{ cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={onlyDuplicates}
            onChange={(e) => {
              setOnlyDuplicates(e.target.checked);
              setLimit(PAGE_SIZE);
            }}
            style={{ accentColor: 'var(--green-700)' }}
          />
          Exact duplicates
        </label>
        <label className="chip" style={{ cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={onlyFlagged}
            onChange={(e) => {
              setOnlyFlagged(e.target.checked);
              setLimit(PAGE_SIZE);
            }}
            style={{ accentColor: 'var(--green-700)' }}
          />
          QC flagged
        </label>
        <div className="search">
          <Search />
          <input
            className="input"
            placeholder="Search file, label, note…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE_SIZE);
            }}
          />
        </div>
      </div>

      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <span className="tiny muted">
          Showing {shown.length} of {filtered.length} filtered images · {counted(samples).length} counted
          in totals
        </span>
        {filtered.length !== samples.length ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setFilter('all');
              setQuery('');
              setOnlyDuplicates(false);
              setOnlyFlagged(false);
            }}
          >
            <X /> Clear filters
          </button>
        ) : null}
      </div>

      {shown.length ? (
        <>
          <div className="library-grid">
            {shown.map((sample) => (
              <Link to={`/library/${sample.id}`} key={sample.id} className="sample-card">
                <div className="sample-thumb">
                  {sample.thumbnail ? (
                    <img src={sample.thumbnail} alt={sample.fileName} loading="lazy" />
                  ) : (
                    <div style={{ display: 'grid', placeItems: 'center', height: '100%', color: 'var(--muted-2)' }}>
                      <ImageOff size={22} />
                    </div>
                  )}
                  {sample.excluded ? (
                    <span className="sample-flag" style={{ background: 'rgba(120,40,35,0.8)' }}>
                      <Ban size={10} /> Excluded
                    </span>
                  ) : sample.duplicate.exact ? (
                    <span className="sample-flag">
                      <Info size={10} /> Duplicate
                    </span>
                  ) : sample.status === 'review' ? (
                    <span className="sample-flag" style={{ background: 'rgba(40,60,120,0.8)' }}>
                      <AlertTriangle size={10} /> Review
                    </span>
                  ) : null}
                  {sample.status === 'verified' || sample.status === 'manual' ? (
                    <span className="sample-check">
                      <Check />
                    </span>
                  ) : null}
                </div>
                <div className="sample-body">
                  <div className="sample-title">{sampleClassLabel(sample)}</div>
                  <div className="sample-sub">
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {sampleCropLabel(sample)}
                    </span>
                    <span className="conf">
                      {sample.prediction ? percent(sample.prediction.confidence) : 'manual'}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
          {filtered.length > shown.length ? (
            <div className="load-more">
              <button type="button" className="btn btn-secondary" onClick={() => setLimit((v) => v + PAGE_SIZE)}>
                Load {Math.min(PAGE_SIZE, filtered.length - shown.length)} more
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="card">
          <EmptyState
            icon={<Images />}
            title={samples.length ? 'No images match these filters' : 'The library is empty'}
            action={
              samples.length ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setFilter('all');
                    setQuery('');
                    setOnlyDuplicates(false);
                    setOnlyFlagged(false);
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <Link to="/capture" className="btn btn-primary btn-sm" style={{ marginTop: 6 }}>
                  <Camera /> Take the first photo
                </Link>
              )
            }
          >
            {samples.length
              ? 'Try clearing the status, duplicate or search filters.'
              : 'Capture or import photos to start counting and quality-checking this session.'}
          </EmptyState>
        </div>
      )}
    </>
  );
}

export function ImageDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const samples = useApp((s) => s.samples);
  const updateSample = useApp((s) => s.updateSample);
  const removeSample = useApp((s) => s.removeSample);
  const sample = samples.find((s) => s.id === id);
  const [url, setUrl] = useState<string | null>(null);
  const [labelOpen, setLabelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const index = samples.findIndex((s) => s.id === id);
  const prev = index > 0 ? samples[index - 1] : undefined;
  const next = index >= 0 && index < samples.length - 1 ? samples[index + 1] : undefined;

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (!id) return;
    getSampleFile(id).then((blob) => {
      if (!active || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') navigate('/library');
      if (event.key === 'ArrowLeft' && prev) navigate(`/library/${prev.id}`);
      if (event.key === 'ArrowRight' && next) navigate(`/library/${next.id}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, prev, next]);

  if (!sample) {
    return (
      <div className="card" style={{ marginTop: 24 }}>
        <EmptyState
          icon={<FileImage />}
          title="Image not found"
          action={
            <Link to="/library" className="btn btn-secondary btn-sm">
              Back to library
            </Link>
          }
        >
          It may have been deleted from this device.
        </EmptyState>
      </div>
    );
  }

  const crop = getCrop(sample.manual?.cropId ?? sample.prediction?.cropId ?? sample.cropScope);
  const blocked = blockFlags(sample);

  const exclude = async () => {
    await updateSample(sample.id, excludedPatch(sample, !sample.excluded));
    toast(sample.excluded ? 'Image restored to counts.' : 'Excluded from counts and default exports.', 'info');
  };

  const remove = async () => {
    setBusy(true);
    try {
      await removeSample(sample.id);
      toast('Image deleted from this device.', 'success');
      navigate('/library');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head" style={{ marginBottom: 14 }}>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="icon-btn" onClick={() => navigate('/library')} aria-label="Back to library">
            <ArrowLeft />
          </button>
          <div>
            <div className="eyebrow">Image detail</div>
            <h1 style={{ fontSize: 22, marginTop: 3 }}>{sample.fileName}</h1>
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setLabelOpen(true)}>
            <Tag /> {sample.manual ? 'Edit label' : 'Correct label'}
          </button>
          <button type="button" className={`btn ${sample.excluded ? 'btn-secondary' : 'btn-ghost'}`} onClick={() => void exclude()}>
            <Ban /> {sample.excluded ? 'Restore to counts' : 'Exclude'}
          </button>
          <button type="button" className="btn btn-danger" onClick={() => setDeleteOpen(true)}>
            <Trash2 /> Delete
          </button>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card" style={{ overflow: 'hidden', background: '#071a13' }}>
          <div style={{ minHeight: 420, display: 'grid', placeItems: 'center', maxHeight: '70vh' }}>
            {url ? (
              <img src={url} alt={sample.fileName} style={{ maxHeight: '70vh', width: '100%', objectFit: 'contain' }} />
            ) : (
              <Spinner />
            )}
          </div>
          <div className="camera-meta" style={{ background: 'var(--surface)', color: 'var(--muted)', borderTop: '1px solid var(--line)' }}>
            <span>
              {sample.width}×{sample.height} · {formatBytes(sample.size)} · {sample.mime}
            </span>
            <span className="row" style={{ gap: 4 }}>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 27, height: 27 }}
                disabled={!prev}
                onClick={() => prev && navigate(`/library/${prev.id}`)}
                aria-label="Previous image"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 27, height: 27 }}
                disabled={!next}
                onClick={() => next && navigate(`/library/${next.id}`)}
                aria-label="Next image"
              >
                <ChevronRight size={14} />
              </button>
            </span>
          </div>
        </section>

        <aside className="stack">
          <section className="card card-pad">
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <StatusBadge status={sample.status} />
              <QualityChip level={sample.quality.level} />
              {sample.duplicate.exact ? <span className="badge badge-beta">Exact duplicate</span> : null}
              {sample.excluded ? <span className="badge badge-unusable">Excluded</span> : null}
            </div>
            <h2 style={{ fontSize: 20, marginTop: 10 }}>
              {sampleClassLabel(sample)}
            </h2>
            <div className="tiny muted" style={{ marginTop: 3 }}>
              {sampleCropLabel(sample)}
              {sample.prediction ? ` · model ${sample.prediction.modelVersion}` : sample.manual ? ' · human label' : ''}
            </div>

            {sample.prediction ? (
              <>
                <div className="row-between" style={{ marginTop: 16 }}>
                  <span className="eyebrow">Confidence</span>
                  <span className="mono" style={{ fontSize: 18 }}>{percent(sample.prediction.confidence, 1)}</span>
                </div>
                <ConfidenceBars top={sample.prediction.top} />
                <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  <SupportBadge support={sample.prediction.support} />
                  <span className="badge badge-neutral">margin {percent(sample.prediction.margin, 1)}</span>
                  <span className="badge badge-neutral">{(sample.prediction.latencyMs / 1000).toFixed(2)}s</span>
                  {sample.prediction.usedFocusCrop ? (
                    <span className="badge badge-outline">front-leaf crop</span>
                  ) : null}
                </div>
                {sample.prediction.reasons.length ? (
                  <div className="reason-list">
                    {sample.prediction.reasons.map((reason) => (
                      <div className="reason" key={reason}>
                        <Info />
                        {reason}
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="upload-note" style={{ marginTop: 14 }}>
                <Sparkles />
                <span>
                  {crop?.modelStatus === 'live'
                    ? 'No model prediction was stored for this image. The capture may have been flagged unusable or the model failed; check the quality section.'
                    : `No validated ${crop?.label ?? ''} model yet. Add a manual label; it will appear in the export with a human-reviewed marker.`}
                </span>
              </div>
            )}
          </section>

          {sample.manual ? (
            <section className="card card-pad">
              <div className="section-head">
                <h2>Human label</h2>
                <span className="spacer" />
                <span className="badge badge-manual">Reviewed</span>
              </div>
              <div className="meta-grid">
                <div className="meta-item">
                  <span>Crop</span>
                  <strong>{CROPS_BY_ID.get(sample.manual.cropId)?.label ?? sample.manual.cropId}</strong>
                </div>
                <div className="meta-item">
                  <span>Class</span>
                  <strong>{sample.manual.label}</strong>
                </div>
                <div className="meta-item">
                  <span>Type</span>
                  <strong>{sample.manual.pathogenType}</strong>
                </div>
                <div className="meta-item">
                  <span>Note</span>
                  <strong>{sample.manual.note ?? sample.note ?? '—'}</strong>
                </div>
              </div>
            </section>
          ) : null}

          <section className="card card-pad">
            <div className="section-head">
              <h2>Quality checks</h2>
              <span className="spacer" />
              <span className="badge badge-outline">
                blur {sample.quality.blurScore.toFixed(0)}
              </span>
            </div>
            <div className="meta-grid">
              <div className="meta-item">
                <span>Exposure</span>
                <strong>{sample.quality.meanLuma.toFixed(0)} / 255</strong>
              </div>
              <div className="meta-item">
                <span>Green leaf</span>
                <strong>{percent(sample.quality.greenFraction)}</strong>
              </div>
              <div className="meta-item">
                <span>Glare</span>
                <strong>{percent(sample.quality.glareFraction, 1)}</strong>
              </div>
              <div className="meta-item">
                <span>Capture</span>
                <strong>{formatDateTime(sample.createdAt)}</strong>
              </div>
            </div>
            {sample.quality.issues.length ? (
              <div style={{ marginTop: 12 }}>
                {sample.quality.issues.map((issue) => (
                  <div className="issue-row" key={issue.code}>
                    {issue.severity === 'bad' ? (
                      <X size={14} style={{ color: 'var(--red)' }} />
                    ) : issue.severity === 'warn' ? (
                      <AlertTriangle size={14} style={{ color: 'var(--amber)' }} />
                    ) : (
                      <Info size={14} style={{ color: 'var(--blue)' }} />
                    )}
                    <div className="issue-copy">
                      <strong>{issue.label}</strong>
                      <span>{issue.detail}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="tiny muted" style={{ marginTop: 8 }}>
                No quality issues detected. This is a heuristic check, not a guarantee.
              </p>
            )}
          </section>

          <section className="card card-pad">
            <div className="section-head">
              <h2>Journal flags</h2>
              <span className="spacer" />
              {blocked.length ? (
                <span className="badge badge-unusable">{blocked.length} blocking</span>
              ) : (
                <span className="badge badge-verified">
                  <ShieldCheck /> No blocks
                </span>
              )}
            </div>
            {sample.journal.length ? (
              sample.journal.map((flag) => (
                <div className="issue-row" key={`${flag.code}-${flag.severity}`}>
                  {flag.severity === 'block' ? (
                    <CircleAlert size={14} style={{ color: 'var(--red)' }} />
                  ) : flag.severity === 'warn' ? (
                    <AlertTriangle size={14} style={{ color: 'var(--amber)' }} />
                  ) : (
                    <CheckCircle2 size={14} style={{ color: 'var(--teal)' }} />
                  )}
                  <div className="issue-copy">
                    <strong>{flag.label}</strong>
                    <span>{flag.detail}</span>
                  </div>
                </div>
              ))
            ) : (
              <p className="tiny muted">No flags.</p>
            )}
            <div className="upload-note" style={{ marginTop: 10, background: 'var(--surface-2)', color: 'var(--ink-2)' }}>
              <Info />
              <span>
                Journal flags are publication-risk heuristics. They help you check files; they do
                not guarantee or deny acceptance by any journal.
              </span>
            </div>
          </section>

          <section className="card card-pad">
            <div className="section-head">
              <h2>File integrity</h2>
            </div>
            <div className="meta-grid">
              <div className="meta-item">
                <span>SHA-256</span>
                <strong className="mono" style={{ fontSize: 9.5, wordBreak: 'break-all' }}>{sample.sha256}</strong>
              </div>
              <div className="meta-item">
                <span>Perceptual hash</span>
                <strong className="mono" style={{ fontSize: 9.5, wordBreak: 'break-all' }}>{sample.pHash || '—'}</strong>
              </div>
              <div className="meta-item">
                <span>Source</span>
                <strong>{sample.source}</strong>
              </div>
              <div className="meta-item">
                <span>EXIF</span>
                <strong>
                  {sample.exif
                    ? [sample.exif.cameraMake, sample.exif.cameraModel, sample.exif.software]
                        .filter(Boolean)
                        .join(' · ') || 'Present'
                    : 'None found'}
                </strong>
              </div>
            </div>
            <div className="detail-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void exclude()}>
                <Ban /> {sample.excluded ? 'Restore' : 'Exclude from counts'}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLabelOpen(true)}>
                <Tag /> {sample.manual ? 'Change manual label' : 'Add manual label'}
              </button>
            </div>
          </section>
        </aside>
      </div>

      <LabelModal open={labelOpen} onClose={() => setLabelOpen(false)} sample={sample} />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void remove()}
        busy={busy}
        title="Delete this image?"
        message="The photo and its metadata will be removed from this device. This cannot be undone. If you only want to omit it from counts and exports, use Exclude instead."
        confirmLabel="Delete image"
        danger
      />
    </>
  );
}

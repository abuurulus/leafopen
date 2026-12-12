import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  FileImage,
  FolderUp,
  Images,
  Info,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../state/app';
import { useModel } from '../state/model';
import { getCrop } from '../data/taxonomy';
import { DuplicateIndex, formatBytes, processImage } from '../lib/pipeline';
import { statsFromSamples } from '../types';
import type { Sample } from '../types';
import { EmptyState, Spinner, StatusBadge, toast } from '../components/ui';
import { classCounts } from '../lib/export';

type QueueStatus = 'queued' | 'processing' | 'done' | 'error';

interface QueueItem {
  id: string;
  file: File;
  status: QueueStatus;
  sample?: Sample;
  error?: string;
}

const IMAGE_RE = /\.(jpe?g|png|webp|avif|heic|heif|bmp|gif)$/i;

export function UploadPage() {
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const samples = useApp((s) => s.samples);
  const settings = useApp((s) => s.settings);
  const addSample = useApp((s) => s.addSample);
  const refreshSamples = useApp((s) => s.refreshSamples);
  const model = useModel();

  const session = sessions.find((s) => s.id === currentSessionId);
  const crop = session ? getCrop(session.cropId) : undefined;
  const live = crop?.modelStatus === 'live';

  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [running, setRunning] = useState(false);
  const [drag, setDrag] = useState(false);
  const cancelRef = useRef(false);
  const duplicateIndexRef = useRef<DuplicateIndex | null>(null);

  const stats = useMemo(() => statsFromSamples(samples), [samples]);
  const counts = useMemo(() => classCounts(samples), [samples]);

  const progress = useMemo(() => {
    const total = queue.length;
    const done = queue.filter((q) => q.status === 'done' || q.status === 'error').length;
    const failed = queue.filter((q) => q.status === 'error').length;
    const unusable = queue.filter((q) => q.sample?.status === 'unusable').length;
    const duplicates = queue.filter((q) => q.sample?.duplicate.exact).length;
    const classified = queue.filter(
      (q) => q.sample && (q.sample.status === 'verified' || q.sample.status === 'beta'),
    ).length;
    const review = queue.filter((q) => q.sample?.status === 'review').length;
    return {
      total,
      done,
      failed,
      unusable,
      duplicates,
      classified,
      review,
      percent: total ? Math.round((done / total) * 100) : 0,
      bytes: queue.reduce((acc, q) => acc + q.file.size, 0),
    };
  }, [queue]);

  const enqueue = useCallback((files: FileList | File[]) => {
    const list = [...files].filter((file) => file.type.startsWith('image/') || IMAGE_RE.test(file.name));
    const skipped = [...files].length - list.length;
    if (skipped > 0) {
      toast(`${skipped} non-image ${skipped === 1 ? 'file was' : 'files were'} skipped.`, 'info');
    }
    if (!list.length) return;
    setQueue((prev) => [
      ...prev,
      ...list.map((file) => ({
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        status: 'queued' as const,
      })),
    ]);
    toast(`${list.length} ${list.length === 1 ? 'image' : 'images'} queued.`, 'success');
  }, []);

  const run = async () => {
    if (!session || running) return;
    const pending = queue.filter((q) => q.status === 'queued');
    if (!pending.length) {
      toast('Nothing queued. Add photos first.', 'info');
      return;
    }
    if (live && model.status !== 'ready') {
      toast('The on-device model is still loading. It will start automatically.', 'info');
      void model.load();
    }
    cancelRef.current = false;
    setRunning(true);
    duplicateIndexRef.current = new DuplicateIndex(samples, settings.nearDuplicateDistance);
    let ok = 0;
    let failed = 0;

    try {
      for (const item of pending) {
        if (cancelRef.current) {
          setQueue((prev) =>
            prev.map((q) => (q.status === 'queued' ? { ...q, status: 'queued' } : q)),
          );
          break;
        }
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'processing' } : q)),
        );
        try {
          const result = await processImage({
            file: item.file,
            sessionId: session.id,
            cropScope: crop?.id ?? session.cropId,
            settings,
            source: 'upload',
            duplicates: duplicateIndexRef.current!,
            priority: 'batch',
          });
          await addSample(result.sample, result.blob);
          ok++;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id ? { ...q, status: 'done', sample: result.sample } : q,
            ),
          );
        } catch (error) {
          failed++;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'error',
                    error: error instanceof Error ? error.message : 'Unknown processing error',
                  }
                : q,
            ),
          );
        }
      }
    } finally {
      setRunning(false);
      void refreshSamples();
    }

    if (cancelRef.current) {
      toast(`Upload stopped. ${ok} processed before stopping.`, 'info');
    } else if (failed) {
      toast(`Finished ${ok} images; ${failed} failed — reasons are listed in the queue.`, 'error');
    } else {
      toast(`Processed ${ok} images. Counts updated.`, 'success');
    }
  };

  const removeItem = (id: string) => {
    setQueue((prev) => prev.filter((q) => q.id !== id || q.status === 'processing'));
  };

  const clearFinished = () => {
    setQueue((prev) => prev.filter((q) => q.status === 'queued'));
  };

  if (!session) return null;

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">Bulk upload · {crop?.label ?? session.cropId}</div>
          <h1 className="display">
            Import the whole <em>field folder.</em>
          </h1>
          <p className="page-sub">
            Drop 500–2,000 photos. Each file is decoded, quality-checked, hashed and classified
            on-device. Failures show their real reason; nothing is silently dropped.
          </p>
        </div>
        <div className="page-actions">
          {queue.some((q) => q.status === 'done' || q.status === 'error') ? (
            <button type="button" className="btn btn-secondary" onClick={clearFinished} disabled={running}>
              Clear finished
            </button>
          ) : null}
          {running ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                cancelRef.current = true;
              }}
            >
              <X /> Stop after current
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void run()}
              disabled={!queue.some((q) => q.status === 'queued')}
            >
              <UploadCloud /> Process queue
            </button>
          )}
        </div>
      </div>

      <div className="upload-capacity card card-pad" style={{ marginBottom: 14, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <ShieldCheck size={18} style={{ color: 'var(--green-700)', flex: 'none', marginTop: 2 }} />
        <div className="fine" style={{ lineHeight: 1.55 }}>
          <strong>Everything stays on this device.</strong>{' '}
          {live ? (
            <>
              The {crop?.label} classifier runs in a worker; {stats.total} images and{' '}
              {formatBytes(samples.reduce((a, s) => a + s.size, 0))} are stored locally.
            </>
          ) : (
            <>
              This crop has no validated model yet. Photos are still quality-checked, deduplicated
              and stored for manual labels and journal export.
            </>
          )}{' '}
          Exact re-uploads are flagged but <em>never</em> auto-skipped — you decide.
        </div>
      </div>

      <div
        className={`dropzone ${drag ? 'drag' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDrag(false);
          enqueue(event.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
        }}
      >
        <div className="dropzone-icon">
          <FolderUp />
        </div>
        <h3>Drop photos or a folder</h3>
        <p>
          JPEG, PNG, WebP, AVIF. HEIC files are accepted but shown as unreadable when the browser
          cannot decode them. Duplicate bytes are flagged, not skipped.
        </p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={(event) => {
              event.stopPropagation();
              inputRef.current?.click();
            }}
          >
            <Images /> Choose photos
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={(event) => {
              event.stopPropagation();
              folderRef.current?.click();
            }}
          >
            <FolderUp /> Choose folder
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(event) => {
            if (event.target.files) enqueue(event.target.files);
            event.target.value = '';
          }}
        />
        <input
          ref={folderRef}
          type="file"
          multiple
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          style={{ display: 'none' }}
          onChange={(event) => {
            if (event.target.files) enqueue(event.target.files);
            event.target.value = '';
          }}
        />
      </div>

      {queue.length ? (
        <div className="grid-2" style={{ marginTop: 18 }}>
          <section className="card upload-progress">
            <div className="section-head">
              <h2>Processing</h2>
              <span className="spacer" />
              <span className="mono tiny muted">
                {progress.done}/{progress.total}
              </span>
            </div>
            <div className="progress-track">
              <span style={{ width: `${progress.percent}%` }} />
            </div>
            <div className="progress-stats">
              <div className="progress-stat">
                <strong>{progress.percent}%</strong>
                <span>Complete</span>
              </div>
              <div className="progress-stat">
                <strong>{progress.classified}</strong>
                <span>Model-labelled</span>
              </div>
              <div className="progress-stat">
                <strong>{progress.review}</strong>
                <span>Sent to review</span>
              </div>
              <div className="progress-stat">
                <strong>{progress.unusable + progress.failed}</strong>
                <span>Unreadable / failed</span>
              </div>
            </div>
            <div className="row" style={{ marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
              <span className="badge badge-outline">{formatBytes(progress.bytes)} total</span>
              <span className="badge badge-outline">{progress.duplicates} exact duplicates</span>
              {running ? (
                <span className="badge badge-review">
                  <Spinner dark /> Working
                </span>
              ) : progress.done === progress.total && progress.total ? (
                <span className="badge badge-verified">
                  <CheckCircle2 /> Finished
                </span>
              ) : null}
            </div>

            <div className="queue-table" style={{ marginTop: 14, borderTop: '1px solid var(--line)' }}>
              {queue.map((item) => (
                <div className="queue-row" key={item.id}>
                  {item.sample?.thumbnail ? (
                    <img className="queue-thumb" src={item.sample.thumbnail} alt="" loading="lazy" />
                  ) : (
                    <span className="queue-thumb" style={{ display: 'grid', placeItems: 'center', color: 'var(--muted)' }}>
                      <FileImage size={15} />
                    </span>
                  )}
                  <span className="queue-name" title={item.file.name}>
                    {item.file.name}
                    {item.sample?.duplicate.exact ? (
                      <span className="badge badge-beta" style={{ marginLeft: 6, height: 18, fontSize: 9 }}>
                        duplicate
                      </span>
                    ) : null}
                  </span>
                  <span className="queue-status">
                    {item.status === 'queued' ? (
                      <span className="badge badge-unlabeled">Queued</span>
                    ) : item.status === 'processing' ? (
                      <span className="badge badge-review">
                        <Spinner dark /> Reading
                      </span>
                    ) : item.status === 'error' ? (
                      <span className="badge badge-unusable" title={item.error}>
                        <AlertTriangle /> Error
                      </span>
                    ) : item.sample ? (
                      <StatusBadge status={item.sample.status} small />
                    ) : null}
                  </span>
                  {item.status === 'queued' && !running ? (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 27, height: 27, borderRadius: 7 }}
                      onClick={() => removeItem(item.id)}
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                </div>
              ))}
              {queue.some((q) => q.status === 'error') ? (
                <div className="upload-note" style={{ margin: 12, background: 'var(--red-bg)', color: '#8b403a' }}>
                  <CircleAlert />
                  <span>
                    Some files failed. Hover an error badge for the exact reason. Common causes:
                    HEIC not decodable by this browser, corrupt downloads, or a non-image file with an
                    image extension.
                  </span>
                </div>
              ) : null}
            </div>
          </section>

          <aside className="stack">
            <section className="card card-pad">
              <div className="section-head">
                <h2>Session counts</h2>
                <span className="spacer" />
                <Link to="/library" className="link tiny">
                  Library <ArrowRight size={13} />
                </Link>
              </div>
              {counts.length ? (
                counts.slice(0, 10).map((item) => (
                  <div className="capture-count-row" key={item.label}>
                    <span className={`status-dot ${item.status === 'beta' ? 'amber' : 'green'}`} />
                    <span className="name">{item.label}</span>
                    <span className="count">{item.count}</span>
                  </div>
                ))
              ) : (
                <EmptyState icon={<Images />} title="No images yet">
                  Imported photos appear in the session library and live counts immediately.
                </EmptyState>
              )}
              {counts.length > 10 ? (
                <div className="tiny muted" style={{ marginTop: 8 }}>
                  + {counts.length - 10} more classes
                </div>
              ) : null}
            </section>

            <section className="card card-pad">
              <div className="section-head">
                <h2>Before you press go</h2>
              </div>
              <div className="reason-list">
                <div className="reason">
                  <Info />
                  <span>
                    Keep the crop lock correct: every imported file is scoped to{' '}
                    <strong>{crop?.label ?? session.cropId}</strong>. Change it in the crop lock
                    dialog on the capture page.
                  </span>
                </div>
                <div className="reason">
                  <RefreshCw />
                  <span>
                    Processing runs one file at a time to keep the inference queue stable. A
                    1,000-image batch typically takes 6–15 minutes on a phone; you can keep the
                    screen open and stop after the current file at any time.
                  </span>
                </div>
                <div className="reason">
                  <AlertTriangle />
                  <span>
                    Images the model is unsure about are stored as <strong>Needs review</strong>, not
                    forced into a disease folder. That is intentional.
                  </span>
                </div>
              </div>
            </section>
          </aside>
        </div>
      ) : null}
    </>
  );
}

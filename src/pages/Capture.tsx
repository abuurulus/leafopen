import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Camera as CameraIcon,
  Check,
  ChevronRight,
  CircleAlert,
  Crosshair,
  FileImage,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Info,
  Leaf,
  Lock,
  RefreshCw,
  ScanLine,
  Sparkles,
  Sprout,
  SwitchCamera,
  Upload,
} from 'lucide-react';
import { useApp } from '../state/app';
import { useModel } from '../state/model';
import { CROPS, getCrop } from '../data/taxonomy';
import {
  ConfidenceBars,
  EmptyState,
  Modal,
  Spinner,
  StatusBadge,
  QualityChip,
  toast,
} from '../components/ui';
import { LabelModal } from '../components/LabelModal';
import { DuplicateIndex, processImage } from '../lib/pipeline';
import { analyzePixels } from '../lib/quality';
import { classCounts } from '../lib/export';
import { counted, statsFromSamples } from '../types';
import { formatBytes } from '../lib/pipeline';
import { sampleCropLabel } from '../lib/sample-actions';
import { relativeTime } from '../lib/format';

type CameraState = 'idle' | 'starting' | 'live' | 'error';
type Guide = { tone: 'good' | 'warn' | 'bad'; message: string } | null;

export function CapturePage() {
  const sessions = useApp((s) => s.sessions);
  const currentSessionId = useApp((s) => s.currentSessionId);
  const samples = useApp((s) => s.samples);
  const settings = useApp((s) => s.settings);
  const addSample = useApp((s) => s.addSample);
  const setCropLock = useApp((s) => s.setCropLock);
  const model = useModel();
  const session = sessions.find((s) => s.id === currentSessionId);
  const crop = session ? getCrop(session.cropId) : undefined;
  const live = crop?.modelStatus === 'live';

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const guideCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraState, setCameraState] = useState<CameraState>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  const [guide, setGuide] = useState<Guide>(null);
  const [lockOpen, setLockOpen] = useState(false);
  const [lockCropId, setLockCropId] = useState(session?.cropId ?? 'rice');
  const [lockThumb, setLockThumb] = useState<string | undefined>(undefined);
  const [labelOpen, setLabelOpen] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);

  const lastSample = useMemo(
    () => (lastId ? samples.find((s) => s.id === lastId) : undefined),
    [lastId, samples],
  );
  const counts = useMemo(() => classCounts(samples), [samples]);
  const stats = useMemo(() => statsFromSamples(samples), [samples]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = 'environment') => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setCameraError('Camera API is not available in this browser. Use the photo picker instead.');
        return;
      }
      setCameraState('starting');
      setCameraError(null);
      stopCamera();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraState('live');
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
        setTorchAvailable(Boolean(caps?.torch));
        setTorchOn(false);
      } catch (error) {
        const name = error instanceof DOMException ? error.name : '';
        let message = 'Could not start the camera.';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          message =
            'Camera permission was blocked. Allow camera access in your browser settings, then retry — or use the photo picker.';
        } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
          message = 'No rear camera was found. You can still import photos from this device.';
        } else if (name === 'NotReadableError') {
          message = 'The camera is busy in another app. Close it and retry.';
        }
        setCameraState('error');
        setCameraError(message);
      }
    },
    [stopCamera],
  );

  useEffect(() => {
    void startCamera('environment');
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  useEffect(() => {
    if (!settings.autoCaptureGuidance) {
      setGuide(null);
      return;
    }
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth) return;
      const canvas = guideCanvasRef.current ?? document.createElement('canvas');
      guideCanvasRef.current = canvas;
      const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(32, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(32, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const q = analyzePixels(pixels, canvas.width, canvas.height, video.videoWidth, video.videoHeight);
      if (q.level === 'bad') {
        const bad = q.issues.find((i) => i.severity === 'bad');
        setGuide({ tone: 'bad', message: bad?.label ?? 'Hold steady and improve light' });
      } else if (q.level === 'warn') {
        setGuide({ tone: 'warn', message: q.issues[0]?.label ?? 'Check focus and light' });
      } else {
        setGuide({ tone: 'good', message: 'Ready — fill the frame with one leaf' });
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [settings.autoCaptureGuidance, cameraState]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchAvailable) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn }] } as unknown as MediaTrackConstraints);
      setTorchOn((v) => !v);
    } catch {
      toast('Flashlight is not supported by this camera.', 'error');
    }
  };

  const grabFrame = (maxSize = 1280): Promise<Blob | null> =>
    new Promise((resolve) => {
      const video = videoRef.current;
      if (!video || !video.videoWidth) {
        resolve(null);
        return;
      }
      const scale = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.92);
    });

  const saveBlob = async (blob: Blob, fileName: string, source: 'camera' | 'upload') => {
    const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
    setCapturing(true);
    try {
      const duplicates = new DuplicateIndex(samples, settings.nearDuplicateDistance);
      const result = await processImage({
        file,
        sessionId: session!.id,
        cropScope: crop?.id ?? 'rice',
        settings,
        source,
        duplicates,
        priority: 'interactive',
      });
      await addSample(result.sample, result.blob);
      setLastId(result.sample.id);
      const status = result.sample.status;
      if (status === 'verified') toast('Captured — disease classified with high confidence.', 'success');
      else if (status === 'beta') toast('Captured — beta class. Review before publication.', 'info');
      else if (status === 'review') toast('Captured — sent to review instead of guessing.', 'info');
      else if (status === 'unusable')
        toast(`Stored but unusable: ${result.sample.quality.issues[0]?.label ?? 'check quality'}`, 'error');
      else if (status === 'unlabeled') toast('Stored — no validated model for this crop yet.', 'info');
      else toast('Captured and counted.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Capture failed.', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const shoot = async () => {
    if (!session || !crop || capturing) return;
    if (live && model.status !== 'ready') {
      toast('The model is still loading. Try again in a moment.', 'info');
      return;
    }
    const blob = await grabFrame(1920);
    if (!blob) {
      toast('Camera frame is not ready yet.', 'error');
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await saveBlob(blob, `leaf_${stamp}.jpg`, 'camera');
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length || !session) return;
    const file = files[0];
    await saveBlob(file, file.name || 'import.jpg', 'upload');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openLock = () => {
    setLockCropId(session?.cropId ?? 'rice');
    setLockThumb(session?.cropScan?.thumbnail);
    setLockOpen(true);
  };

  const captureLockFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      toast('Start the camera to capture a lock frame, or save without one.', 'info');
      return;
    }
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setLockThumb(canvas.toDataURL('image/webp', 0.78));
    toast('Reference frame captured. Save the crop lock to apply it.', 'success');
  };

  const saveLock = async () => {
    setLockBusy(true);
    try {
      await setCropLock(lockCropId, {
        cropId: lockCropId,
        thumbnail: lockThumb ?? '',
        at: Date.now(),
        source: 'manual',
      });
      const next = getCrop(lockCropId);
      toast(
        next?.modelStatus === 'live'
          ? `${next.label} locked. Model is ready.`
          : `${next?.label} locked. No validated model yet — images are stored for manual labels.`,
        next?.modelStatus === 'live' ? 'success' : 'info',
      );
      setLockOpen(false);
    } finally {
      setLockBusy(false);
    }
  };

  const lockModalCrop = getCrop(lockCropId);
  const cropScanMissing = !session?.cropScan;

  if (!session) return null;

  return (
    <>
      <div className="page-head capture-head">
        <div className="page-head-copy">
          <div className="eyebrow">Field capture · {crop?.label ?? session.cropId}</div>
          <h1 className="display">
            Photograph the <em>front leaf.</em>
          </h1>
          <p className="page-sub">
            Live counts update after every shot. Soft or blown-out frames are flagged before they
            enter your journal set; nothing is silently skipped.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={openLock}>
            <ScanLine /> {session.cropScan ? 'Update crop lock' : 'Scan & lock crop'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus /> From gallery
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={(e) => void handleFiles(e.target.files)}
          />
        </div>
      </div>

      {cropScanMissing ? (
        <div
          className="card capture-lock-note"
          style={{
            padding: '13px 16px',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            background: 'var(--green-100)',
            borderColor: '#cfe1d4',
          }}
        >
          <span className="badge badge-manual">
            <Crosshair /> Step 1
          </span>
          <span className="fine" style={{ flex: 1 }}>
            <strong>Crop lock missing.</strong> Aim at the crop and save a reference frame so every
            diagnosis stays scoped to the right plant.
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={openLock}>
            Lock crop
          </button>
        </div>
      ) : null}

      <div className="capture-grid">
        <section className="camera-card">
          <div className="camera-stage">
            {cameraState === 'error' ? (
              <div className="camera-placeholder">
                <CameraIcon />
                <strong>Camera unavailable</strong>
                <p>{cameraError}</p>
                <div className="row" style={{ marginTop: 6 }}>
                  <button type="button" className="btn btn-accent btn-sm" onClick={() => startCamera(facing)}>
                    <RefreshCw /> Retry camera
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileInputRef.current?.click()}>
                    <Upload /> Choose photo
                  </button>
                </div>
              </div>
            ) : cameraState === 'starting' ? (
              <div className="camera-placeholder">
                <Spinner />
                <strong>Starting rear camera…</strong>
                <p>Allow camera permission when your browser asks.</p>
              </div>
            ) : (
              <video ref={videoRef} playsInline muted autoPlay />
            )}

            <div className="camera-top">
              <button type="button" className="camera-lock" onClick={openLock}>
                <span className="lock-dot" style={{ background: live ? 'var(--accent)' : 'var(--amber)' }} />
                <Lock size={12} />
                {crop?.label ?? 'No crop lock'}
                {!live ? <span style={{ opacity: 0.65 }}>· model queued</span> : null}
                <ChevronRight size={12} style={{ opacity: 0.55 }} />
              </button>
              <span className="spacer" />
              {torchAvailable ? (
                <button
                  type="button"
                  className={`camera-icon-btn ${torchOn ? 'active' : ''}`}
                  onClick={toggleTorch}
                  aria-label={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
                >
                  {torchOn ? <FlashlightOff /> : <Flashlight />}
                </button>
              ) : null}
              <button
                type="button"
                className="camera-icon-btn"
                onClick={() => {
                  const next = facing === 'environment' ? 'user' : 'environment';
                  setFacing(next);
                  void startCamera(next);
                }}
                aria-label="Switch camera"
              >
                <SwitchCamera />
              </button>
            </div>

            {guide && cameraState === 'live' ? (
              <div className={`camera-guide ${guide.tone !== 'good' ? 'warn' : ''}`}>
                <span className="guide-dot" />
                {guide.message}
              </div>
            ) : null}

            {cameraState === 'live' ? <div className="camera-frame" /> : null}

            <div className="camera-bottom">
              <button
                type="button"
                className="camera-side-btn"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Import a photo"
              >
                <ImagePlus />
              </button>
              <button
                type="button"
                className="shutter"
                onClick={() => void shoot()}
                disabled={capturing || cameraState !== 'live' || (live && model.status !== 'ready')}
                aria-label="Capture leaf photo"
              >
                {capturing ? (
                  <span
                    className="spinner dark"
                    style={{ width: 26, height: 26, borderWidth: 3, position: 'absolute', inset: 0, margin: 'auto' }}
                  />
                ) : null}
              </button>
              <button type="button" className="camera-side-btn" onClick={openLock} aria-label="Crop lock">
                <Crosshair />
              </button>
            </div>
          </div>
          <div className="camera-meta">
            <span className="row" style={{ gap: 6 }}>
              <span className={`status-dot ${live ? 'green' : 'amber'}`} />
              {live
                ? model.status === 'ready'
                  ? 'Rice model · on-device · ready'
                  : model.status === 'loading'
                    ? 'Loading on-device model…'
                    : model.status === 'error'
                      ? 'Model failed to load'
                      : 'Model idle'
                : 'No validated model for this crop'}
            </span>
            <span className="row" style={{ gap: 6 }}>
              <FileImage size={12} /> {stats.total} stored
              <span style={{ opacity: 0.4 }}>·</span>
              {formatBytes(samples.reduce((acc, s) => acc + s.size, 0))}
            </span>
          </div>
        </section>

        <aside className="capture-rail">
          <section className="card last-result">
            <div className="section-head" style={{ marginBottom: 12 }}>
              <h2>Last capture</h2>
              <span className="spacer" />
              {lastSample ? (
                <span className="tiny muted">{relativeTime(lastSample.createdAt)}</span>
              ) : null}
            </div>
            {!lastSample ? (
              <EmptyState icon={<Leaf />} title="No capture yet">
                Take a photo of a single leaf. The result and top-3 alternatives appear here.
              </EmptyState>
            ) : (
              <>
                <div className="last-result-head">
                  {lastSample.thumbnail ? (
                    <img className="last-result-thumb" src={lastSample.thumbnail} alt="Last capture" />
                  ) : (
                    <div className="last-result-thumb" style={{ display: 'grid', placeItems: 'center', color: 'var(--muted)' }}>
                      <FileImage />
                    </div>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <StatusBadge status={lastSample.status} />
                      <QualityChip level={lastSample.quality.level} />
                    </div>
                    <div style={{ fontWeight: 750, fontSize: 14.5, marginTop: 5 }}>
                      {lastSample.status === 'review'
                        ? 'Not sure — routed to review'
                        : lastSample.manual?.label ?? lastSample.prediction?.label ?? 'Stored for manual label'}
                    </div>
                    <div className="tiny muted">
                      {sampleCropLabel(lastSample)} · {lastSample.quality.width}×{lastSample.quality.height}
                    </div>
                  </div>
                </div>

                {lastSample.prediction ? (
                  <>
                    <div className="row-between" style={{ marginBottom: 7 }}>
                      <span className="eyebrow">Model confidence</span>
                      <span className="mono" style={{ fontSize: 18, fontWeight: 500 }}>
                        {(lastSample.prediction.confidence * 100).toFixed(1)}%
                      </span>
                    </div>
                    <ConfidenceBars top={lastSample.prediction.top} />
                  </>
                ) : null}

                {lastSample.prediction?.reasons.length ? (
                  <div className="reason-list">
                    {lastSample.prediction.reasons.slice(0, 2).map((reason) => (
                      <div className="reason" key={reason}>
                        <Info />
                        {reason}
                      </div>
                    ))}
                  </div>
                ) : null}

                {lastSample.quality.issues.length ? (
                  <div className="reason-list">
                    {lastSample.quality.issues.slice(0, 2).map((issue) => (
                      <div className="reason" key={issue.code}>
                        <AlertTriangle />
                        {issue.label} — {issue.detail}
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="detail-actions">
                  <Link to={`/library/${lastSample.id}`} className="btn btn-secondary btn-sm">
                    Inspect <ArrowRight />
                  </Link>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setLabelOpen(true)}>
                    <Check /> Correct label
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="card capture-counts">
            <div className="section-head" style={{ marginBottom: 8 }}>
              <h2>Live counts</h2>
              <span className="spacer" />
              <span className="badge badge-outline">{counted(samples).length} counted</span>
            </div>
            {counts.length ? (
              <>
                {counts.slice(0, 8).map((item) => (
                  <div className="capture-count-row" key={item.label}>
                    <span className={`status-dot ${item.status === 'beta' ? 'amber' : 'green'}`} />
                    <span className="name">{item.label}</span>
                    <span className="count">{item.count}</span>
                  </div>
                ))}
                <div className="divider" style={{ margin: '10px 0' }} />
                <div className="row-between tiny muted">
                  <span>{stats.verified} verified · {stats.review} review</span>
                  <Link to="/library" className="link tiny">
                    All <ChevronRight size={13} />
                  </Link>
                </div>
              </>
            ) : (
              <p className="tiny muted">Counts appear after the first usable photo.</p>
            )}
          </section>

          {!live ? (
            <div className="card capture-help" style={{ background: 'var(--amber-bg)', borderColor: '#f0dfbf' }}>
              <CircleAlert />
              <span>
                <strong>No validated {crop?.label} model yet.</strong> Photos are quality-checked,
                hashed and stored. Add a manual label from the image detail screen; the class map
                ships in the taxonomy.
              </span>
            </div>
          ) : model.status === 'error' ? (
            <div className="card capture-help" style={{ background: 'var(--red-bg)', borderColor: '#f0cfcc' }}>
              <AlertTriangle />
              <span style={{ flex: 1 }}>
                <strong>Model failed to load.</strong> {model.error}
                <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => void model.retry()}>
                  <RefreshCw /> Retry
                </button>
              </span>
            </div>
          ) : (
            <div className="card capture-help">
              <Sparkles />
              <span>
                <strong>Front-leaf focus is {settings.focusCrop ? 'on' : 'off'}.</strong> The app looks
                for the dominant green leaf near the centre and classifies that crop, not the whole
                background scene. Toggle it in Settings.
              </span>
            </div>
          )}
        </aside>
      </div>

      <Modal
        open={lockOpen}
        onClose={() => setLockOpen(false)}
        title="Crop lock"
        width="wide"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setLockOpen(false)} disabled={lockBusy}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={saveLock} disabled={lockBusy}>
              {lockBusy ? <Spinner /> : <Lock />}
              Lock crop
            </button>
          </>
        }
      >
        <div className="stack">
          <p className="fine muted" style={{ lineHeight: 1.6 }}>
            Every photo in this session is scoped to one crop. Pick the crop, aim at the plant and
            save a reference frame. This release uses a manual crop lock; the automatic crop head is
            trained separately and will never be faked.
          </p>
          <div className="field">
            <label className="field-label" htmlFor="lock-crop">
              Crop
            </label>
            <select id="lock-crop" className="select" value={lockCropId} onChange={(e) => setLockCropId(e.target.value)}>
              <optgroup label="Core 33 crops">
                {CROPS.filter((c) => c.tier === 'core33').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} — {c.modelStatus === 'live' ? 'model live' : `${c.classes.length} classes, model queued`}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Extended">
                {CROPS.filter((c) => c.tier === 'extended').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} — {c.modelStatus === 'live' ? 'model live' : `${c.classes.length} classes, model queued`}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div className="row" style={{ alignItems: 'stretch', gap: 14, flexWrap: 'wrap' }}>
            <div
              className="card"
              style={{
                width: 170,
                height: 130,
                flex: 'none',
                background: 'var(--surface-2)',
                overflow: 'hidden',
                display: 'grid',
                placeItems: 'center',
                color: 'var(--muted)',
              }}
            >
              {lockThumb ? (
                <img src={lockThumb} alt="Crop lock reference" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <div style={{ textAlign: 'center', padding: 12 }}>
                  <Sprout size={22} />
                  <div className="tiny" style={{ marginTop: 6 }}>
                    No reference frame
                  </div>
                </div>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span className="badge badge-neutral">{lockModalCrop?.family}</span>
                <span className="badge badge-neutral">{lockModalCrop?.classes.length} classes</span>
                <span className={`badge ${lockModalCrop?.modelStatus === 'live' ? 'badge-verified' : 'badge-beta'}`}>
                  {lockModalCrop?.modelStatus === 'live' ? 'Model live' : 'Model queued'}
                </span>
              </div>
              <p className="tiny muted" style={{ marginTop: 8, lineHeight: 1.5 }}>
                {lockModalCrop?.distinguishingTraits}
              </p>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={captureLockFrame}>
                <Crosshair /> Capture current frame
              </button>
            </div>
          </div>
          <div className={`upload-note`} style={lockModalCrop?.modelStatus === 'live' ? { background: 'var(--teal-bg)', color: 'var(--teal)' } : undefined}>
            <Info />
            {lockModalCrop?.modelStatus === 'live' ? (
              <span>
                The {lockModalCrop.label} model has {lockModalCrop.classes.filter((c) => c.support !== 'unsupported').length}{' '}
                enabled classes. {lockModalCrop.betaClasses} are gated as beta.
              </span>
            ) : (
              <span>
                No validated {lockModalCrop?.label} model. Photos will be stored with quality and
                duplicate checks; you can label them manually and still export journal folders.
              </span>
            )}
          </div>
        </div>
      </Modal>

      <LabelModal open={labelOpen} onClose={() => setLabelOpen(false)} sample={lastSample} />
    </>
  );
}

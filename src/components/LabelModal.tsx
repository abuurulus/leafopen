import { useEffect, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { CROPS, getCrop } from '../data/taxonomy';
import { useApp } from '../state/app';
import type { Sample } from '../types';
import { Modal, Spinner, SupportBadge, toast } from './ui';
import { clearManualLabel, manualLabelPatch, sampleCropId } from '../lib/sample-actions';

export function LabelModal({
  open,
  onClose,
  sample,
}: {
  open: boolean;
  onClose: () => void;
  sample?: Sample;
}) {
  const updateSample = useApp((s) => s.updateSample);
  const [cropId, setCropId] = useState('rice');
  const [classId, setClassId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !sample) return;
    const initialCrop = sample.manual?.cropId ?? sampleCropId(sample);
    const crop = getCrop(initialCrop) ?? getCrop('rice')!;
    setCropId(crop.id);
    const initialClass =
      sample.manual?.classId ??
      sample.prediction?.classId ??
      crop.classes.find((c) => c.support !== 'unsupported')?.id ??
      crop.classes[0]?.id ??
      '';
    setClassId(initialClass);
    setNote(sample.manual?.note ?? '');
  }, [open, sample]);

  const crop = getCrop(cropId);
  const cls = crop?.classes.find((c) => c.id === classId);

  const save = async () => {
    if (!sample || !crop || !cls) return;
    setBusy(true);
    try {
      await updateSample(sample.id, manualLabelPatch(sample, crop.id, cls.id, note.trim() || undefined));
      toast(`Label saved: ${crop.label} · ${cls.label}`, 'success');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!sample) return;
    setBusy(true);
    try {
      await updateSample(sample.id, clearManualLabel(sample));
      toast('Manual label removed. Model result restored.', 'info');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Correct or set label"
      footer={
        <>
          {sample?.manual ? (
            <button type="button" className="btn btn-ghost" onClick={clear} disabled={busy}>
              <RotateCcw /> Clear manual label
            </button>
          ) : null}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !cls}>
            {busy ? <Spinner /> : <Check />}
            Save label
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field-label" htmlFor="label-crop">
            Crop
          </label>
          <select
            id="label-crop"
            className="select"
            value={cropId}
            onChange={(e) => {
              const next = getCrop(e.target.value);
              setCropId(e.target.value);
              setClassId(next?.classes.find((c) => c.support !== 'unsupported')?.id ?? next?.classes[0]?.id ?? '');
            }}
          >
            {CROPS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="label-class">
            Disease / condition
          </label>
          <select
            id="label-class"
            className="select"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
          >
            {crop?.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} ({c.support === 'beta' ? 'beta' : c.support === 'verified' ? 'verified' : 'no model'})
              </option>
            ))}
          </select>
        </div>
        {cls ? (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <SupportBadge support={cls.support} />
            <span className="badge badge-neutral">{cls.pathogenType}</span>
            {cls.metrics ? (
              <span className="badge badge-outline">
                test F1 {(cls.metrics.f1 * 100).toFixed(1)}% · n={cls.metrics.support}
              </span>
            ) : null}
          </div>
        ) : null}
        {cls ? (
          <div className="upload-note" style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}>
            <span>
              <strong>Visual markers.</strong> {cls.visualMarkers}
            </span>
          </div>
        ) : null}
        <div className="field">
          <label className="field-label" htmlFor="label-note">
            Reviewer note (optional)
          </label>
          <textarea
            id="label-note"
            className="textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. confirmed with field officer, lesion on lower leaf"
          />
          <span className="field-hint">
            Manual labels are recorded in the CSV manifest and marked as human-reviewed.
          </span>
        </div>
      </div>
    </Modal>
  );
}

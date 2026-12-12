import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  X,
  XCircle,
} from 'lucide-react';
import type { SampleStatus } from '../types';
import type { TopPrediction } from '../types';

/* ---------------- Logo ---------------- */

export function LeafMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#CDF36D" />
      <path
        d="M11 28.5c-1.2-7.6 3.4-15 14.9-17.6 2 .1 3.2 1.3 3.1 3.1-2.4 11.7-9.7 16.4-17.3 15.2"
        stroke="#0A2A1F"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M12.5 27.8c4.8-5.4 9.7-9.2 15.8-12.2" stroke="#0A2A1F" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M27.2 6.5v4.1M25.2 8.5h4.1" stroke="#0A2A1F" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <div className="sidebar-brand">
      <LeafMark size={34} />
      <div className="sidebar-brand-name">
        Leaf<span>Open</span>
      </div>
    </div>
  );
}

/* ---------------- Status badges ---------------- */

export const STATUS_LABEL: Record<SampleStatus, string> = {
  verified: 'Verified',
  beta: 'Beta',
  review: 'Needs review',
  unusable: 'Unusable',
  manual: 'Manual label',
  unlabeled: 'Needs model',
};

const STATUS_CLASS: Record<SampleStatus, string> = {
  verified: 'badge-verified',
  beta: 'badge-beta',
  review: 'badge-review',
  unusable: 'badge-unusable',
  manual: 'badge-manual',
  unlabeled: 'badge-unlabeled',
};

export function StatusBadge({ status, small }: { status: SampleStatus; small?: boolean }) {
  const Icon =
    status === 'verified' || status === 'manual'
      ? CheckCircle2
      : status === 'unusable'
        ? XCircle
        : status === 'review'
          ? AlertTriangle
          : null;
  return (
    <span className={`badge ${STATUS_CLASS[status]}`} style={small ? { height: 20, fontSize: 10, padding: '0 6px' } : undefined}>
      {Icon ? <Icon /> : <span className="status-dot grey" style={{ width: 6, height: 6 }} />}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SupportBadge({ support }: { support: 'verified' | 'beta' | 'unsupported' }) {
  if (support === 'verified') return <span className="badge badge-verified">Verified class</span>;
  if (support === 'beta') return <span className="badge badge-beta">Beta class</span>;
  return <span className="badge badge-unlabeled">Not supported</span>;
}

export function QualityChip({ level }: { level: 'good' | 'warn' | 'bad' }) {
  if (level === 'good') return <span className="badge badge-verified">Good capture</span>;
  if (level === 'warn') return <span className="badge badge-beta">Quality warning</span>;
  return <span className="badge badge-unusable">Unusable capture</span>;
}

/* ---------------- Modal ---------------- */

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 'normal',
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: 'normal' | 'wide' | 'xwide';
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (!panelRef.current?.contains(event.target as Node)) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`modal ${width === 'wide' ? 'wide' : width === 'xwide' ? 'xwide' : ''}`}
        role="dialog"
        aria-modal="true"
      >
        {title ? (
          <div className="modal-head">
            <h3>{title}</h3>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
              <X />
            </button>
          </div>
        ) : null}
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- Toast ---------------- */

type ToastKind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}
interface ToastStore {
  toasts: ToastItem[];
  push: (message: string, kind?: ToastKind) => void;
  remove: (id: number) => void;
}

export const useToast = create<ToastStore>((set, get) => ({
  toasts: [],
  push: (message, kind = 'info') => {
    const id = Date.now() + Math.random();
    set({ toasts: [...get().toasts, { id, message, kind }].slice(-4) });
    window.setTimeout(() => get().remove(id), 4200);
  },
  remove: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export function toast(message: string, kind: ToastKind = 'info') {
  useToast.getState().push(message, kind);
}

export function Toaster() {
  const toasts = useToast((s) => s.toasts);
  const remove = useToast((s) => s.remove);
  if (!toasts.length) return null;
  return createPortal(
    <div className="toaster" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className={`toast ${item.kind}`}>
          {item.kind === 'error' ? <AlertTriangle /> : <CheckCircle2 />}
          <span style={{ flex: 1 }}>{item.message}</span>
          <button
            type="button"
            onClick={() => remove(item.id)}
            aria-label="Dismiss"
            style={{ background: 'none', border: 0, color: 'inherit', opacity: 0.55, padding: 0 }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/* ---------------- Misc ---------------- */

export function Spinner({ dark }: { dark?: boolean }) {
  return <span className={`spinner ${dark ? 'dark' : ''}`} aria-label="Loading" />;
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <strong>{title}</strong>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function ConfidenceBars({ top }: { top: TopPrediction[] }) {
  return (
    <div>
      {top.map((item, index) => (
        <div className="confidence-bar" key={`${item.classId}-${index}`}>
          <span className="name" title={item.label}>
            {item.label}
          </span>
          <span className="track">
            <span
              className={item.support === 'beta' ? 'beta' : ''}
              style={{ width: `${Math.max(2, item.confidence * 100)}%` }}
            />
          </span>
          <span className="pct">{(item.confidence * 100).toFixed(0)}%</span>
        </div>
      ))}
    </div>
  );
}

export function ClassCountList({
  counts,
  limit,
}: {
  counts: { label: string; count: number; status?: string }[];
  limit?: number;
}) {
  const shown = limit ? counts.slice(0, limit) : counts;
  const max = Math.max(1, ...shown.map((c) => c.count));
  if (!shown.length) {
    return <p className="tiny muted">No counted images yet.</p>;
  }
  return (
    <div>
      {shown.map((item) => (
        <div className="class-bar-row" key={item.label}>
          <span className="class-bar-label" title={item.label}>
            {item.label}
          </span>
          <span className="class-bar-track">
            <span
              className={`class-bar-fill ${item.status === 'beta' ? 'beta' : ''}`}
              style={{ width: `${(item.count / max) * 100}%` }}
            />
          </span>
          <span className="class-bar-count">{item.count}</span>
        </div>
      ))}
    </div>
  );
}

export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="icon-btn" onClick={onClick} aria-label="Back">
      <ChevronLeft />
    </button>
  );
}

export function CheckMark() {
  return <Check />;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger,
  onConfirm,
  onClose,
  busy,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  busy?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? <Spinner /> : null}
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="fine muted" style={{ lineHeight: 1.6 }}>
        {message}
      </p>
    </Modal>
  );
}

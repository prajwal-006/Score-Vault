import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, ShieldAlert, X } from 'lucide-react';

export interface DoubleConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void> | void;
}

export interface DoubleConfirmDetailItem {
  label: string;
  value: string;
}

export interface DoubleConfirmSpec {
  tone?: 'danger' | 'warning' | 'primary';
  step1Title: string;
  step1Question: string;
  step1Details?: DoubleConfirmDetailItem[];
  step1NextLabel?: string;
  step2Title: string;
  step2Warning: string;
  step2Impacts?: string[];
  step2AcknowledgeLabel?: string;
  step2ConfirmLabel?: string;
  onConfirm: () => Promise<void> | void;
}

interface DoubleConfirmModalProps {
  request?: DoubleConfirmRequest | null;
  spec?: DoubleConfirmSpec | null;
  onClose: () => void;
}

export function DoubleConfirmModal({ request, spec, onClose }: DoubleConfirmModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);

  const active = Boolean(request || spec);

  useEffect(() => {
    if (active) {
      setStep(1);
      setAcknowledged(false);
      setBusy(false);
    }
  }, [active, request, spec]);

  useEffect(() => {
    if (!active || busy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, busy, onClose]);

  if (!active) return null;

  const isSpec = Boolean(spec);
  const needsAck = Boolean(spec?.step2AcknowledgeLabel);
  const step1Title = spec ? spec.step1Title : `Delete "${request?.title || 'item'}"?`;
  const step1Message = spec ? spec.step1Question : request?.message || '';
  const step1NextLabel = spec?.step1NextLabel || 'Continue (1/2)';
  const step2Title = spec ? spec.step2Title : `Final Check: Delete "${request?.title || 'item'}"?`;
  const step2Warning = spec
    ? spec.step2Warning
    : `Click below to permanently delete ${request?.title || 'this item'}. This action cannot be undone from the website.`;
  const step2ConfirmLabel = spec?.step2ConfirmLabel || request?.confirmLabel || 'Yes, Delete (2/2)';
  const isPrimary = spec?.tone === 'primary';
  const onConfirmFn = spec ? spec.onConfirm : request!.onConfirm;

  const handleFinalConfirm = async () => {
    if (needsAck && !acknowledged) return;
    setBusy(true);
    try {
      await onConfirmFn();
      onClose();
    } catch {
      setBusy(false);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sv-double-confirm-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className={`w-full max-w-md rounded-2xl border bg-white dark:bg-slate-900 shadow-2xl overflow-hidden ${
          step === 2
            ? 'border-rose-400 dark:border-rose-700'
            : 'border-amber-300 dark:border-amber-800'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                step === 2
                  ? 'bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400'
                  : 'bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400'
              }`}
            >
              {step === 2 ? (
                <ShieldAlert className="w-4 h-4" />
              ) : (
                <AlertTriangle className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Confirmation {step} of 2
              </p>
              <h3
                id="sv-double-confirm-title"
                className="text-sm font-bold text-slate-900 dark:text-white truncate"
              >
                {step === 1 ? step1Title : step2Title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Cancel delete"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {step === 1 ? (
            <>
              <p>{step1Message}</p>
              {isSpec && spec?.step1Details && spec.step1Details.length > 0 && (
                <dl className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 divide-y divide-slate-200 dark:divide-slate-800">
                  {spec.step1Details.map((d, i) => (
                    <div key={`${d.label}-${i}`} className="px-3 py-2 flex items-start justify-between gap-3">
                      <dt className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                        {d.label}
                      </dt>
                      <dd className="text-[11px] font-bold text-slate-900 dark:text-white text-right break-words min-w-0">
                        {d.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 p-3 text-rose-900 dark:text-rose-200 space-y-1.5">
                <p className="font-bold">Second confirmation required</p>
                <p>{step2Warning}</p>
                {spec?.step2Impacts && spec.step2Impacts.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] pt-1">
                    {spec.step2Impacts.map((imp, idx) => (
                      <li key={idx}>{imp}</li>
                    ))}
                  </ul>
                )}
              </div>
              {needsAck && (
                <label className="flex items-start gap-2.5 cursor-pointer rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 p-3">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-rose-600 rounded shrink-0"
                  />
                  <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    {spec?.step2AcknowledgeLabel}
                  </span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
          {step === 1 ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
              >
                {step1NextLabel}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setAcknowledged(false);
                  setStep(1);
                }}
                className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={busy || (needsAck && !acknowledged)}
                onClick={() => void handleFinalConfirm()}
                className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                  isPrimary
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {busy ? 'Deleting…' : step2ConfirmLabel}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function useDoubleConfirm() {
  const [request, setRequest] = useState<DoubleConfirmRequest | null>(null);

  const requestDoubleConfirm = useCallback((next: DoubleConfirmRequest) => {
    setRequest(next);
  }, []);

  const closeDoubleConfirm = useCallback(() => {
    setRequest(null);
  }, []);

  return {
    doubleConfirmRequest: request,
    requestDoubleConfirm,
    closeDoubleConfirm,
  };
}

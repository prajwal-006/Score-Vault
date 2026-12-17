import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export interface DoubleConfirmSpec {
  tone?: 'danger' | 'warning' | 'primary';
  /** Step 1: Initial confirmation question & target specification */
  step1Title: string;
  step1Question: string;
  step1Details: { label: string; value: string }[];
  step1NextLabel?: string;
  /** Step 2: Different specification detailing exact live impact & final approval */
  step2Title: string;
  step2Warning: string;
  step2Impacts: string[];
  step2AcknowledgeLabel: string;
  step2ConfirmLabel: string;
  onConfirm: () => Promise<void> | void;
}

interface DoubleConfirmModalProps {
  spec: DoubleConfirmSpec | null;
  onClose: () => void;
}

export function DoubleConfirmModal({ spec, onClose }: DoubleConfirmModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [acknowledged, setAcknowledged] = useState(false);
  const [executing, setExecuting] = useState(false);

  useEffect(() => {
    if (spec) {
      setStep(1);
      setAcknowledged(false);
      setExecuting(false);
    }
  }, [spec]);

  if (!spec) return null;

  const tone = spec.tone ?? 'warning';
  const accentBg =
    tone === 'danger'
      ? 'bg-[#DC2626] hover:bg-red-700'
      : tone === 'primary'
      ? 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
      : 'bg-[#D97706] hover:bg-amber-700';

  const badgeTone =
    tone === 'danger'
      ? 'text-[#DC2626] dark:text-red-300 bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/35'
      : tone === 'primary'
      ? 'text-[#1D4ED8] dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 border-blue-200 dark:border-blue-500/35'
      : 'text-[#B45309] dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/35';

  const handleFinalConfirm = async () => {
    if (!acknowledged || executing) return;
    setExecuting(true);
    try {
      await spec.onConfirm();
      onClose();
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="double-confirm-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden"
      >
        {/* Top Step Indicator Bar */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {step === 1 ? (
              <AlertTriangle
                className={`w-5 h-5 shrink-0 ${
                  tone === 'danger'
                    ? 'text-[#DC2626] dark:text-red-400'
                    : tone === 'primary'
                    ? 'text-[#1D4ED8] dark:text-blue-400'
                    : 'text-[#D97706] dark:text-[#FACC15]'
                }`}
              />
            ) : (
              <ShieldAlert
                className={`w-5 h-5 shrink-0 ${
                  tone === 'danger' ? 'text-[#DC2626] dark:text-red-400' : 'text-[#D97706] dark:text-[#FACC15]'
                }`}
              />
            )}
            <div>
              <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Verification Step {step} of 2
              </p>
              <h3 id="double-confirm-title" className="text-sm font-bold text-slate-900 dark:text-white">
                {step === 1 ? spec.step1Title : spec.step2Title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            disabled={executing}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
            aria-label="Cancel and close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visual Progress Bar */}
        <div className="h-1 w-full bg-slate-100 dark:bg-slate-800">
          <div
            className={`h-full transition-all duration-200 ${
              tone === 'danger' ? 'bg-[#DC2626]' : 'bg-[#1D4ED8]'
            }`}
            style={{ width: step === 1 ? '50%' : '100%' }}
          />
        </div>

        <AnimatePresence mode="wait">
          {step === 1 ? (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              transition={{ duration: 0.14 }}
              className="p-6 space-y-5"
            >
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                {spec.step1Question}
              </p>

              {/* Step 1 Target Details Table */}
              <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200/80 dark:divide-slate-800">
                {spec.step1Details.map((row) => (
                  <div
                    key={row.label}
                    className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">{row.label}</span>
                    <span className="font-semibold text-slate-900 dark:text-white text-right break-all">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  No, Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer ${accentBg}`}
                >
                  {spec.step1NextLabel || 'Yes, Continue to Final Check'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 8 }}
              transition={{ duration: 0.14 }}
              className="p-6 space-y-5"
            >
              <div className={`p-3.5 rounded-lg border text-xs font-medium leading-relaxed ${badgeTone}`}>
                {spec.step2Warning}
              </div>

              {/* Step 2 Impact Checklist */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Live Account &amp; Billing Impact
                </p>
                <ul className="space-y-2">
                  {spec.step2Impacts.map((impact) => (
                    <li key={impact} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5" />
                      <span>{impact}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Explicit Final Verification Checkbox */}
              <label className="flex items-start gap-2.5 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#1D4ED8] shrink-0"
                />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-snug">
                  {spec.step2AcknowledgeLabel}
                </span>
              </label>

              <div className="pt-2 flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  disabled={executing}
                  onClick={() => {
                    setStep(1);
                    setAcknowledged(false);
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  ← Back to Step 1
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={executing}
                    onClick={onClose}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!acknowledged || executing}
                    onClick={() => void handleFinalConfirm()}
                    className={`px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${accentBg}`}
                  >
                    {executing ? 'Applying...' : spec.step2ConfirmLabel}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

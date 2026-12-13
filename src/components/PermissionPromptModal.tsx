import { Lock, Mic, ShieldCheck, X } from 'lucide-react';
import type { PermissionRuntimeState } from '../lib/permissionsManager';

interface PermissionPromptModalProps {
  open: boolean;
  micState: PermissionRuntimeState;
  busy?: boolean;
  onAllow: () => void;
  onDecline?: () => void;
  onClose: () => void;
  onOpenCenter?: () => void;
}

export function PermissionPromptModal({
  open,
  micState,
  busy = false,
  onAllow,
  onDecline,
  onClose,
  onOpenCenter,
}: PermissionPromptModalProps) {
  if (!open) return null;

  const isBlocked = micState === 'denied';

  const handleDecline = () => {
    if (onDecline) {
      onDecline();
    } else {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Microphone permission explanation"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
              {isBlocked ? <Lock className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </div>
            <div>
              <h3 className="text-sm font-bold">
                {isBlocked ? 'Microphone Blocked in Browser' : 'Allow Microphone for Voice Input?'}
              </h3>
              <p className="text-[11px] text-slate-300">
                We will remember your choice so we don&apos;t ask again
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDecline}
            aria-label="Close permission prompt"
            className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-600 dark:text-slate-300">
          {isBlocked ? (
            <div className="space-y-3">
              <p className="leading-relaxed text-slate-700 dark:text-slate-300">
                Your browser currently blocks microphone access for this site. To speak your
                questions in Support Chat, re-enable it in 2 quick steps:
              </p>
              <ol className="list-decimal pl-5 space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>
                  Click the <strong>tune / padlock icon</strong> on the left side of your browser
                  address bar.
                </li>
                <li>
                  Switch <strong>Microphone</strong> to <strong>Allow</strong>, then tap Check Again
                  below.
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="leading-relaxed text-slate-700 dark:text-slate-300">
                ScoreVault uses your microphone <strong>only while you are speaking</strong> inside
                Rhea Support Chat so your question converts directly to text.
              </p>
              <ul className="space-y-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 rounded-xl p-3.5 text-[11.5px] text-slate-700 dark:text-slate-300">
                <li className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>Never asks on website entry and never listens in the background.</span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>Your choice is saved — you can change it anytime in Device Permissions.</span>
                </li>
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {onOpenCenter ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCenter();
                }}
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-[#FACC15] cursor-pointer"
              >
                Manage Permissions
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onAllow}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                {isBlocked ? 'Retry' : busy ? 'Asking...' : 'Yes'}
              </button>
              <button
                type="button"
                onClick={handleDecline}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
              >
                No
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

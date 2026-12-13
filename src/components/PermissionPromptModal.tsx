import { Lock, Mic, X } from 'lucide-react';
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

/**
 * Compact top-bar permission notification (never centered, zero blocking backdrop).
 * Always presents clear "Allow" and "Do not allow" actions.
 */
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
      className="fixed top-16 sm:top-[4.25rem] left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-lg pointer-events-none"
      role="dialog"
      aria-label="Microphone permission notification"
    >
      <div className="pointer-events-auto flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-xl bg-[#0F172A] text-white border border-slate-700/90 shadow-xl">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="w-6 h-6 rounded-lg bg-[#FACC15]/15 text-[#FACC15] flex items-center justify-center shrink-0">
            {isBlocked ? <Lock className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </span>
          <p className="text-xs sm:text-[13px] font-medium truncate">
            {isBlocked
              ? 'Microphone is blocked in browser settings.'
              : 'Allow ScoreVault to use your microphone for voice input?'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {onOpenCenter && isBlocked && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCenter();
              }}
              className="px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-white rounded-lg transition-colors cursor-pointer"
            >
              Settings
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onAllow}
            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {isBlocked ? 'Retry' : busy ? 'Asking...' : 'Allow'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleDecline}
            className="px-3 py-1 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            Do not allow
          </button>
          <button
            type="button"
            onClick={handleDecline}
            aria-label="Dismiss permission notification"
            className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

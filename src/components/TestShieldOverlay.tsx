import { ShieldAlert } from 'lucide-react';

interface TestShieldOverlayProps {
  privacyVeilActive: boolean;
  shieldNotice: string | null;
  onDismissVeil: () => void;
}

export function TestShieldOverlay({
  privacyVeilActive,
  shieldNotice,
  onDismissVeil,
}: TestShieldOverlayProps) {
  return (
    <>
      {shieldNotice && !privacyVeilActive && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[110] max-w-md w-[calc(100%-2rem)] rounded-xl bg-[#0F172A] text-white border border-[#FACC15]/50 px-4 py-2.5 shadow-xl flex items-center gap-2.5 text-xs font-semibold"
        >
          <ShieldAlert className="w-4 h-4 text-[#FACC15] shrink-0" />
          <span>{shieldNotice}</span>
        </div>
      )}

      {privacyVeilActive && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Protected Exam Session"
          className="fixed inset-0 z-[120] bg-slate-950/92 backdrop-blur-xl flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full rounded-2xl bg-slate-900 border border-slate-700 p-6 sm:p-8 text-center text-white space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-[#FACC15]/15 border border-[#FACC15]/40 text-[#FACC15] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#FACC15]">
                Protected Exam Mode
              </p>
              <h2 className="text-lg font-extrabold text-white">
                Content Hidden for Test Security
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {shieldNotice ||
                  'Copying text, printing, and taking screenshots are disabled while taking a test.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissVeil}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer transition-colors"
            >
              Return to Test
            </button>
          </div>
        </div>
      )}
    </>
  );
}

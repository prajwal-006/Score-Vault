import { Download, Share, Smartphone, X } from 'lucide-react';

interface PWAInstallBannerProps {
  visible: boolean;
  isIOS: boolean;
  iosGuideOpen: boolean;
  onInstall: () => void;
  onDismiss: () => void;
  onCloseIosGuide: () => void;
}

export function PWAInstallBanner({
  visible,
  isIOS,
  iosGuideOpen,
  onInstall,
  onDismiss,
  onCloseIosGuide,
}: PWAInstallBannerProps) {
  return (
    <>
      {/* Subtle Dismissible Mobile Chrome Install Banner */}
      {visible && (
        <div className="sm:hidden fixed bottom-3 inset-x-3 z-40">
          <div className="bg-[#0F172A] text-white border border-slate-700/80 rounded-xl shadow-xl px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#1D4ED8] flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">Install Score Vault App</p>
                <p className="text-[11px] text-slate-300 truncate">
                  {isIOS
                    ? 'Add to Home Screen for 1-tap practice'
                    : 'Fast home-screen access in one tap'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onInstall}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#2563EB] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Install
              </button>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss install banner"
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS Safari Add-to-Home-Screen Guide Modal */}
      {iosGuideOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Install Score Vault on iPhone</h3>
              <button
                type="button"
                onClick={onCloseIosGuide}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 list-decimal pl-4">
              <li>
                Tap the{' '}
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white">
                  <Share className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#FACC15]" /> Share
                </span>{' '}
                button in Safari&apos;s toolbar.
              </li>
              <li>
                Scroll down and tap{' '}
                <strong className="text-slate-900 dark:text-white">&ldquo;Add to Home Screen&rdquo;</strong>.
              </li>
              <li>
                Tap <strong className="text-slate-900 dark:text-white">Add</strong> to launch Score Vault like a
                native app.
              </li>
            </ol>

            <button
              type="button"
              onClick={onCloseIosGuide}
              className="w-full py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

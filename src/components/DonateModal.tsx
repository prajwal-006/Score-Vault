import { AnimatePresence, motion } from 'motion/react';
import { HeartHandshake, X } from 'lucide-react';
import type { UserProfile } from '../types/platform';
import { DonateEducationBox } from './DonateEducationBox';

interface DonateModalProps {
  isOpen: boolean;
  profile: UserProfile | null;
  onClose: () => void;
  onRequireAuth?: () => void;
  onSuccessToast?: (message: string) => void;
}

/**
 * Clean, calm "Back the Vault" Modal opened strictly from the Left Slide-Bar.
 * Offers simple preset amounts (₹100, ₹250, ₹500) or a custom amount for direct checkout.
 * Strictly educational & test-prep compliant (no charity/NGO/tax-deduction claims, no wagers/prizes).
 */
export function DonateModal({
  isOpen,
  profile,
  onClose,
  onRequireAuth,
  onSuccessToast,
}: DonateModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sv-donate-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <HeartHandshake className="w-4 h-4" />
                </div>
                <h2
                  id="sv-donate-modal-title"
                  className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                >
                  Back the Vault
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Back the Vault dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <DonateEducationBox
                profile={profile}
                compact
                onRequireAuth={() => {
                  onClose();
                  onRequireAuth?.();
                }}
                onSuccessToast={onSuccessToast}
              />

              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 leading-relaxed">
                Optional platform support for SCORE VAULT (Educational Support Services) — separate
                from course fees; not a charitable/NGO or tax-deductible contribution.
              </p>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

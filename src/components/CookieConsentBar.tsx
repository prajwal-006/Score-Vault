import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { LegalSectionId } from '../types/platform';

interface CookieConsentBarProps {
  onOpenLegal: (section: LegalSectionId) => void;
}

const CONSENT_KEY = 'scorevault_privacy_consent_v1';

function hasConsented(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === 'accepted';
  } catch {
    return true;
  }
}

export function CookieConsentBar({ onOpenLegal }: CookieConsentBarProps) {
  const [visible, setVisible] = useState<boolean>(() => !hasConsented());

  if (!visible) return null;

  const accept = () => {
    try {
      localStorage.setItem(CONSENT_KEY, 'accepted');
    } catch {
      // Ignore storage errors
    }
    setVisible(false);
  };

  return (
    <div
      role="region"
      aria-label="Privacy and cookie notice"
      className="fixed bottom-4 left-4 right-20 sm:right-auto sm:max-w-md z-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-4 space-y-3 print:hidden"
    >
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-[#FACC15] shrink-0 mt-0.5" />
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          We use essential cookies to keep you signed in and auto-save mock test progress in line
          with India&apos;s DPDP Act, 2023. Review our{' '}
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="text-[#1D4ED8] dark:text-[#FACC15] font-semibold hover:underline cursor-pointer"
          >
            Privacy Policy
          </button>{' '}
          &amp;{' '}
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="text-[#1D4ED8] dark:text-[#FACC15] font-semibold hover:underline cursor-pointer"
          >
            Terms
          </button>
          .
        </p>
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => onOpenLegal('privacy')}
          className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          Learn More
        </button>
        <button
          type="button"
          onClick={accept}
          className="px-3.5 py-1.5 text-xs font-semibold text-white dark:text-[#0F172A] bg-[#0F172A] dark:bg-[#FACC15] hover:bg-slate-800 dark:hover:bg-[#EAB308] rounded-lg cursor-pointer"
        >
          Accept &amp; Continue
        </button>
      </div>
    </div>
  );
}

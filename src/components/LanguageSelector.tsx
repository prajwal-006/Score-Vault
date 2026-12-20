import { useEffect, useMemo, useState } from 'react';
import { Check, Languages, Loader2, RotateCcw } from 'lucide-react';
import {
  applySiteLanguage,
  getLanguageOption,
  getSavedSiteLanguage,
  SITE_LANGUAGES,
  subscribeSiteLanguage,
} from '../lib/siteTranslation';

interface LanguageSelectorProps {
  variant?: 'settings';
  onLanguageChanged?: (langName: string) => void;
}

/**
 * Change Language control (Settings).
 * Permanently locked to English (`notranslate` + `translate="no"`) so any learner
 * who switches to another Indian language by mistake can always read this button
 * and immediately switch back to English or another language.
 */
export function LanguageSelector({ onLanguageChanged }: LanguageSelectorProps) {
  const [currentCode, setCurrentCode] = useState<string>(() => getSavedSiteLanguage());
  const [switchingCode, setSwitchingCode] = useState<string | null>(null);

  useEffect(() => {
    return subscribeSiteLanguage((code) => {
      setCurrentCode(code);
    });
  }, []);

  const currentOpt = useMemo(() => getLanguageOption(currentCode), [currentCode]);

  const handleSelect = async (code: string) => {
    if (code === currentCode && !switchingCode) return;
    setSwitchingCode(code);
    try {
      const result = await applySiteLanguage(code);
      const opt = getLanguageOption(code);
      if (onLanguageChanged) {
        if (code === 'en') {
          onLanguageChanged('Website language reset to English.');
        } else if (result.failedCount > 0 && result.translatedCount === 0) {
          onLanguageChanged(
            `Could not load ${opt.name} translation right now. Please try again in a moment.`
          );
        } else {
          onLanguageChanged(`Language changed to ${opt.name} (${opt.nativeName}).`);
        }
      }
    } finally {
      setSwitchingCode(null);
    }
  };

  return (
    <div className="notranslate space-y-4" translate="no">
      {/* Always-English Header + Instant Reset to English Button */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-2">
            <Languages className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0" />
            <h2 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
              Change Language
            </h2>
            <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
              · {currentOpt.name}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Translates the entire website into major Indian languages. This section always stays in
            English so you can switch back anytime.
          </p>
        </div>

        {currentCode !== 'en' && (
          <button
            type="button"
            disabled={switchingCode !== null}
            onClick={() => void handleSelect('en')}
            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {switchingCode === 'en' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>Reset to English</span>
          </button>
        )}
      </div>

      {/* Instant 1-Tap Indian Language Grid (Always shows English name + Native script) */}
      <div
        className="grid grid-cols-2 sm:grid-cols-3 gap-2"
        role="radiogroup"
        aria-label="Change Language"
      >
        {SITE_LANGUAGES.map((lang) => {
          const active = lang.code === currentCode;
          const busy = switchingCode === lang.code;
          return (
            <button
              key={lang.code}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={switchingCode !== null}
              onClick={() => void handleSelect(lang.code)}
              className={`px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 disabled:opacity-70 ${
                active
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15] shadow-xs'
                  : 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15]'
              }`}
            >
              <span className="min-w-0">
                <span className="block text-xs font-extrabold truncate">{lang.name}</span>
                <span
                  className={`block text-[11px] truncate ${
                    active
                      ? 'text-slate-300 dark:text-[#0F172A]/75'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {lang.nativeName}
                </span>
              </span>
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : active ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BookOpen,
  ChevronRight,
  Languages,
  Monitor,
  Moon,
  RotateCcw,
  Sliders,
  Sun,
  Type as TypeIcon,
} from 'lucide-react';
import {
  DEFAULT_USER_PREFERENCES,
  type FontScalePreference,
  type ThemePreference,
  type UserPreferences,
} from '../lib/userPreferences';
import { getLanguageOption, getSavedSiteLanguage, subscribeSiteLanguage } from '../lib/siteTranslation';
import { LanguageSelector } from './LanguageSelector';
import { TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import type { AppRoute } from '../types/platform';

interface SettingsPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (next: UserPreferences) => void;
  onNavigate?: (route: AppRoute) => void;
  onOpenPermissions: () => void;
  onNotify: (msg: string) => void;
}

type DeckModuleId = 'display' | 'language' | 'exam_hall' | 'alerts';

export default function SettingsPage({
  prefs,
  onUpdatePrefs,
  onOpenPermissions,
  onNotify,
}: SettingsPageProps) {
  const [activeModule, setActiveModule] = useState<DeckModuleId>('display');
  const [siteLangCode, setSiteLangCode] = useState<string>(() => getSavedSiteLanguage());

  useEffect(() => {
    return subscribeSiteLanguage((code) => setSiteLangCode(code));
  }, []);

  const currentLang = getLanguageOption(siteLangCode);

  const patch = (partial: Partial<UserPreferences>, toast?: string) => {
    onUpdatePrefs({ ...prefs, ...partial });
    if (toast) onNotify(toast);
  };

  const handleReset = () => {
    onUpdatePrefs({ ...DEFAULT_USER_PREFERENCES });
    onNotify('Preferences restored to default.');
  };

  const themeOptions: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'dark', label: 'Dark', icon: Moon },
    { id: 'system', label: 'System', icon: Monitor },
  ];

  const fontOptions: {
    id: FontScalePreference;
    label: string;
    sampleSizeClass: string;
    tag: string;
  }[] = [
    { id: 'sm', label: 'Small', sampleSizeClass: 'text-sm', tag: 'Compact' },
    { id: 'md', label: 'Medium', sampleSizeClass: 'text-base', tag: 'Balanced' },
    { id: 'lg', label: 'Big', sampleSizeClass: 'text-xl', tag: 'Comfort' },
  ];

  const fontScaleLabel =
    prefs.fontScale === 'sm' ? 'Small' : prefs.fontScale === 'lg' ? 'Big' : 'Medium';
  const themeLabel =
    prefs.theme === 'dark' ? 'Dark' : prefs.theme === 'system' ? 'System' : 'Light';

  const modules: {
    id: DeckModuleId;
    title: string;
    englishOnly?: boolean;
    liveValue: string;
    icon: typeof TypeIcon;
  }[] = [
    {
      id: 'display',
      title: 'Display & Font Size',
      liveValue: `${themeLabel} · ${fontScaleLabel}`,
      icon: TypeIcon,
    },
    {
      id: 'language',
      title: 'Change Language',
      englishOnly: true,
      liveValue: currentLang.name,
      icon: Languages,
    },
    {
      id: 'exam_hall',
      title: 'Exam Hall Rules',
      liveValue: prefs.defaultPaperHallMode ? 'Paper Hall' : 'Digital CBT',
      icon: BookOpen,
    },
    {
      id: 'alerts',
      title: 'Alerts & Access',
      liveValue: 'Browser Push',
      icon: Bell,
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Compact Command Header — "Settings" stays strictly in English across every language */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-6 border-b border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
            <Sliders className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1
                className="notranslate font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white leading-none"
                translate="no"
              >
                Settings
              </h1>
              <span className="text-xs font-mono text-slate-400 dark:text-slate-500">
                / {themeLabel} · {fontScaleLabel} ·{' '}
                <span className="notranslate" translate="no">
                  {currentLang.name}
                </span>
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Every change applies instantaneously across your arena.
            </p>
          </div>
        </div>

        <motion.button
          type="button"
          whileHover={TACTILE_HOVER}
          whileTap={TACTILE_TAP}
          onClick={handleReset}
          className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Defaults</span>
        </motion.button>
      </div>

      {/* Unique Split-Deck Cockpit Layout (Compact — Zero Long Scrolling) */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
        {/* Left Interactive Dial Rail (4 Single-Tap Modules) */}
        <nav
          aria-label="Settings modules"
          className="grid grid-cols-2 lg:grid-cols-1 gap-2"
        >
          {modules.map((mod) => {
            const Icon = mod.icon;
            const active = activeModule === mod.id;
            return (
              <motion.button
                key={mod.id}
                type="button"
                whileHover={TACTILE_HOVER}
                whileTap={TACTILE_TAP}
                onClick={() => setActiveModule(mod.id)}
                className={`relative text-left p-3.5 rounded-2xl border transition-colors cursor-pointer overflow-hidden ${
                  active
                    ? 'border-[#0F172A] dark:border-[#FACC15] text-[#0F172A] dark:text-[#0F172A]'
                    : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="settings-deck-active"
                    transition={TAB_SPRING}
                    className="absolute inset-0 bg-[#FACC15] rounded-2xl"
                  />
                )}
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-[#0F172A] text-[#FACC15]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-xs sm:text-sm font-extrabold truncate ${
                          mod.englishOnly ? 'notranslate' : ''
                        }`}
                        translate={mod.englishOnly ? 'no' : undefined}
                      >
                        {mod.title}
                      </p>
                      <p
                        className={`text-[11px] font-mono truncate ${
                          mod.englishOnly ? 'notranslate ' : ''
                        }${
                          active
                            ? 'text-[#0F172A]/80 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                        translate={mod.englishOnly ? 'no' : undefined}
                      >
                        {mod.liveValue}
                      </p>
                    </div>
                  </div>
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 hidden lg:block transition-transform ${
                      active ? 'text-[#0F172A] translate-x-0.5' : 'text-slate-400'
                    }`}
                  />
                </div>
              </motion.button>
            );
          })}
        </nav>

        {/* Right Live Workbench Panel */}
        <div className="rounded-3xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-xs min-h-[380px]">
          <AnimatePresence mode="wait">
            {activeModule === 'display' && (
              <motion.div
                key="mod-display"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
                {/* Instant Live Font Size Control */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                        Live Reading Size
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Tap a size — text across this page and every exam scales instantly.
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-amber-700 dark:text-[#FACC15] shrink-0">
                      {fontScaleLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    {fontOptions.map((opt) => {
                      const active = prefs.fontScale === opt.id;
                      return (
                        <motion.button
                          key={opt.id}
                          type="button"
                          whileHover={TACTILE_HOVER}
                          whileTap={TACTILE_TAP}
                          onClick={() => patch({ fontScale: opt.id })}
                          className={`p-4 rounded-2xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
                            active
                              ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] dark:border-[#FACC15]'
                              : 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15]'
                          }`}
                        >
                          <span className={`font-display font-extrabold leading-none ${opt.sampleSizeClass}`}>
                            Aa
                          </span>
                          <span className="text-xs font-extrabold mt-1">{opt.label}</span>
                          <span
                            className={`text-[11px] ${
                              active
                                ? 'text-slate-300 dark:text-[#0F172A]/75'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {opt.tag}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>

                  {/* Live Scaling Preview Strip */}
                  <div className="rounded-2xl bg-[#FFFDF7] dark:bg-slate-950/80 border border-slate-200/80 dark:border-slate-800 p-4 space-y-1">
                    <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15]">
                      Instant Live Preview
                    </p>
                    <p className="text-sm text-[#0F172A] dark:text-slate-100 leading-relaxed">
                      Consider the following statements on Indian Constitutional Amendments. Every
                      question and button on ScoreVault updates immediately to match your chosen size.
                    </p>
                  </div>
                </div>

                {/* Theme Switcher */}
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <div>
                    <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                      Arena Theme
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Switch between bright study paper and late-night dark focus.
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {themeOptions.map((opt) => {
                      const Icon = opt.icon;
                      const active = prefs.theme === opt.id;
                      return (
                        <motion.button
                          key={opt.id}
                          type="button"
                          whileHover={TACTILE_HOVER}
                          whileTap={TACTILE_TAP}
                          onClick={() => patch({ theme: opt.id }, `Switched to ${opt.label} mode.`)}
                          className={`h-11 inline-flex items-center justify-center gap-2 rounded-xl border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] dark:border-[#FACC15]'
                              : 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{opt.label}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}

            {activeModule === 'language' && (
              <motion.div
                key="mod-language"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <LanguageSelector variant="settings" onLanguageChanged={onNotify} />
              </motion.div>
            )}

            {activeModule === 'exam_hall' && (
              <motion.div
                key="mod-exam-hall"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-5"
              >
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                    Exam Hall Rules
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure how your mock battle opens and flows.
                  </p>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[
                    {
                      key: 'defaultPaperHallMode' as const,
                      title: 'Paper Hall Mode by Default',
                      desc: 'Launch tests in realistic question booklet + OMR sheet view instead of standard CBT.',
                      checked: prefs.defaultPaperHallMode,
                    },
                    {
                      key: 'autoAdvance' as const,
                      title: 'Rapid Auto-Advance',
                      desc: 'Move directly to the next question right after locking an option.',
                      checked: prefs.autoAdvance,
                    },
                    {
                      key: 'omrDisciplineWarning' as const,
                      title: 'OMR Discipline Alert',
                      desc: 'Show a quick warning if you attempt to change an already bubbled OMR mark.',
                      checked: prefs.omrDisciplineWarning,
                    },
                  ].map((toggle) => (
                    <div
                      key={toggle.key}
                      className="py-4 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                    >
                      <div className="space-y-0.5">
                        <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                          {toggle.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {toggle.desc}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={toggle.checked}
                        onClick={() => patch({ [toggle.key]: !toggle.checked })}
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                          toggle.checked ? 'bg-[#FACC15]' : 'bg-slate-200 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#0F172A] dark:bg-white shadow-xs transition-transform ${
                            toggle.checked ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {activeModule === 'alerts' && (
              <motion.div
                key="mod-alerts"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-5"
              >
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                    Alerts &amp; Device Permissions
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Stay ahead of scheduled live tests, rank releases, and exam countdown reminders.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
                      <Bell className="w-5 h-5" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        Exam Push Alerts &amp; Permissions
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Enable or pause test countdown notifications and regional study preferences.
                      </p>
                    </div>
                  </div>
                  <motion.button
                    type="button"
                    whileHover={TACTILE_HOVER}
                    whileTap={TACTILE_TAP}
                    onClick={onOpenPermissions}
                    className="h-10 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Manage Alerts</span>
                    <ChevronRight className="w-4 h-4" />
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

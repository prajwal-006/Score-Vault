import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { sendPasswordResetEmail } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  Globe,
  KeyRound,
  Languages,
  Lock,
  Mail,
  MapPin,
  Monitor,
  Moon,
  Receipt,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Swords,
  Ticket,
  Type as TypeIcon,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { describeAccessScope, toMillisSafe } from '../lib/accessControl';
import {
  EXAM_STATE_CIRCLE_OPTIONS,
  getAllowedExamLanguages,
} from '../lib/examLanguages';
import { getEffectiveUsername } from '../lib/officialIdentity';
import { updateUserProfileFields } from '../lib/platformService';
import {
  DEFAULT_PER_EXAM_PREFERENCE,
  DEFAULT_USER_PREFERENCES,
  type ExamRunnerUiPreference,
  type FontScalePreference,
  type PerExamPreference,
  type ThemePreference,
  type TimeTrapThresholdMultiplier,
  type UserPreferences,
  type WarmPaperContrastPreference,
} from '../lib/userPreferences';
import {
  getLanguageOption,
  getSavedSiteLanguage,
  subscribeSiteLanguage,
} from '../lib/siteTranslation';
import type { UnlockedScopes, UserTier } from '../hooks/useUserTierAndScope';
import { LanguageSelector } from './LanguageSelector';
import { TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import type {
  ActiveUserPass,
  AppRoute,
  FriendRequestRecord,
  ScoreVaultPaymentRecord,
  UserProfile,
} from '../types/platform';

interface SettingsPageProps {
  userTier: UserTier;
  unlockedScopes: UnlockedScopes;
  user: User | null;
  profile: UserProfile | null;
  activeUserPasses?: ActiveUserPass[];
  paymentReceipts?: ScoreVaultPaymentRecord[];
  incomingRequestsCount?: number;
  incomingRequests?: FriendRequestRecord[];
  prefs: UserPreferences;
  onUpdatePrefs: (next: UserPreferences) => void;
  onNavigate?: (route: AppRoute) => void;
  onSignIn?: () => void;
  onOpenPermissions: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type SettingsTabId =
  | 'appearance'
  | 'profile'
  | 'security'
  | 'privacy'
  | 'notifications'
  | 'passes_receipts'
  | 'exam_prefs';

function formatShortDate(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function SettingsPage({
  userTier,
  unlockedScopes,
  user,
  profile,
  activeUserPasses = [],
  paymentReceipts = [],
  incomingRequestsCount = 0,
  prefs,
  onUpdatePrefs,
  onNavigate,
  onSignIn,
  onOpenPermissions,
  onNotify,
}: SettingsPageProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('appearance');
  const [siteLangCode, setSiteLangCode] = useState<string>(() => getSavedSiteLanguage());
  const [notifSubTab, setNotifSubTab] = useState<'alerts' | 'requests'>('alerts');

  // Quick Profile Editor state (Level 2 & Level 3)
  const [displayNameDraft, setDisplayNameDraft] = useState<string>(
    profile?.displayName || user?.displayName || ''
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);

  useEffect(() => {
    setDisplayNameDraft(profile?.displayName || user?.displayName || '');
  }, [profile?.displayName, user?.displayName]);

  useEffect(() => {
    return subscribeSiteLanguage((code) => setSiteLangCode(code));
  }, []);

  const currentLang = getLanguageOption(siteLangCode);
  const effectiveHandle = getEffectiveUsername({
    email: profile?.email || user?.email,
    usernameLower: profile?.usernameLower,
    username: profile?.username,
  });

  // Strict 3-Level Tab Registry: NEVER render tabs above the user's current tier
  const visibleTabs = useMemo(() => {
    const base: Array<{
      id: SettingsTabId;
      title: string;
      liveValue: string;
      englishOnly?: boolean;
      icon: typeof TypeIcon;
    }> = [
      {
        id: 'appearance',
        title: 'Appearance & Language',
        liveValue: `${prefs.theme} · ${currentLang.name}`,
        englishOnly: true,
        icon: Languages,
      },
    ];

    if (userTier === 'guest') {
      return base;
    }

    // Level 2 (free) + Level 3 (paid)
    base.push(
      {
        id: 'profile',
        title: 'Profile',
        liveValue: effectiveHandle ? `@${effectiveHandle}` : profile?.displayName || 'Set handle',
        icon: UserIcon,
      },
      {
        id: 'security',
        title: 'Account & Security',
        liveValue: user?.providerData?.some((p) => p.providerId === 'google.com')
          ? 'Google Linked'
          : 'Email Auth',
        icon: Shield,
      },
      {
        id: 'privacy',
        title: 'Social & Privacy',
        liveValue:
          prefs.socialPrivacy.studyHoursVisibility === 'friends_only'
            ? 'Friends Only'
            : 'Private',
        icon: Users,
      },
      {
        id: 'notifications',
        title: 'Notifications',
        liveValue:
          incomingRequestsCount > 0 ? `Alerts · ${incomingRequestsCount} Req` : 'Alerts | Requests',
        icon: Bell,
      }
    );

    if (userTier === 'paid') {
      // Level 3 ONLY: Billing/Passes & Strictly Scoped Exam Preferences
      base.push(
        {
          id: 'passes_receipts',
          title: 'My Passes & Receipts',
          liveValue: `${unlockedScopes.activePasses.length || activeUserPasses.length || 1} Active`,
          icon: Receipt,
        },
        {
          id: 'exam_prefs',
          title: 'Exam & CBT Preferences',
          liveValue: unlockedScopes.isAllAccess
            ? 'All Unlocked'
            : `${unlockedScopes.unlockedExamEntries.length} Exam${
                unlockedScopes.unlockedExamEntries.length === 1 ? '' : 's'
              }`,
          icon: BookOpen,
        }
      );
    }

    return base;
  }, [
    userTier,
    prefs.theme,
    prefs.socialPrivacy.studyHoursVisibility,
    currentLang.name,
    effectiveHandle,
    profile?.displayName,
    user?.providerData,
    incomingRequestsCount,
    unlockedScopes.activePasses.length,
    unlockedScopes.isAllAccess,
    unlockedScopes.unlockedExamEntries.length,
    activeUserPasses.length,
  ]);

  // If tier downgrades (e.g. sign out), reset activeTab safely to 'appearance'
  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab('appearance');
    }
  }, [visibleTabs, activeTab]);

  const patch = (partial: Partial<UserPreferences>, toast?: string) => {
    onUpdatePrefs({ ...prefs, ...partial });
    if (toast) onNotify(toast);
  };

  const patchSocialPrivacy = (
    partial: Partial<UserPreferences['socialPrivacy']>,
    toast?: string
  ) => {
    onUpdatePrefs({
      ...prefs,
      socialPrivacy: {
        ...prefs.socialPrivacy,
        ...partial,
      },
    });
    if (toast) onNotify(toast);
  };

  const getExamPref = (examId: string): PerExamPreference => {
    return prefs.examPreferences[examId] || { ...DEFAULT_PER_EXAM_PREFERENCE };
  };

  const patchExamPref = (
    examId: string,
    partial: Partial<PerExamPreference>,
    toast?: string
  ) => {
    const existing = getExamPref(examId);
    const updated: PerExamPreference = { ...existing, ...partial };
    onUpdatePrefs({
      ...prefs,
      examPreferences: {
        ...prefs.examPreferences,
        [examId]: updated,
      },
    });
    if (toast) onNotify(toast);
  };

  const handleReset = () => {
    onUpdatePrefs({ ...DEFAULT_USER_PREFERENCES });
    onNotify('Preferences restored to defaults.');
  };

  const handleSaveQuickProfile = async () => {
    if (!user) return;
    const clean = displayNameDraft.trim();
    if (clean.length < 2) {
      onNotify('Display name must be at least 2 characters.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      await updateUserProfileFields(user.uid, { displayName: clean });
      onNotify('Profile display name updated.');
    } catch {
      onNotify('Could not update display name right now.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendPasswordReset = async () => {
    const email = user?.email || profile?.email;
    if (!email) {
      onNotify('No email address is linked to this account.', 'error');
      return;
    }
    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, email);
      onNotify(`Password reset link sent to ${email}.`);
    } catch {
      onNotify('Could not send reset email right now.', 'error');
    } finally {
      setSendingReset(false);
    }
  };

  const themeOptions: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
    { id: 'light', label: 'Warm Paper', icon: Sun },
    { id: 'dark', label: 'Night Focus', icon: Moon },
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

  const contrastOptions: { id: WarmPaperContrastPreference; label: string; desc: string }[] = [
    { id: 'soft', label: 'Soft Warm Paper', desc: 'Gentle cream paper for long study sessions' },
    { id: 'high', label: 'High Contrast Ink', desc: 'Crisp black ink & sharper borders for rapid reading' },
  ];

  const userReceipts = useMemo(() => {
    if (!user) return [];
    return paymentReceipts.filter((r) => r.uid === user.uid);
  }, [paymentReceipts, user]);

  const tierLabel =
    userTier === 'paid'
      ? 'Active Pass Member'
      : userTier === 'free'
      ? 'Free Account'
      : 'Guest Visitor';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Compact Command Header */}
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
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                / {tierLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {userTier === 'guest'
                ? 'Customize reading appearance and UI language.'
                : userTier === 'free'
                ? 'Manage appearance, profile, privacy, and notifications.'
                : 'Manage account, active passes, receipts, and your unlocked exam preferences.'}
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

      {/* LEVEL 1 (GUEST): Clean Single-Column Appearance & Language + Sign-In Card */}
      {userTier === 'guest' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 items-start">
          <div className="rounded-3xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-xs space-y-6">
            {/* Font Size */}
            <div className="space-y-3">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                  Reading Font Size
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Scales text immediately across every page and free sample mock.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {fontOptions.map((opt) => {
                  const active = prefs.fontScale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patch({ fontScale: opt.id })}
                      className={`p-3.5 rounded-2xl border text-center transition-colors cursor-pointer flex flex-col items-center gap-1 ${
                        active
                          ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] dark:border-[#FACC15]'
                          : 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <span className={`font-display font-extrabold leading-none ${opt.sampleSizeClass}`}>
                        Aa
                      </span>
                      <span className="text-xs font-extrabold mt-1">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Warm-Paper Theme & Contrast */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                  Warm-Paper Theme &amp; Contrast
                </h2>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = prefs.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patch({ theme: opt.id }, `Switched to ${opt.label}.`)}
                      className={`h-11 inline-flex items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                          : 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {contrastOptions.map((c) => {
                  const active = prefs.warmPaperContrast === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => patch({ warmPaperContrast: c.id }, `${c.label} active.`)}
                      className={`text-left p-3.5 rounded-2xl border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#FFFBEB] dark:bg-slate-800/80'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                        {c.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {c.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* UI Language */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800">
              <LanguageSelector variant="settings" onLanguageChanged={onNotify} />
            </div>
          </div>

          {/* Single Clean Guest Sign-In Card */}
          <div className="rounded-3xl border-2 border-[#0F172A] dark:border-[#FACC15]/50 bg-[#0F172A] text-white p-6 space-y-4 shadow-md">
            <div className="w-11 h-11 rounded-2xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-white">
                Sign In to Manage Account &amp; Study Settings
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Sign in with Google or email to claim your <span className="font-mono text-[#FACC15]">@username</span>, configure privacy &amp; duel invites, and unlock exam preferences when you activate a pass.
              </p>
            </div>
            {onSignIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="w-full h-11 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>Sign In / Create Account</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      ) : (
        /* LEVEL 2 (FREE) & LEVEL 3 (PAID) PROGRESSIVE SPLIT-DECK LAYOUT */
        <div className="grid grid-cols-1 lg:grid-cols-[265px_1fr] gap-5 items-start">
          {/* Left Rail — Strictly Filtered by Tier */}
          <nav aria-label="Settings sections" className="grid grid-cols-2 lg:grid-cols-1 gap-2">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  whileHover={TACTILE_HOVER}
                  whileTap={TACTILE_TAP}
                  onClick={() => setActiveTab(tab.id)}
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
                            tab.englishOnly ? 'notranslate' : ''
                          }`}
                          translate={tab.englishOnly ? 'no' : undefined}
                        >
                          {tab.title}
                        </p>
                        <p
                          className={`text-[11px] font-mono truncate ${
                            active
                              ? 'text-[#0F172A]/80 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {tab.liveValue}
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

          {/* Right Live Workbench */}
          <div className="rounded-3xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-xs min-h-[420px]">
            <AnimatePresence mode="wait">
              {/* TAB 1: APPEARANCE & LANGUAGE (All Signed-In Tiers) */}
              {activeTab === 'appearance' && (
                <motion.div
                  key="tab-appearance"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-6"
                >
                  <div className="space-y-3">
                    <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                      Reading Size &amp; Warm-Paper Contrast
                    </h2>
                    <div className="grid grid-cols-3 gap-3">
                      {fontOptions.map((opt) => {
                        const active = prefs.fontScale === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => patch({ fontScale: opt.id })}
                            className={`p-3.5 rounded-2xl border text-center transition-colors cursor-pointer flex flex-col items-center gap-1 ${
                              active
                                ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                                : 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <span className={`font-display font-extrabold leading-none ${opt.sampleSizeClass}`}>
                              Aa
                            </span>
                            <span className="text-xs font-extrabold mt-1">{opt.label}</span>
                            <span className="text-[11px] opacity-75">{opt.tag}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 pt-2">
                      {themeOptions.map((opt) => {
                        const Icon = opt.icon;
                        const active = prefs.theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => patch({ theme: opt.id }, `Switched to ${opt.label}.`)}
                            className={`h-11 inline-flex items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                                : 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {contrastOptions.map((c) => {
                        const active = prefs.warmPaperContrast === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => patch({ warmPaperContrast: c.id }, `${c.label} active.`)}
                            className={`text-left p-3.5 rounded-2xl border transition-colors cursor-pointer ${
                              active
                                ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#FFFBEB] dark:bg-slate-800/80'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60'
                            }`}
                          >
                            <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                              {c.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {c.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-5 border-t border-slate-100 dark:border-slate-800">
                    <LanguageSelector variant="settings" onLanguageChanged={onNotify} />
                  </div>
                </motion.div>
              )}

              {/* TAB 2: PROFILE (Level 2 & Level 3) */}
              {activeTab === 'profile' && (
                <motion.div
                  key="tab-profile"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-5"
                >
                  <div>
                    <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                      Profile Identity
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Your public name, avatar, and <span className="font-mono">@username</span> shown to rivals and friends.
                    </p>
                  </div>

                  <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                    {user?.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={displayNameDraft || 'Avatar'}
                        referrerPolicy="no-referrer"
                        className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-[#0F172A] text-[#FACC15] font-display text-xl font-extrabold flex items-center justify-center">
                        {(displayNameDraft || user?.email || 'S').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#0F172A] dark:text-white truncate">
                        {profile?.displayName || user?.displayName || 'Learner'}
                      </p>
                      <p className="text-xs font-mono font-bold text-[#CA8A04] dark:text-[#FACC15]">
                        {effectiveHandle ? `@${effectiveHandle}` : 'No @username claimed yet'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200">
                      Display Name
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={displayNameDraft}
                        onChange={(e) => setDisplayNameDraft(e.target.value)}
                        maxLength={60}
                        className="flex-1 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                      />
                      <button
                        type="button"
                        disabled={savingProfile}
                        onClick={() => void handleSaveQuickProfile()}
                        className="h-10 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingProfile ? 'Saving...' : 'Save'}</span>
                      </button>
                    </div>
                  </div>

                  {onNavigate && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Want to claim or edit your <span className="font-mono">@username</span> or bio?
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigate({ view: 'profile' })}
                        className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        Open Full Profile
                      </button>
                    </div>
                  )}
                </motion.div>
              )}

              {/* TAB 3: ACCOUNT & SECURITY (Level 2 & Level 3) */}
              {activeTab === 'security' && (
                <motion.div
                  key="tab-security"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-5"
                >
                  <div>
                    <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                      Account &amp; Security
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Verified Firebase login credentials and recovery controls.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Mail className="w-4 h-4 text-slate-500 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            Account Email
                          </p>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                            {user?.email || profile?.email || 'Not linked'}
                          </p>
                        </div>
                      </div>
                      {user?.emailVerified && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                        </span>
                      )}
                    </div>

                    <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <KeyRound className="w-4 h-4 text-slate-500 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            Sign-In Provider
                          </p>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            {user?.providerData?.some((p) => p.providerId === 'google.com')
                              ? 'Google Sign-In Connected'
                              : 'Email & Password'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={sendingReset}
                        onClick={() => void handleSendPasswordReset()}
                        className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white hover:border-[#0F172A] dark:hover:border-[#FACC15] cursor-pointer disabled:opacity-60"
                      >
                        {sendingReset ? 'Sending...' : 'Reset Password'}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* TAB 4: SOCIAL & PRIVACY (Level 2 & Level 3) */}
              {activeTab === 'privacy' && (
                <motion.div
                  key="tab-privacy"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-5"
                >
                  <div>
                    <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                      Social &amp; Privacy
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Control who can view your study profile and send friend connection requests.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {/* Study Profile Visibility */}
                    <div className="py-4 first:pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <Eye className="w-4 h-4 text-[#4A7C59] mt-0.5 shrink-0" />
                        <div>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            Study Profile Visibility
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Daily study hours are never public; restrict to accepted friends or keep strictly private.
                          </p>
                        </div>
                      </div>
                      <select
                        aria-label="Study hours visibility"
                        value={prefs.socialPrivacy.studyHoursVisibility}
                        onChange={(e) =>
                          patchSocialPrivacy(
                            {
                              studyHoursVisibility: e.target.value as 'friends_only' | 'private',
                            },
                            'Study hours privacy updated.'
                          )
                        }
                        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                      >
                        <option value="friends_only">Accepted Friends Only</option>
                        <option value="private">Strictly Private (Only Me)</option>
                      </select>
                    </div>

                    {/* Duel Invite Permissions */}
                    <div className="py-4 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <Swords className="w-4 h-4 text-[#CA8A04] mt-0.5 shrink-0" />
                        <div>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            1v1 Duel Invite Permissions
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Choose who is allowed to send you live mock duel challenges.
                          </p>
                        </div>
                      </div>
                      <select
                        aria-label="Duel invite permissions"
                        value={prefs.socialPrivacy.duelInvitePermission}
                        onChange={(e) =>
                          patchSocialPrivacy(
                            {
                              duelInvitePermission: e.target.value as
                                | 'friends_only'
                                | 'anyone'
                                | 'off',
                            },
                            'Duel invite permissions updated.'
                          )
                        }
                        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                      >
                        <option value="friends_only">Friends Only</option>
                        <option value="anyone">Anyone via @username</option>
                        <option value="off">Do Not Allow Duels</option>
                      </select>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* TAB 5: NOTIFICATIONS (Alerts | Requests) — Level 2 & Level 3 */}
              {activeTab === 'notifications' && (
                <motion.div
                  key="tab-notifications"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                        Notifications
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Configure exam reminders and friend/duel request alerts.
                      </p>
                    </div>
                    <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                      <button
                        type="button"
                        onClick={() => setNotifSubTab('alerts')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                          notifSubTab === 'alerts'
                            ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Alerts
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifSubTab('requests')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                          notifSubTab === 'requests'
                            ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Requests {incomingRequestsCount > 0 ? `(${incomingRequestsCount})` : ''}
                      </button>
                    </div>
                  </div>

                  {notifSubTab === 'alerts' ? (
                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            Monthly Free All-India Live Mock Alerts
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Receive reminders before scheduled Monthly Free All-India Live Mocks and
                            study planner targets.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs.socialPrivacy.alertPushEnabled}
                          onClick={() =>
                            patchSocialPrivacy(
                              { alertPushEnabled: !prefs.socialPrivacy.alertPushEnabled },
                              'Exam alert preference saved.'
                            )
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                            prefs.socialPrivacy.alertPushEnabled
                              ? 'bg-[#FACC15]'
                              : 'bg-slate-200 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#0F172A] dark:bg-white transition-transform ${
                              prefs.socialPrivacy.alertPushEnabled
                                ? 'translate-x-5'
                                : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <Bell className="w-4 h-4 text-[#0F172A] dark:text-[#FACC15] mt-0.5 shrink-0" />
                          <div>
                            <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                              Browser Push &amp; Device Permissions
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Manage browser notification permissions cleanly at any time.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={onOpenPermissions}
                          className="h-9 px-3.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer shrink-0"
                        >
                          Manage Permissions
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            Friend &amp; Rival Request Alerts
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Notify me when a learner sends a Connect request or Co-Study invite.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs.socialPrivacy.friendRequestAlertsEnabled}
                          onClick={() =>
                            patchSocialPrivacy(
                              {
                                friendRequestAlertsEnabled:
                                  !prefs.socialPrivacy.friendRequestAlertsEnabled,
                              },
                              'Request alert preference saved.'
                            )
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                            prefs.socialPrivacy.friendRequestAlertsEnabled
                              ? 'bg-[#FACC15]'
                              : 'bg-slate-200 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#0F172A] dark:bg-white transition-transform ${
                              prefs.socialPrivacy.friendRequestAlertsEnabled
                                ? 'translate-x-5'
                                : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate({ view: 'rivals' })}
                          className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          View Pending Requests ({incomingRequestsCount})
                        </button>
                      )}
                    </div>
                  )}
                </motion.div>
              )}

              {/* TAB 6: MY PASSES & RECEIPTS (Level 3 — PAID ONLY) */}
              {userTier === 'paid' && activeTab === 'passes_receipts' && (
                <motion.div
                  key="tab-passes"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                        My Passes &amp; Razorpay Receipts
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Your active exam entitlements, expiry dates, and payment history.
                      </p>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate({ view: 'passes' })}
                        className="h-9 px-3.5 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                      >
                        Explore More Passes
                      </button>
                    )}
                  </div>

                  {/* Active Passes List */}
                  <div className="space-y-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Active Passes ({unlockedScopes.activePasses.length})
                    </p>
                    {unlockedScopes.activePasses.length === 0 ? (
                      <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
                        All-Access entitlement active on your account.
                      </div>
                    ) : (
                      unlockedScopes.activePasses.map((pass) => {
                        const expMs = toMillisSafe(pass.expiresAt);
                        const daysLeft = Math.max(
                          0,
                          Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000))
                        );
                        const scopeDesc = describeAccessScope(pass.accessScope);
                        return (
                          <div
                            key={pass.id}
                            className="p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/50 bg-emerald-50/40 dark:bg-emerald-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <Ticket className="w-4 h-4 text-[#4A7C59] shrink-0" />
                                <p className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                                  {pass.planTitle}
                                </p>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                Scope: {scopeDesc.summary}
                              </p>
                            </div>
                            <div className="text-left sm:text-right font-mono text-xs shrink-0">
                              <p className="font-bold text-emerald-700 dark:text-emerald-400">
                                {daysLeft} days remaining
                              </p>
                              <p className="text-[11px] text-slate-500">
                                Valid till {formatShortDate(expMs)}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Payment Receipts */}
                  <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Payment Receipts ({userReceipts.length})
                    </p>
                    {userReceipts.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Razorpay receipts from your pass activations will appear here automatically.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        {userReceipts.slice(0, 12).map((rcp) => (
                          <div
                            key={rcp.id}
                            className="px-4 py-3 bg-white dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CreditCard className="w-4 h-4 text-slate-400 shrink-0" />
                              <div className="min-w-0">
                                <p className="font-bold text-[#0F172A] dark:text-white truncate">
                                  {rcp.title || rcp.paymentType}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500 truncate">
                                  {rcp.razorpayPaymentId || rcp.id}
                                </p>
                              </div>
                            </div>
                            <div className="text-right font-mono shrink-0">
                              <p className="font-extrabold text-[#0F172A] dark:text-white">
                                ₹{rcp.amountINR}
                              </p>
                              <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                {rcp.status}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}

              {/* TAB 7: EXAM & CBT PREFERENCES — STRICTLY SCOPED TO UNLOCKED EXAMS (Level 3 ONLY) */}
              {userTier === 'paid' && activeTab === 'exam_prefs' && (
                <motion.div
                  key="tab-exam-prefs"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-6"
                >
                  <div>
                    <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                      Exam &amp; CBT Preferences
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Strictly scoped to the exam(s) unlocked by your active pass. Languages automatically follow official examination rules.
                    </p>
                  </div>

                  {/* Strictly Scoped Per-Exam Cards — ONLY unlockedScopes.unlockedExamEntries */}
                  <div className="space-y-4">
                    {unlockedScopes.unlockedExamEntries.map((entry) => {
                      const ep = getExamPref(entry.id);
                      const resolvedPolicy = getAllowedExamLanguages(
                        entry.policyKey,
                        entry.label,
                        entry.category,
                        entry.requiresStateCircle ? ep.stateOrCircle || 'Karnataka' : undefined
                      );
                      const validSelectedLang = resolvedPolicy.allowedCodes.includes(
                        ep.examLanguage
                      )
                        ? ep.examLanguage
                        : resolvedPolicy.allowedCodes[0] || 'en';

                      return (
                        <div
                          key={entry.id}
                          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 sm:p-5 space-y-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800">
                            <div>
                              <p className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                                {entry.label}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {resolvedPolicy.policyLabel}
                              </p>
                            </div>
                            <span className="font-mono text-[11px] font-bold text-[#4A7C59] dark:text-emerald-400">
                              {entry.category}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Calm UI vs TCS/IBPS Exam-Hall CBT */}
                            <div className="space-y-1.5">
                              <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200 flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-[#CA8A04]" />
                                Test Runner Interface
                              </label>
                              <div className="grid grid-cols-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1">
                                {(
                                  [
                                    { id: 'calm', label: 'Calm ScoreVault' },
                                    { id: 'cbt', label: 'TCS/IBPS CBT' },
                                  ] as Array<{ id: ExamRunnerUiPreference; label: string }>
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      patchExamPref(
                                        entry.id,
                                        { runnerTheme: opt.id },
                                        `${entry.label}: ${opt.label} set as default.`
                                      )
                                    }
                                    className={`py-1.5 px-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                                      ep.runnerTheme === opt.id
                                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                                        : 'text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Time-Trap Alert Threshold */}
                            <div className="space-y-1.5">
                              <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200 flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-rose-500" />
                                Time-Trap Alert Threshold
                              </label>
                              <select
                                aria-label={`${entry.label} Time-Trap alert threshold`}
                                value={ep.timeTrapMultiplier}
                                onChange={(e) =>
                                  patchExamPref(
                                    entry.id,
                                    {
                                      timeTrapMultiplier: Number(
                                        e.target.value
                                      ) as TimeTrapThresholdMultiplier,
                                    },
                                    `${entry.label}: Time-Trap threshold updated.`
                                  )
                                }
                                className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                              >
                                <option value={1.5}>Strict (1.5× ideal pace)</option>
                                <option value={1.8}>Balanced (1.8× ideal pace — Default)</option>
                                <option value={2.0}>Moderate (2.0× ideal pace)</option>
                                <option value={2.5}>Relaxed (2.5× ideal pace)</option>
                              </select>
                            </div>

                            {/* State / Circle Picker (ONLY for State/Circle Clerical & RRB Exams) */}
                            {entry.requiresStateCircle && (
                              <div className="space-y-1.5">
                                <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200 flex items-center gap-1.5">
                                  <MapPin className="w-3.5 h-3.5 text-[#4A7C59]" />
                                  Exam State / Circle
                                </label>
                                <select
                                  aria-label={`${entry.label} state or circle`}
                                  value={ep.stateOrCircle || 'Karnataka'}
                                  onChange={(e) => {
                                    const nextState = e.target.value;
                                    const nextPolicy = getAllowedExamLanguages(
                                      entry.policyKey,
                                      entry.label,
                                      entry.category,
                                      nextState
                                    );
                                    const nextLang = nextPolicy.allowedCodes.includes(
                                      ep.examLanguage
                                    )
                                      ? ep.examLanguage
                                      : 'en';
                                    patchExamPref(
                                      entry.id,
                                      { stateOrCircle: nextState, examLanguage: nextLang },
                                      `${entry.label}: Circle set to ${nextState}.`
                                    );
                                  }}
                                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                                >
                                  {EXAM_STATE_CIRCLE_OPTIONS.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {/* Official Permitted Language Medium */}
                            <div className="space-y-1.5">
                              <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200 flex items-center gap-1.5">
                                <Globe className="w-3.5 h-3.5 text-sky-600" />
                                Permitted Exam Medium
                              </label>
                              <select
                                aria-label={`${entry.label} exam medium`}
                                value={validSelectedLang}
                                onChange={(e) =>
                                  patchExamPref(
                                    entry.id,
                                    { examLanguage: e.target.value },
                                    `${entry.label}: Medium updated.`
                                  )
                                }
                                className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                              >
                                {resolvedPolicy.languages.map((lang) => (
                                  <option key={lang.code} value={lang.code}>
                                    {lang.code === 'en'
                                      ? 'English'
                                      : `${lang.name} (${lang.nativeName})`}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </div>
  );
}

import type { User } from 'firebase/auth';
import {
  Bell,
  Eye,
  Languages,
  Monitor,
  Moon,
  RotateCcw,
  Shield,
  Sun,
  Type as TypeIcon,
} from 'lucide-react';
import {
  DEFAULT_USER_PREFERENCES,
  type FontScalePreference,
  type ThemePreference,
  type UserPreferences,
} from '../lib/userPreferences';
import type { UnlockedScopes, UserTier } from '../hooks/useUserTierAndScope';
import { LanguageSelector } from './LanguageSelector';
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

const THEME_OPTIONS: Array<{ id: ThemePreference; label: string; icon: typeof Sun }> = [
  { id: 'light', label: 'Warm Paper', icon: Sun },
  { id: 'dark', label: 'Night Focus', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

const FONT_SCALE_OPTIONS: Array<{ id: FontScalePreference; label: string }> = [
  { id: 'sm', label: 'Small' },
  { id: 'md', label: 'Medium' },
  { id: 'lg', label: 'Large' },
];

export function SettingsPage({
  prefs,
  onUpdatePrefs,
  onOpenPermissions,
  onNotify,
}: SettingsPageProps) {
  const isStudyVisible = prefs.socialPrivacy.studyHoursVisibility !== 'private';
  const alertsEnabled = prefs.socialPrivacy.alertPushEnabled;

  const handleTogglePrivacy = () => {
    const nextVisibility = isStudyVisible ? 'private' : 'friends_only';
    onUpdatePrefs({
      ...prefs,
      socialPrivacy: {
        ...prefs.socialPrivacy,
        studyHoursVisibility: nextVisibility,
      },
    });
    onNotify(
      nextVisibility === 'friends_only'
        ? 'Study visibility set to Friends.'
        : 'Study visibility set to Private.'
    );
  };

  const handleToggleAlerts = () => {
    const next = !alertsEnabled;
    onUpdatePrefs({
      ...prefs,
      socialPrivacy: {
        ...prefs.socialPrivacy,
        alertPushEnabled: next,
      },
    });
    onNotify(next ? 'Notifications enabled.' : 'Notifications muted.');
  };

  const handleResetDefaults = () => {
    onUpdatePrefs({ ...DEFAULT_USER_PREFERENCES });
    onNotify('Settings reset to defaults.');
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Crisp Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          Settings
        </h1>
        <button
          type="button"
          onClick={handleResetDefaults}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>
      </div>

      {/* Theme */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Sun className="w-4 h-4 text-amber-500" />
          <h2>Theme</h2>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {THEME_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = prefs.theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdatePrefs({ ...prefs, theme: opt.id })}
                className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-amber-400/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Reading Size */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <TypeIcon className="w-4 h-4 text-amber-500" />
          <h2>Reading Size</h2>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {FONT_SCALE_OPTIONS.map((opt) => {
            const active = prefs.fontScale === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdatePrefs({ ...prefs, fontScale: opt.id })}
                className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-amber-400/70'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Language */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Languages className="w-4 h-4 text-amber-500" />
          <h2>Language</h2>
        </div>
        <LanguageSelector variant="settings" onLanguageChanged={onNotify} />
      </section>

      {/* Privacy & Alerts */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Eye className="w-4 h-4 text-slate-400" />
            <span>Share Study Activity with Friends</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isStudyVisible}
            onClick={handleTogglePrivacy}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              isStudyVisible ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                isStudyVisible ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Bell className="w-4 h-4 text-slate-400" />
            <span>Exam &amp; Update Alerts</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={alertsEnabled}
            onClick={handleToggleAlerts}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              alertsEnabled ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                alertsEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Shield className="w-4 h-4 text-slate-400" />
            <span>Browser Permissions</span>
          </div>
          <button
            type="button"
            onClick={onOpenPermissions}
            className="px-3.5 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Manage
          </button>
        </div>
      </section>
    </div>
  );
}

export default SettingsPage;

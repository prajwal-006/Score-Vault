import type { User } from 'firebase/auth';
import {
  FileText,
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
import { CircuitButton, CircuitSolderPad } from './CircuitPrimitives';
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
  user,
  prefs,
  onUpdatePrefs,
  onNavigate,
  onOpenPermissions,
  onNotify,
}: SettingsPageProps) {
  const isSignedIn = Boolean(user);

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
        {isSignedIn && (
          <CircuitButton
            variant="secondary"
            size="sm"
            circuitFrom="settings"
            onClick={handleResetDefaults}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </CircuitButton>
        )}
      </div>

      {/* Theme (signed-in users; guests use the simple toggle in the top bar) */}
      {isSignedIn && (
        <section className="sv-card-amber p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--sv-ink)]">
            <Sun className="w-4 h-4 text-[#C2410C] dark:text-[#FACC15]" />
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
                  className={`sv-circuit-node-btn relative flex items-center justify-center gap-2 px-3 py-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'border-[#0F766E] dark:border-[#FACC15] bg-[#0F766E] dark:bg-[#FACC15] text-white dark:text-[#050914] shadow-sm'
                      : 'border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-ink)] hover:border-[#0F766E] dark:hover:border-[#38BDF8]'
                  }`}
                >
                  <CircuitSolderPad side="inline" energized={active} tone={active ? 'gold' : 'slate'} />
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Reading Size (visible to everyone) */}
      <section className="sv-card-teal p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--sv-ink)]">
          <TypeIcon className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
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
                className={`sv-circuit-node-btn relative inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'border-[#0F766E] dark:border-[#FACC15] bg-[#0F766E] dark:bg-[#FACC15] text-white dark:text-[#050914] shadow-sm'
                    : 'border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-ink)] hover:border-[#0F766E] dark:hover:border-[#38BDF8]'
                }`}
              >
                <CircuitSolderPad side="inline" energized={active} tone={active ? 'gold' : 'slate'} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Language (visible to everyone) */}
      <section className="sv-card-indigo p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--sv-ink)]">
          <Languages className="w-4 h-4 text-[#4338CA] dark:text-[#818CF8]" />
          <h2>Language</h2>
        </div>
        <LanguageSelector variant="settings" onLanguageChanged={onNotify} />
      </section>

      {/* Browser Permissions (signed-in users only) */}
      {isSignedIn && (
        <section className="sv-card-slate">
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--sv-ink)]">
              <Shield className="w-4 h-4 text-[#0F766E] dark:text-[#38BDF8]" />
              <span>Browser Permissions</span>
            </div>
            <CircuitButton
              variant="secondary"
              size="sm"
              circuitFrom="settings"
              onClick={onOpenPermissions}
            >
              <span>Manage</span>
            </CircuitButton>
          </div>
        </section>
      )}

      {/* Tablet-only Policies placement (Phone uses the slide drawer; Laptop & Desktop use the Footer) */}
      {onNavigate && (
        <section className="hidden md:block lg:hidden sv-card-slate p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--sv-ink)]">
            <FileText className="w-4 h-4 text-[#0F766E] dark:text-[#38BDF8]" />
            <h2>Policies &amp; Info</h2>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold">
            {(isSignedIn
              ? ([
                  { section: 'about', label: 'About' },
                  { section: 'contact', label: 'Contact' },
                  { section: 'terms', label: 'Terms' },
                  { section: 'privacy', label: 'Privacy' },
                  { section: 'refund', label: 'Refunds' },
                ] as const)
              : ([
                  { section: 'terms', label: 'Terms' },
                  { section: 'privacy', label: 'Privacy' },
                  { section: 'refund', label: 'Refunds' },
                ] as const)
            ).map((item) => (
              <button
                key={item.section}
                type="button"
                onClick={() => onNavigate({ view: 'legal', section: item.section })}
                className="text-slate-700 dark:text-slate-300 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] hover:underline transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default SettingsPage;

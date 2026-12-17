import { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookMarked,
  Brain,
  Calendar,
  Flame,
  Gift,
  HeartHandshake,
  HelpCircle,
  Inbox,
  Layers,
  Loader2,
  Megaphone,
  MessageSquarePlus,
  Mic,
  QrCode,
  Radio,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { saveSiteSettings } from '../../lib/platformService';
import type { SiteSettings } from '../../types/platform';

interface AdminFeatureSwitchesTabProps {
  siteSettings: SiteSettings;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type FeatureKey =
  | 'passesEnabled'
  | 'calendarEnabled'
  | 'activeRecallEnabled'
  | 'mistakeVaultEnabled'
  | 'focusVaultEnabled'
  | 'dailySprintEnabled'
  | 'freeSampleEnabled'
  | 'monthlyFreeMockEnabled'
  | 'friendsEnabled'
  | 'showSidebarFeedbackButton'
  | 'referralEnabled'
  | 'gamificationEnabled'
  | 'leaderboardEnabled'
  | 'notificationsEnabled'
  | 'donationsEnabled'
  | 'faqDrawerEnabled'
  | 'queryWidgetEnabled'
  | 'razorpayEnabled'
  | 'manualQrModeEnabled'
  | 'voiceInputEnabled'
  | 'showAnnouncement'
  | 'maintenanceMode';

interface FeatureItem {
  key: FeatureKey;
  label: string;
  description: string;
  icon: typeof Brain;
  defaultOn: boolean;
  invertHighlight?: boolean;
}

interface FeatureGroup {
  title: string;
  items: FeatureItem[];
}

const FEATURE_GROUPS: FeatureGroup[] = [
  {
    title: 'Exams & Study Modules',
    items: [
      {
        key: 'activeRecallEnabled',
        label: 'Active Recall Hub',
        description: 'Show Active Recall button and recall drills',
        icon: Brain,
        defaultOn: true,
      },
      {
        key: 'mistakeVaultEnabled',
        label: 'Mistake Vault',
        description: 'Show Mistake Vault in left sidebar & analysis',
        icon: BookMarked,
        defaultOn: true,
      },
      {
        key: 'calendarEnabled',
        label: 'Exam Calendar',
        description: 'Show Calendar in left sidebar & mobile bar',
        icon: Calendar,
        defaultOn: true,
      },
      {
        key: 'focusVaultEnabled',
        label: 'Focus Study Vault',
        description: 'Allow distraction-free focus timer & study rooms',
        icon: Flame,
        defaultOn: true,
      },
      {
        key: 'dailySprintEnabled',
        label: 'Daily 10-Min Speed Sprint',
        description: 'Allow launching daily speed sprint sessions',
        icon: Zap,
        defaultOn: true,
      },
      {
        key: 'freeSampleEnabled',
        label: 'Free Sample Mock',
        description: 'Allow students to launch the permanent free sample test',
        icon: Sparkles,
        defaultOn: true,
      },
      {
        key: 'monthlyFreeMockEnabled',
        label: 'Monthly Live Mock',
        description: 'Enable scheduled monthly free All-India live mock',
        icon: Radio,
        defaultOn: true,
      },
    ],
  },
  {
    title: 'Community, Rewards & Social',
    items: [
      {
        key: 'showSidebarFeedbackButton',
        label: 'Public Community Feed',
        description: 'Show Public Feed button & modal in sidebar',
        icon: MessageSquarePlus,
        defaultOn: true,
      },
      {
        key: 'friendsEnabled',
        label: 'Find Friends & Study Requests',
        description: 'Show Find Friends and friend connect requests',
        icon: Users,
        defaultOn: true,
      },
      {
        key: 'referralEnabled',
        label: 'Refer & Earn',
        description: 'Show Refer & Earn wallet and invite links',
        icon: Gift,
        defaultOn: true,
      },
      {
        key: 'gamificationEnabled',
        label: 'XP, Ranks & Streaks',
        description: 'Award XP, badges, and streaks on submissions',
        icon: Trophy,
        defaultOn: true,
      },
      {
        key: 'leaderboardEnabled',
        label: 'Progress & Leaderboard Stats',
        description: 'Show leaderboard rankings and rank badges',
        icon: Layers,
        defaultOn: true,
      },
    ],
  },
  {
    title: 'Store, Payments & Alerts',
    items: [
      {
        key: 'passesEnabled',
        label: 'Courses & Pricing Store',
        description: 'Show Courses & Pricing tab in sidebar & mobile nav',
        icon: ShoppingBag,
        defaultOn: true,
      },
      {
        key: 'razorpayEnabled',
        label: 'Razorpay Checkout Gateway',
        description: 'ON = Cards, UPI & AutoPay active (auto-uses QR if switched OFF)',
        icon: Zap,
        defaultOn: true,
      },
      {
        key: 'manualQrModeEnabled',
        label: 'Manual QR & UTR Verification',
        description: 'ON = UPI QR + UTR approval active (auto-uses Razorpay if switched OFF)',
        icon: QrCode,
        defaultOn: false,
      },
      {
        key: 'notificationsEnabled',
        label: 'Notifications Bell & Inbox',
        description: 'Show top-bar notification bell & push alerts inbox',
        icon: Bell,
        defaultOn: true,
      },
      {
        key: 'donationsEnabled',
        label: 'Back the Vault (Support)',
        description: 'Show Back the Vault support option in sidebar',
        icon: HeartHandshake,
        defaultOn: true,
      },
    ],
  },
  {
    title: 'Help Widgets & Site Controls',
    items: [
      {
        key: 'faqDrawerEnabled',
        label: 'FAQs Slide Drawer',
        description: 'Show FAQs in sidebar and mobile FAQ tab',
        icon: HelpCircle,
        defaultOn: true,
      },
      {
        key: 'queryWidgetEnabled',
        label: 'Corner Query & Report Box',
        description: 'Show bottom-right Ask Query support launcher',
        icon: Inbox,
        defaultOn: true,
      },
      {
        key: 'voiceInputEnabled',
        label: 'Voice Input Controls',
        description: 'Allow browser microphone permission controls',
        icon: Mic,
        defaultOn: true,
      },
      {
        key: 'showAnnouncement',
        label: 'Top Notice Strip',
        description: 'Show top announcement bar across student pages',
        icon: Megaphone,
        defaultOn: false,
      },
      {
        key: 'maintenanceMode',
        label: 'Maintenance Mode (Pause Site)',
        description: 'Temporarily pause student access while admins stay active',
        icon: AlertTriangle,
        defaultOn: false,
        invertHighlight: true,
      },
    ],
  },
];

export function AdminFeatureSwitchesTab({
  siteSettings,
  onNotify,
}: AdminFeatureSwitchesTabProps) {
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const isEnabled = (item: FeatureItem): boolean => {
    const val = siteSettings[item.key];
    if (typeof val === 'boolean') return val;
    return item.defaultOn;
  };

  const toggleSwitch = async (item: FeatureItem) => {
    if (pendingKey) return;
    const nextValue = !isEnabled(item);
    setPendingKey(item.key);
    try {
      const updates: Partial<SiteSettings> = { [item.key]: nextValue };
      let failoverNote = '';
      if (item.key === 'razorpayEnabled' && !nextValue && !siteSettings.manualQrModeEnabled) {
        updates.manualQrModeEnabled = true;
        failoverNote = ' Manual QR auto-enabled so checkouts keep working.';
      } else if (item.key === 'manualQrModeEnabled' && !nextValue && siteSettings.razorpayEnabled === false) {
        updates.razorpayEnabled = true;
        failoverNote = ' Razorpay auto-enabled so checkouts keep working.';
      }
      await saveSiteSettings({
        ...siteSettings,
        ...updates,
      });
      onNotify(`${item.label} turned ${nextValue ? 'ON' : 'OFF'}.${failoverNote}`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : `Could not update ${item.label}.`,
        'error'
      );
    } finally {
      setPendingKey(null);
    }
  };

  const handleResetDefaults = async () => {
    if (pendingKey) return;
    setPendingKey('__reset__');
    try {
      await saveSiteSettings({
        ...siteSettings,
        passesEnabled: true,
        calendarEnabled: true,
        activeRecallEnabled: true,
        mistakeVaultEnabled: true,
        focusVaultEnabled: true,
        dailySprintEnabled: true,
        freeSampleEnabled: true,
        monthlyFreeMockEnabled: true,
        friendsEnabled: true,
        showSidebarFeedbackButton: true,
        referralEnabled: true,
        gamificationEnabled: true,
        leaderboardEnabled: true,
        notificationsEnabled: true,
        donationsEnabled: true,
        faqDrawerEnabled: true,
        queryWidgetEnabled: true,
        voiceInputEnabled: true,
        maintenanceMode: false,
      });
      onNotify('All standard student features switched ON.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to reset switches.', 'error');
    } finally {
      setPendingKey(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-5 py-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            Feature ON / OFF Switches
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tap any switch to hide or show features across the site immediately.
          </p>
        </div>

        <button
          type="button"
          disabled={pendingKey !== null}
          onClick={() => void handleResetDefaults()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          {pendingKey === '__reset__' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RotateCcw className="w-3.5 h-3.5" />
          )}
          <span>Turn All Features ON</span>
        </button>
      </div>

      <div className="space-y-5">
        {FEATURE_GROUPS.map((group) => (
          <section
            key={group.title}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
          >
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {group.title}
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {group.items.map((item) => {
                const Icon = item.icon;
                const checked = isEnabled(item);
                const busy = pendingKey === item.key;

                return (
                  <div
                    key={item.key}
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-colors ${
                      checked && item.invertHighlight
                        ? 'border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/20'
                        : 'border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          checked
                            ? item.invertHighlight
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                            : 'bg-slate-200/70 dark:bg-slate-800 text-slate-400'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={item.label}
                      disabled={pendingKey !== null}
                      onClick={() => void toggleSwitch(item)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        checked
                          ? item.invertHighlight
                            ? 'bg-[#D97706]'
                            : 'bg-[#0F172A] dark:bg-[#FACC15]'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin mx-auto text-white dark:text-slate-950" />
                      ) : (
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                            checked
                              ? item.invertHighlight
                                ? 'translate-x-6 bg-white'
                                : 'translate-x-6 bg-[#FACC15] dark:bg-[#0F172A]'
                              : 'translate-x-1 bg-white'
                          }`}
                        />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

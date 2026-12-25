import { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookMarked,
  Brain,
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
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { saveSiteSettings } from '../../lib/platformService';
import { deleteCustomHubButtonWithBoard } from '../../lib/hubButtonsService';
import type { HubButtonConfig, SiteSettings } from '../../types/platform';
import { DoubleConfirmModal, useDoubleConfirm } from './DoubleConfirmModal';

interface AdminFeatureSwitchesTabProps {
  siteSettings: SiteSettings;
  hubButtons?: HubButtonConfig[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type FeatureKey =
  | 'passesEnabled'
  | 'activeRecallEnabled'
  | 'mistakeVaultEnabled'
  | 'focusVaultEnabled'
  | 'dailySprintEnabled'
  | 'freeSampleEnabled'
  | 'friendsEnabled'
  | 'showSidebarFeedbackButton'
  | 'referralEnabled'
  | 'gamificationEnabled'
  | 'leaderboardEnabled'
  | 'notificationsEnabled'
  | 'donationsEnabled'
  | 'faqDrawerEnabled'
  | 'queryWidgetEnabled'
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
    title: 'Store & Alerts',
    items: [
      {
        key: 'passesEnabled',
        label: 'Courses & Pricing Store',
        description: 'Show pricing tab in navigation',
        icon: ShoppingBag,
        defaultOn: true,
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

function getLinkedHubButtons(key: FeatureKey, buttons: HubButtonConfig[]): HubButtonConfig[] {
  if (key === 'activeRecallEnabled') {
    return buttons.filter(
      (b) =>
        b.targetType === 'active_recall' ||
        (b.targetType === 'custom_tree' && b.treeMode === 'active_recall')
    );
  }
  const routeByFeature: Partial<Record<FeatureKey, HubButtonConfig['targetRoute']>> = {
    passesEnabled: 'passes',
    mistakeVaultEnabled: 'revision',
    referralEnabled: 'refer',
    faqDrawerEnabled: 'faq',
    leaderboardEnabled: 'progress',
  };
  const route = routeByFeature[key];
  if (!route) return [];
  return buttons.filter((b) => b.targetType === 'route' && b.targetRoute === route);
}

export function AdminFeatureSwitchesTab({
  siteSettings,
  hubButtons = [],
  onNotify,
}: AdminFeatureSwitchesTabProps) {
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const { doubleConfirmRequest, requestDoubleConfirm, closeDoubleConfirm } = useDoubleConfirm();
  const [maxAttemptsInput, setMaxAttemptsInput] = useState<string>(() =>
    String(
      typeof siteSettings.maxAttemptsPerTest === 'number' &&
        Number.isFinite(siteSettings.maxAttemptsPerTest)
        ? Math.max(1, Math.min(20, Math.floor(siteSettings.maxAttemptsPerTest)))
        : 3
    )
  );

  const handleSaveMaxAttempts = async () => {
    if (pendingKey) return;
    const parsed = Math.floor(Number(maxAttemptsInput));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 20) {
      onNotify('Enter a number between 1 and 20.', 'error');
      return;
    }
    setPendingKey('__maxAttempts__');
    try {
      await saveSiteSettings({
        ...siteSettings,
        maxAttemptsPerTest: parsed,
      });
      setMaxAttemptsInput(String(parsed));
      onNotify(`Max attempts per test set to ${parsed}.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not update attempt limit.',
        'error'
      );
    } finally {
      setPendingKey(null);
    }
  };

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
      await saveSiteSettings({
        ...siteSettings,
        [item.key]: nextValue,
      });
      onNotify(`${item.label} turned ${nextValue ? 'ON' : 'OFF'}.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : `Could not update ${item.label}.`,
        'error'
      );
    } finally {
      setPendingKey(null);
    }
  };

  const handleRemoveFeatureWithLinks = (item: FeatureItem) => {
    if (pendingKey) return;
    const linked = getLinkedHubButtons(item.key, hubButtons);
    const extras: string[] = [];
    if (linked.length > 0) {
      extras.push(`${linked.length} linked home button${linked.length === 1 ? '' : 's'} (${linked.map((b) => b.title).join(', ')})`);
    }
    if (item.key === 'freeSampleEnabled' && siteSettings.freeSampleTestId) {
      extras.push('linked free sample test link');
    }
    if (item.key === 'showAnnouncement' && siteSettings.announcementText?.trim()) {
      extras.push('saved top notice banner text');
    }

    const impactSummary =
      extras.length > 0
        ? `This will turn OFF "${item.label}" across the website and permanently remove: ${extras.join(', ')}. Changes sync automatically to Google Sheets when connected.`
        : `This will turn OFF "${item.label}" and hide all its buttons, tabs, and links across the website immediately. Changes sync automatically to Google Sheets when connected.`;

    requestDoubleConfirm({
      title: item.label,
      message: impactSummary,
      confirmLabel: 'Remove Feature & Links (2/2)',
      onConfirm: async () => {
        setPendingKey(item.key);
        try {
          const patch: Partial<SiteSettings> = {
            [item.key]: false,
          };
          if (item.key === 'freeSampleEnabled') {
            patch.freeSampleTestId = '';
            patch.freeSampleTitle = '';
            patch.freeSampleSubtitle = '';
          }
          if (item.key === 'showAnnouncement') {
            patch.announcementText = '';
          }
          await saveSiteSettings({
            ...siteSettings,
            ...patch,
          });
          let removedButtons = 0;
          for (const btn of linked) {
            await deleteCustomHubButtonWithBoard(btn);
            removedButtons += 1;
          }
          onNotify(
            removedButtons > 0
              ? `Removed ${item.label} and ${removedButtons} linked button${removedButtons === 1 ? '' : 's'}.`
              : `Removed ${item.label} and its linked website connections.`
          );
        } catch (err) {
          onNotify(
            err instanceof Error ? err.message : `Could not remove ${item.label}.`,
            'error'
          );
        } finally {
          setPendingKey(null);
        }
      },
    });
  };

  const handleResetDefaults = async () => {
    if (pendingKey) return;
    setPendingKey('__reset__');
    try {
      await saveSiteSettings({
        ...siteSettings,
        passesEnabled: true,
        activeRecallEnabled: true,
        mistakeVaultEnabled: true,
        focusVaultEnabled: true,
        dailySprintEnabled: true,
        freeSampleEnabled: true,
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

      <section className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
            Max Attempts / Test
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Default 3 · Range 1–20
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={20}
            value={maxAttemptsInput}
            onChange={(e) => setMaxAttemptsInput(e.target.value)}
            aria-label="Max attempts per test"
            className="w-20 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm font-bold text-slate-900 dark:text-white text-center focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#FACC15]"
          />
          <button
            type="button"
            disabled={pendingKey !== null}
            onClick={() => void handleSaveMaxAttempts()}
            className="h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
          >
            {pendingKey === '__maxAttempts__' ? 'Saving…' : 'Save'}
          </button>
        </div>
      </section>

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
                const linkedCount = getLinkedHubButtons(item.key, hubButtons).length;
                const canCascadeRemove = !item.invertHighlight && (checked || linkedCount > 0);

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
                          {linkedCount > 0 ? ` · ${linkedCount} linked button${linkedCount === 1 ? '' : 's'}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {canCascadeRemove && (
                        <button
                          type="button"
                          disabled={pendingKey !== null}
                          onClick={() => handleRemoveFeatureWithLinks(item)}
                          title={`Remove ${item.label} & linked buttons`}
                          aria-label={`Remove ${item.label} and linked buttons`}
                          className="w-7 h-7 rounded-lg flex items-center justify-center border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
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
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <DoubleConfirmModal
        request={doubleConfirmRequest}
        onClose={closeDoubleConfirm}
      />
    </div>
  );
}

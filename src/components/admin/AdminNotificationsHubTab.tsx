import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Gift,
  LayoutTemplate,
  Megaphone,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteBroadcastBanner,
  saveSiteSettings,
  seedDefaultBroadcastBanners,
  upsertBroadcastBanner,
} from '../../lib/platformService';
import type {
  BannerAudience,
  BannerCtaAction,
  BannerSlot,
  BannerTheme,
  BroadcastBanner,
  CouponCode,
  SiteSettings,
} from '../../types/platform';
import { AdminPushNotificationsTab } from './AdminPushNotificationsTab';
import { DoubleConfirmModal, useDoubleConfirm } from './DoubleConfirmModal';

type HubSectionId = 'all' | BannerSlot | 'bell_push';

interface AdminNotificationsHubTabProps {
  siteSettings: SiteSettings;
  banners: BroadcastBanner[];
  coupons: CouponCode[];
  initialSection?: HubSectionId;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

interface NotificationTypeMeta {
  id: BannerSlot;
  label: string;
  shortLabel: string;
  whereItShows: string;
  defaultTheme: BannerTheme;
  defaultAudience: BannerAudience;
  icon: typeof Megaphone;
}

const NOTIFICATION_TYPES: NotificationTypeMeta[] = [
  {
    id: 'welcome_ad',
    label: 'Entry Post Popup',
    shortLabel: 'Entry Post',
    whereItShows: 'Opens as a clean post popup when visitors enter the website.',
    defaultTheme: 'slate',
    defaultAudience: 'all',
    icon: Gift,
  },
  {
    id: 'top_bar',
    label: 'Top Announcement Bar',
    shortLabel: 'Top Bar',
    whereItShows: 'Slim announcement strip pinned across the top of the website.',
    defaultTheme: 'royal',
    defaultAudience: 'all',
    icon: Megaphone,
  },
  {
    id: 'urgent_alert',
    label: 'Urgent Alert Strip',
    shortLabel: 'Urgent Alert',
    whereItShows: 'High-visibility bar for exam deadlines, admit cards, or urgent updates.',
    defaultTheme: 'urgent',
    defaultAudience: 'all',
    icon: AlertTriangle,
  },
  {
    id: 'promo_spotlight',
    label: 'Homepage Spotlight Post',
    shortLabel: 'Spotlight',
    whereItShows: 'Featured notice card displayed inside the Explore Exams hub.',
    defaultTheme: 'royal',
    defaultAudience: 'all',
    icon: LayoutTemplate,
  },
  {
    id: 'floating_offer',
    label: 'Floating Corner Card',
    shortLabel: 'Corner Card',
    whereItShows: 'Compact bottom-left notice card with optional promo code and button.',
    defaultTheme: 'emerald',
    defaultAudience: 'all',
    icon: Sparkles,
  },
];

const AUDIENCE_OPTIONS: Array<{ value: BannerAudience; label: string }> = [
  { value: 'all', label: 'Everyone (All Visitors)' },
  { value: 'new_visitors', label: 'New Visitors Only' },
  { value: 'free_users', label: 'Free Learners (No Pass)' },
  { value: 'pass_holders', label: 'Paid Pass Holders Only' },
];

const CTA_OPTIONS: Array<{ value: BannerCtaAction; label: string }> = [
  { value: 'exams', label: 'Go to Exams' },
  { value: 'passes', label: 'View Exam Passes' },
  { value: 'refer', label: 'Open Refer & Earn' },
  { value: 'none', label: 'No Button' },
];

const THEME_OPTIONS: Array<{ value: BannerTheme; label: string; previewClass: string; dot: string }> = [
  { value: 'slate', label: 'Dark Slate', previewClass: 'bg-[#0F172A] text-white', dot: 'bg-[#0F172A]' },
  { value: 'royal', label: 'Blue', previewClass: 'bg-[#1D4ED8] text-white', dot: 'bg-[#1D4ED8]' },
  { value: 'urgent', label: 'Red', previewClass: 'bg-[#DC2626] text-white', dot: 'bg-[#DC2626]' },
  { value: 'emerald', label: 'Green', previewClass: 'bg-[#059669] text-white', dot: 'bg-[#059669]' },
  { value: 'amber', label: 'Amber', previewClass: 'bg-amber-400 text-slate-950', dot: 'bg-amber-400' },
];

const QUICK_STARTERS: Array<{
  label: string;
  slot: BannerSlot;
  title: string;
  message: string;
  badgeText: string;
  ctaLabel: string;
  ctaAction: BannerCtaAction;
  theme: BannerTheme;
  audience: BannerAudience;
}> = [
  {
    label: 'Welcome Post',
    slot: 'welcome_ad',
    badgeText: 'Welcome',
    title: 'Welcome to Score Vault',
    message: 'Explore free preview mock tests and active recall sets across Banking and competitive exams.',
    ctaLabel: 'Explore Exams',
    ctaAction: 'exams',
    theme: 'slate',
    audience: 'all',
  },
  {
    label: 'New Mock Live',
    slot: 'top_bar',
    badgeText: 'New Test',
    title: 'New SBI & IBPS full-length mock tests are live now',
    message: 'Attempt free preview questions and check your score breakdown.',
    ctaLabel: 'Open Tests',
    ctaAction: 'exams',
    theme: 'royal',
    audience: 'all',
  },
  {
    label: 'Exam Alert',
    slot: 'urgent_alert',
    badgeText: 'Urgent',
    title: 'Scheduled Mock Window Closing Soon',
    message: 'Complete today’s scheduled test before midnight to see your score and solutions.',
    ctaLabel: 'Attempt Now',
    ctaAction: 'exams',
    theme: 'urgent',
    audience: 'all',
  },
  {
    label: 'Pass Offer',
    slot: 'floating_offer',
    badgeText: 'Special Offer',
    title: 'Unlock All Full-Length Mock Tests',
    message: 'Get complete exam access and detailed analysis with an Exam Pass.',
    ctaLabel: 'View Passes',
    ctaAction: 'passes',
    theme: 'emerald',
    audience: 'free_users',
  },
];

interface DraftState {
  id?: string;
  slot: BannerSlot;
  badgeText: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaAction: BannerCtaAction;
  highlightCode: string;
  theme: BannerTheme;
  audience: BannerAudience;
  priority: number;
  isActive: boolean;
  dismissible: boolean;
}

function getTypeMeta(slot: BannerSlot): NotificationTypeMeta {
  return NOTIFICATION_TYPES.find((t) => t.id === slot) || NOTIFICATION_TYPES[0];
}

function getAudienceLabel(aud: BannerAudience): string {
  return AUDIENCE_OPTIONS.find((a) => a.value === aud)?.label || 'Everyone';
}

export function AdminNotificationsHubTab({
  siteSettings,
  banners,
  coupons,
  initialSection = 'all',
  onNotify,
}: AdminNotificationsHubTabProps) {
  const [section, setSection] = useState<HubSectionId>(initialSection);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingMaster, setTogglingMaster] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const { doubleConfirmRequest, requestDoubleConfirm, closeDoubleConfirm } = useDoubleConfirm();

  const notificationsEnabled = siteSettings.notificationsEnabled !== false;

  const filteredBanners = useMemo(() => {
    const sorted = [...banners].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    if (section === 'all' || section === 'bell_push') return sorted;
    return sorted.filter((b) => b.slot === section);
  }, [banners, section]);

  const activeCount = useMemo(() => banners.filter((b) => b.isActive).length, [banners]);

  const openNewDraft = (slot: BannerSlot = 'welcome_ad') => {
    const meta = getTypeMeta(slot);
    setDraft({
      slot,
      badgeText: meta.shortLabel,
      title: '',
      message: '',
      ctaLabel: 'Explore Exams',
      ctaAction: 'exams',
      highlightCode: '',
      theme: meta.defaultTheme,
      audience: meta.defaultAudience,
      priority: 20,
      isActive: true,
      dismissible: true,
    });
  };

  const openEditDraft = (banner: BroadcastBanner) => {
    setDraft({
      id: banner.id,
      slot: banner.slot,
      badgeText: banner.badgeText || '',
      title: banner.title,
      message: banner.message,
      ctaLabel: banner.ctaLabel || '',
      ctaAction: banner.ctaAction,
      highlightCode: banner.highlightCode || '',
      theme: banner.theme,
      audience: banner.audience,
      priority: banner.priority ?? 10,
      isActive: banner.isActive,
      dismissible: banner.dismissible,
    });
  };

  const handleToggleMaster = async () => {
    setTogglingMaster(true);
    try {
      const next = !notificationsEnabled;
      await saveSiteSettings({
        ...siteSettings,
        notificationsEnabled: next,
      });
      onNotify(
        next ? 'All website notifications turned ON.' : 'All website notifications paused.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update setting.', 'error');
    } finally {
      setTogglingMaster(false);
    }
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    if (draft.title.trim().length < 2) {
      onNotify('Please enter a short headline (at least 2 characters).', 'error');
      return;
    }
    setSaving(true);
    try {
      await upsertBroadcastBanner({
        id: draft.id,
        slot: draft.slot,
        badgeText: draft.badgeText,
        title: draft.title,
        message: draft.message.trim() || draft.title.trim(),
        ctaLabel: draft.ctaAction === 'none' ? '' : draft.ctaLabel,
        ctaAction: draft.ctaAction,
        highlightCode: draft.highlightCode,
        theme: draft.theme,
        audience: draft.audience,
        priority: draft.priority,
        isActive: draft.isActive,
        dismissible: draft.dismissible,
      });
      onNotify(
        draft.id ? 'Notification updated live.' : 'New notification published!',
        'success'
      );
      setDraft(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save notification.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (banner: BroadcastBanner) => {
    try {
      await upsertBroadcastBanner({
        ...banner,
        isActive: !banner.isActive,
      });
      onNotify(
        !banner.isActive ? `"${banner.title}" is now Live.` : `"${banner.title}" paused.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not toggle status.', 'error');
    }
  };

  const handleDelete = async (banner: BroadcastBanner) => {
    try {
      await deleteBroadcastBanner(banner.id);
      onNotify(`Deleted "${banner.title}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete notification.', 'error');
    }
  };

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const count = await seedDefaultBroadcastBanners();
      onNotify(`Added ${count} starter notifications. Edit or toggle them anytime.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load starters.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const activeThemeMeta = THEME_OPTIONS.find((t) => t.value === draft?.theme) || THEME_OPTIONS[0];
  const activeCoupons = useMemo(() => coupons.filter((c) => c.isActive), [coupons]);

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Simple Top Header + Master ON/OFF Control */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
            Notifications
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Create and control entry popups, top bars, urgent alerts, spotlight posts, corner cards, and bell/push alerts in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={notificationsEnabled}
            disabled={togglingMaster}
            onClick={() => void handleToggleMaster()}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-60 ${
              notificationsEnabled
                ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>{notificationsEnabled ? 'Master: ON' : 'Master: OFF'}</span>
          </button>

          {section !== 'bell_push' && (
            <button
              type="button"
              onClick={() => openNewDraft(section === 'all' ? 'welcome_ad' : section)}
              className="h-9 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-white dark:text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>New Notification</span>
            </button>
          )}
        </div>
      </div>

      {/* Clean Single-Line Type Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 -mx-1 px-1">
        {(
          [
            { id: 'all' as HubSectionId, label: 'All Website Posts', count: activeCount },
            ...NOTIFICATION_TYPES.map((t) => ({
              id: t.id as HubSectionId,
              label: t.shortLabel,
              count: banners.filter((b) => b.slot === t.id && b.isActive).length,
            })),
            { id: 'bell_push' as HubSectionId, label: 'Bell & Push', count: null },
          ] as Array<{ id: HubSectionId; label: string; count: number | null }>
        ).map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`relative px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 -mb-px ${
                active
                  ? 'border-[#0F172A] dark:border-[#FACC15] text-[#0F172A] dark:text-[#FACC15]'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              {tab.label}
              {tab.count !== null && (
                <span className="ml-1.5 font-mono text-[11px] opacity-70 tabular-nums">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bell Inbox + Slide-In Toast + Phone/Browser Push Section */}
      {section === 'bell_push' ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
            <BellRing className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0" />
            <span>
              Messages sent here appear in the <strong>Bell Inbox</strong>, pop up as a{' '}
              <strong>slide-in toast alert</strong> for visitors, and optionally buzz subscribed phones &amp; browsers.
            </span>
          </div>
          <AdminPushNotificationsTab onNotify={onNotify} />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Quick One-Click Starters */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Quick create:</span>
            {QUICK_STARTERS.map((starter) => (
              <button
                key={starter.label}
                type="button"
                onClick={() =>
                  setDraft({
                    slot: starter.slot,
                    badgeText: starter.badgeText,
                    title: starter.title,
                    message: starter.message,
                    ctaLabel: starter.ctaLabel,
                    ctaAction: starter.ctaAction,
                    highlightCode: '',
                    theme: starter.theme,
                    audience: starter.audience,
                    priority: 25,
                    isActive: true,
                    dismissible: true,
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                {starter.label}
              </button>
            ))}
          </div>

          {/* Section description when focused on one type */}
          {section !== 'all' && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {getTypeMeta(section).whereItShows}
            </p>
          )}

          {/* Clean List of Website Notifications */}
          {filteredBanners.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <Bell className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  No notifications here yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Create an Entry Post popup, Top Bar, Urgent Alert, Spotlight card, or Corner Card to greet visitors when they enter your website.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openNewDraft(section === 'all' ? 'welcome_ad' : section)}
                  className="h-9 px-4 rounded-lg bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Notification</span>
                </button>
                {banners.length === 0 && (
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={() => void handleSeedStarters()}
                    className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    {seeding ? 'Adding…' : 'Load 2 Starter Posts'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {filteredBanners.map((banner) => {
                const meta = getTypeMeta(banner.slot);
                const Icon = meta.icon;
                const themeObj = THEME_OPTIONS.find((t) => t.value === banner.theme);
                return (
                  <div
                    key={banner.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          banner.isActive
                            ? themeObj?.previewClass || 'bg-[#0F172A] text-white'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-400'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {meta.shortLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{getAudienceLabel(banner.audience)}</span>
                          <span aria-hidden="true">·</span>
                          <span className={banner.isActive ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                            {banner.isActive ? 'Live' : 'Paused'}
                          </span>
                          {banner.highlightCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-700 dark:text-slate-300">
                                {banner.highlightCode}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-sm font-bold text-slate-950 dark:text-white leading-snug">
                          {banner.title}
                        </p>
                        {banner.message && banner.message !== banner.title && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                            {banner.message}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(banner)}
                        className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          banner.isActive
                            ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            : 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {banner.isActive ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Turn ON</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditDraft(banner)}
                        aria-label={`Edit ${banner.title}`}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          requestDoubleConfirm({
                            title: banner.title,
                            message: `This will permanently delete the notification "${banner.title}".`,
                            confirmLabel: 'Yes, Delete Post (2/2)',
                            onConfirm: () => handleDelete(banner),
                          })
                        }
                        aria-label={`Delete ${banner.title}`}
                        className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-500/40 inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Simple Create / Edit Composer Modal with Live Preview */}
      {draft && (
        <div
          onClick={() => !saving && setDraft(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="notif-composer-title"
        >
          <form
            onSubmit={(e) => void handleSaveDraft(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl my-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3
                  id="notif-composer-title"
                  className="text-base font-bold text-slate-950 dark:text-white"
                >
                  {draft.id ? 'Edit Notification' : 'Create Notification'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {getTypeMeta(draft.slot).whereItShows}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setDraft(null)}
                aria-label="Close composer"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 max-h-[78vh] overflow-y-auto space-y-5">
              {/* Live Visual Preview */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Live Preview
                </p>
                <div className={`rounded-xl p-4 ${activeThemeMeta.previewClass}`}>
                  <p className="text-[11px] font-semibold opacity-80">
                    {draft.badgeText.trim() || getTypeMeta(draft.slot).shortLabel}
                  </p>
                  <p className="text-sm font-bold mt-1">
                    {draft.title.trim() || 'Your headline appears here'}
                  </p>
                  <p className="text-xs opacity-90 mt-1 leading-relaxed">
                    {draft.message.trim() || 'Write a short, clear message for students.'}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {draft.highlightCode.trim() && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 font-mono text-[11px] font-bold">
                        <Tag className="w-3 h-3" />
                        {draft.highlightCode.trim().toUpperCase()}
                      </span>
                    )}
                    {draft.ctaAction !== 'none' && draft.ctaLabel.trim() && (
                      <span className="inline-flex items-center px-3 py-1 rounded-md bg-white text-slate-900 text-xs font-bold">
                        {draft.ctaLabel.trim()}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Type & Audience */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Notification Type
                  </span>
                  <select
                    value={draft.slot}
                    onChange={(e) => {
                      const nextSlot = e.target.value as BannerSlot;
                      const meta = getTypeMeta(nextSlot);
                      setDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              slot: nextSlot,
                              theme: prev.id ? prev.theme : meta.defaultTheme,
                            }
                          : prev
                      );
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {NOTIFICATION_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Who Should See It
                  </span>
                  <select
                    value={draft.audience}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev ? { ...prev, audience: e.target.value as BannerAudience } : prev
                      )
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {AUDIENCE_OPTIONS.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Headline & Message */}
              <div className="space-y-3">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Headline
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={draft.title}
                    onChange={(e) =>
                      setDraft((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                    }
                    placeholder="e.g. Welcome to Score Vault — Free Mock Tests Live!"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-950 dark:text-white"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Message
                  </span>
                  <textarea
                    rows={3}
                    maxLength={360}
                    value={draft.message}
                    onChange={(e) =>
                      setDraft((prev) => (prev ? { ...prev, message: e.target.value } : prev))
                    }
                    placeholder="Short message shown inside the post or banner."
                    className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-950 dark:text-white resize-none"
                  />
                </label>
              </div>

              {/* Color Theme */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                  Color Style
                </span>
                <div className="flex flex-wrap gap-2">
                  {THEME_OPTIONS.map((t) => {
                    const selected = draft.theme === t.value;
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => (prev ? { ...prev, theme: t.value } : prev))
                        }
                        className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                          selected
                            ? 'border-[#0F172A] dark:border-[#FACC15] bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full ${t.dot}`} />
                        <span>{t.label}</span>
                        {selected && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Button & Optional Promo Code */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Button Action
                  </span>
                  <select
                    value={draft.ctaAction}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev ? { ...prev, ctaAction: e.target.value as BannerCtaAction } : prev
                      )
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {CTA_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Button Text
                  </span>
                  <input
                    type="text"
                    disabled={draft.ctaAction === 'none'}
                    maxLength={40}
                    value={draft.ctaLabel}
                    onChange={(e) =>
                      setDraft((prev) => (prev ? { ...prev, ctaLabel: e.target.value } : prev))
                    }
                    placeholder="Explore Exams"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-950 dark:text-white disabled:opacity-40"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Promo Code (Optional)
                  </span>
                  <input
                    type="text"
                    list="notif-coupon-suggestions"
                    maxLength={32}
                    value={draft.highlightCode}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev ? { ...prev, highlightCode: e.target.value.toUpperCase() } : prev
                      )
                    }
                    placeholder="e.g. WELCOME20"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-950 dark:text-white"
                  />
                  <datalist id="notif-coupon-suggestions">
                    {activeCoupons.map((c) => (
                      <option key={c.id} value={c.code} />
                    ))}
                  </datalist>
                </label>
              </div>

              {/* Simple Toggles */}
              <div className="flex flex-wrap items-center gap-6 pt-1 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={draft.isActive}
                    onChange={(e) =>
                      setDraft((prev) => (prev ? { ...prev, isActive: e.target.checked } : prev))
                    }
                    className="rounded border-slate-300"
                  />
                  <span>Publish immediately (Live)</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={draft.dismissible}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev ? { ...prev, dismissible: e.target.checked } : prev
                      )
                    }
                    className="rounded border-slate-300"
                  />
                  <span>Allow users to close</span>
                </label>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDraft(null)}
                className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {saving
                  ? 'Saving…'
                  : draft.id
                  ? 'Save Changes'
                  : draft.isActive
                  ? 'Publish Live'
                  : 'Save Draft'}
              </button>
            </div>
          </form>
        </div>
      )}
      <DoubleConfirmModal request={doubleConfirmRequest} onClose={closeDoubleConfirm} />
    </div>
  );
}

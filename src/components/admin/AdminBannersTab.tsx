import { useMemo, useState } from 'react';
import {
  AlertTriangle,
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
} from '../../types/platform';

interface AdminBannersTabProps {
  banners: BroadcastBanner[];
  coupons: CouponCode[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

interface SlotChannelMeta {
  id: BannerSlot;
  label: string;
  shortLabel: string;
  description: string;
  defaultTheme: BannerTheme;
  defaultAudience: BannerAudience;
  icon: typeof Megaphone;
}

const BANNER_CHANNELS: SlotChannelMeta[] = [
  {
    id: 'top_bar',
    label: 'Top Banner Updates',
    shortLabel: 'Top Bar',
    description: 'Slim site-wide announcement strip pinned at the very top for exam launches & news.',
    defaultTheme: 'royal',
    defaultAudience: 'all',
    icon: Megaphone,
  },
  {
    id: 'urgent_alert',
    label: 'Urgent User Alerts',
    shortLabel: 'Urgent Alerts',
    description: 'High-priority alert strip for admit cards, deadline reminders, or urgent notices.',
    defaultTheme: 'urgent',
    defaultAudience: 'all',
    icon: AlertTriangle,
  },
  {
    id: 'welcome_ad',
    label: 'New-User Entry Ad',
    shortLabel: 'Entry Ad Popup',
    description:
      'Welcome advertisement modal shown when a new visitor or free learner enters the website.',
    defaultTheme: 'slate',
    defaultAudience: 'new_visitors',
    icon: Gift,
  },
  {
    id: 'promo_spotlight',
    label: 'Homepage Spotlight',
    shortLabel: 'Spotlight Ad',
    description: 'Featured campaign card shown prominently on the Exam Hub homepage.',
    defaultTheme: 'royal',
    defaultAudience: 'free_users',
    icon: LayoutTemplate,
  },
  {
    id: 'floating_offer',
    label: 'Floating Corner Offer',
    shortLabel: 'Corner Offer',
    description: 'Compact bottom-left promo card (stays clear of the chatbot on the right).',
    defaultTheme: 'emerald',
    defaultAudience: 'free_users',
    icon: Sparkles,
  },
];

const AUDIENCE_LABELS: Record<BannerAudience, string> = {
  all: 'All Visitors & Learners',
  new_visitors: 'New Visitors (First Entry / 0 Attempts)',
  free_users: 'Free Users (No Active Pass)',
  pass_holders: 'Active Pass Holders Only',
};

const CTA_LABELS: Partial<Record<BannerCtaAction, string>> = {
  passes: 'Open Pass Checkout / Plans',
  exams: 'Go to Mock Tests',
  refer: 'Open Refer & Earn',
  planner: 'Open Study Planner',
  none: 'No Action Button',
};

const THEME_LABELS: Record<BannerTheme, { label: string; dot: string }> = {
  royal: { label: 'Cobalt Blue', dot: 'bg-[#1D4ED8]' },
  urgent: { label: 'Urgent Crimson', dot: 'bg-[#DC2626]' },
  amber: { label: 'Warm Amber', dot: 'bg-amber-500' },
  emerald: { label: 'Emerald Green', dot: 'bg-[#059669]' },
  slate: { label: 'Executive Dark', dot: 'bg-[#0F172A]' },
};

interface BannerDraft {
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

export function AdminBannersTab({ banners, coupons, onNotify }: AdminBannersTabProps) {
  const [activeSlot, setActiveSlot] = useState<BannerSlot>('top_bar');
  const [draft, setDraft] = useState<BannerDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const activeMeta = useMemo(
    () => BANNER_CHANNELS.find((c) => c.id === activeSlot) ?? BANNER_CHANNELS[0],
    [activeSlot]
  );

  const slotBanners = useMemo(
    () =>
      banners
        .filter((b) => b.slot === activeSlot)
        .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)),
    [banners, activeSlot]
  );

  const countsBySlot = useMemo(() => {
    const map: Record<BannerSlot, { total: number; live: number }> = {
      top_bar: { total: 0, live: 0 },
      urgent_alert: { total: 0, live: 0 },
      welcome_ad: { total: 0, live: 0 },
      promo_spotlight: { total: 0, live: 0 },
      floating_offer: { total: 0, live: 0 },
    };
    for (const b of banners) {
      if (map[b.slot]) {
        map[b.slot].total += 1;
        if (b.isActive) map[b.slot].live += 1;
      }
    }
    return map;
  }, [banners]);

  const openNewDraftForSlot = (slot: BannerSlot) => {
    const meta = BANNER_CHANNELS.find((c) => c.id === slot) ?? BANNER_CHANNELS[0];
    setDraft({
      slot,
      badgeText:
        slot === 'urgent_alert'
          ? 'URGENT UPDATE'
          : slot === 'welcome_ad'
          ? 'WELCOME OFFER'
          : slot === 'promo_spotlight'
          ? 'FEATURED CAMPAIGN'
          : 'LIVE UPDATE',
      title: '',
      message: '',
      ctaLabel: slot === 'welcome_ad' || slot === 'floating_offer' ? 'Unlock Pass Now' : 'Explore Now',
      ctaAction: slot === 'welcome_ad' || slot === 'floating_offer' ? 'passes' : 'exams',
      highlightCode: slot === 'welcome_ad' ? coupons.find((c) => c.isActive)?.code || '' : '',
      theme: meta.defaultTheme,
      audience: meta.defaultAudience,
      priority: 10,
      isActive: true,
      dismissible: true,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      await upsertBroadcastBanner(draft);
      onNotify(
        draft.id
          ? `Updated "${draft.title}" in ${activeMeta.label}.`
          : `Published "${draft.title}" to ${activeMeta.label}.`
      );
      setDraft(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save banner.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (banner: BroadcastBanner) => {
    try {
      await upsertBroadcastBanner({
        id: banner.id,
        slot: banner.slot,
        badgeText: banner.badgeText || '',
        title: banner.title,
        message: banner.message,
        ctaLabel: banner.ctaLabel,
        ctaAction: banner.ctaAction,
        highlightCode: banner.highlightCode || '',
        theme: banner.theme,
        audience: banner.audience,
        priority: banner.priority,
        isActive: !banner.isActive,
        dismissible: banner.dismissible,
      });
      onNotify(banner.isActive ? 'Banner paused.' : 'Banner is now LIVE.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update banner.', 'error');
    }
  };

  const handleDelete = async (banner: BroadcastBanner) => {
    try {
      await deleteBroadcastBanner(banner.id);
      setConfirmDeleteId(null);
      onNotify(`Deleted banner "${banner.title}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete banner.', 'error');
    }
  };

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const count = await seedDefaultBroadcastBanners();
      onNotify(`Added ${count} starter broadcast banners.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not seed starter banners.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Banners, Alerts &amp; Entry Ads
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Segregated broadcast channels for Top Bar updates, Urgent Alerts, New-User Entry Ads,
            Homepage Spotlights, and Floating Offers.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {banners.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedStarters()}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              {seeding ? 'Adding...' : 'Load Starter Ads'}
            </button>
          )}
          <button
            type="button"
            onClick={() => openNewDraftForSlot(activeSlot)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New {activeMeta.shortLabel}
          </button>
        </div>
      </div>

      {/* Segregated 5-Channel Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {BANNER_CHANNELS.map((ch) => {
          const Icon = ch.icon;
          const stats = countsBySlot[ch.id];
          const selected = activeSlot === ch.id;
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => {
                setActiveSlot(ch.id);
                setDraft(null);
                setConfirmDeleteId(null);
              }}
              className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                selected
                  ? 'border-[#1D4ED8] bg-blue-50/50 dark:bg-blue-950/40 ring-1 ring-[#1D4ED8]'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    selected ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  <strong
                    className={
                      stats.live > 0 ? 'text-[#059669] dark:text-emerald-400' : 'text-slate-400'
                    }
                  >
                    {stats.live} live
                  </strong>{' '}
                  / {stats.total}
                </span>
              </div>
              <p className="mt-2.5 text-xs font-bold text-slate-900 dark:text-white">{ch.label}</p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                {ch.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Create / Edit Banner Form */}
      {draft && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="bg-white dark:bg-slate-900 border border-[#1D4ED8]/40 dark:border-blue-500/40 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {draft.id ? 'Edit Broadcast Banner' : `Create ${activeMeta.label}`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {activeMeta.description}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Headline / Main Announcement
              </label>
              <input
                type="text"
                required
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="e.g., SBI Clerk 2026 Mega Mock Live — Get 20% Off with WELCOME20"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Supporting Message / Details (Optional)
              </label>
              <textarea
                rows={2}
                value={draft.message}
                onChange={(e) => setDraft({ ...draft, message: e.target.value })}
                placeholder="Add concise offer terms, exam dates, or benefit highlights..."
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Broadcast Channel (Segregation Slot)
              </label>
              <select
                value={draft.slot}
                onChange={(e) => setDraft({ ...draft, slot: e.target.value as BannerSlot })}
                className="w-full px-3 py-2 text-xs font-medium bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {BANNER_CHANNELS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Target Audience
              </label>
              <select
                value={draft.audience}
                onChange={(e) => setDraft({ ...draft, audience: e.target.value as BannerAudience })}
                className="w-full px-3 py-2 text-xs font-medium bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {(Object.keys(AUDIENCE_LABELS) as BannerAudience[]).map((aud) => (
                  <option key={aud} value={aud}>
                    {AUDIENCE_LABELS[aud]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                CTA Button Action
              </label>
              <select
                value={draft.ctaAction}
                onChange={(e) =>
                  setDraft({ ...draft, ctaAction: e.target.value as BannerCtaAction })
                }
                className="w-full px-3 py-2 text-xs font-medium bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {(Object.keys(CTA_LABELS) as BannerCtaAction[]).map((act) => (
                  <option key={act} value={act}>
                    {CTA_LABELS[act]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                CTA Button Label
              </label>
              <input
                type="text"
                value={draft.ctaLabel}
                disabled={draft.ctaAction === 'none'}
                onChange={(e) => setDraft({ ...draft, ctaLabel: e.target.value })}
                placeholder="e.g., Claim Offer, Start Free Test"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60 focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Attach Copyable Coupon Code (Optional)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={draft.highlightCode}
                  onChange={(e) =>
                    setDraft({ ...draft, highlightCode: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g., WELCOME20"
                  className="flex-1 px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
                {coupons.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setDraft({ ...draft, highlightCode: e.target.value });
                    }}
                    className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">Pick coupon...</option>
                    {coupons
                      .filter((c) => c.isActive)
                      .map((c) => (
                        <option key={c.id} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Color Theme
                </label>
                <select
                  value={draft.theme}
                  onChange={(e) => setDraft({ ...draft, theme: e.target.value as BannerTheme })}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {(Object.keys(THEME_LABELS) as BannerTheme[]).map((t) => (
                    <option key={t} value={t}>
                      {THEME_LABELS[t].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Priority (Higher shows first)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={draft.priority}
                  onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                className="accent-[#1D4ED8]"
              />
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Active (Show live on website)
              </span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.dismissible}
                onChange={(e) => setDraft({ ...draft, dismissible: e.target.checked })}
                className="accent-[#1D4ED8]"
              />
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Allow users to dismiss
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {saving ? 'Saving...' : draft.id ? 'Update Banner' : 'Publish Banner'}
            </button>
          </div>
        </form>
      )}

      {/* Channel List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {activeMeta.label} ({slotBanners.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {activeMeta.description}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openNewDraftForSlot(activeSlot)}
            className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            + Add to {activeMeta.shortLabel}
          </button>
        </div>

        {slotBanners.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No banners configured in <strong>{activeMeta.label}</strong> yet.
            </p>
            <button
              type="button"
              onClick={() => openNewDraftForSlot(activeSlot)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create First {activeMeta.shortLabel}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {slotBanners.map((b) => (
              <div
                key={b.id}
                className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`inline-block w-2.5 h-2.5 rounded-full ${
                        THEME_LABELS[b.theme]?.dot || 'bg-[#1D4ED8]'
                      }`}
                    />
                    <span
                      className={`font-semibold ${
                        b.isActive ? 'text-[#059669] dark:text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {b.isActive ? 'LIVE' : 'PAUSED'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {AUDIENCE_LABELS[b.audience]}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      Priority {b.priority}
                    </span>
                    {b.highlightCode && (
                      <>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-[#1D4ED8] dark:text-blue-400">
                          <Tag className="w-3 h-3" />
                          {b.highlightCode}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{b.title}</p>
                  {b.message && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {b.message}
                    </p>
                  )}
                  {b.ctaAction !== 'none' && b.ctaLabel && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Button: <strong className="text-slate-700 dark:text-slate-200">{b.ctaLabel}</strong>{' '}
                      → {CTA_LABELS[b.ctaAction] ?? 'Go to Mock Tests'}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(b)}
                    title={b.isActive ? 'Pause banner' : 'Activate banner'}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                  >
                    {b.isActive ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400" />
                        Go Live
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        id: b.id,
                        slot: b.slot,
                        badgeText: b.badgeText || '',
                        title: b.title,
                        message: b.message,
                        ctaLabel: b.ctaLabel,
                        ctaAction: b.ctaAction,
                        highlightCode: b.highlightCode || '',
                        theme: b.theme,
                        audience: b.audience,
                        priority: b.priority,
                        isActive: b.isActive,
                        dismissible: b.dismissible,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>

                  {confirmDeleteId === b.id ? (
                    <div className="flex items-center gap-1 bg-red-50 dark:bg-rose-950/60 border border-red-200 dark:border-rose-800 rounded-md px-2 py-1 text-[11px]">
                      <button
                        type="button"
                        onClick={() => void handleDelete(b)}
                        className="font-semibold text-[#DC2626] dark:text-rose-400 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <span className="text-slate-300 dark:text-slate-600">|</span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(b.id)}
                      className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-rose-950/50 rounded-lg cursor-pointer"
                      title="Delete banner"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

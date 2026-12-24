import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Gift,
  Megaphone,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  BannerAudience,
  BannerCtaAction,
  BannerTheme,
  BroadcastBanner,
} from '../types/platform';

interface BroadcastBannerRendererProps {
  banners: BroadcastBanner[];
  isSignedIn: boolean;
  hasPass: boolean;
  attemptCount: number;
  variant: 'bars' | 'spotlight' | 'overlays';
  onAction: (action: BannerCtaAction, couponCode?: string) => void;
  onNavigatePath?: (path: string) => void;
  onNotify?: (msg: string) => void;
}

function sanitizeBannerUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  return '';
}

const DISMISS_STORAGE_KEY = 'scorevault_dismissed_banners_v1';
const WELCOME_SEEN_KEY = 'scorevault_welcome_ad_seen_v1';

function loadDismissedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveDismissedId(id: string) {
  try {
    const set = loadDismissedSet();
    set.add(id);
    localStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage quota errors
  }
}

function hasSeenWelcomePersistently(id: string): boolean {
  try {
    const raw = localStorage.getItem(WELCOME_SEEN_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) && parsed.includes(id);
  } catch {
    return false;
  }
}

function markWelcomeSeenPersistently(id: string) {
  try {
    const raw = localStorage.getItem(WELCOME_SEEN_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    const next = Array.from(new Set([...(Array.isArray(parsed) ? parsed : []), id]));
    localStorage.setItem(WELCOME_SEEN_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function matchesAudience(
  audience: BannerAudience,
  ctx: { isSignedIn: boolean; hasPass: boolean; attemptCount: number }
): boolean {
  if (audience === 'all') return true;
  if (audience === 'pass_holders') return ctx.hasPass;
  if (audience === 'free_users') return !ctx.hasPass;
  if (audience === 'new_visitors') {
    return !ctx.hasPass && (!ctx.isSignedIn || ctx.attemptCount === 0);
  }
  return true;
}

const BAR_THEME_STYLES: Record<BannerTheme, string> = {
  royal: 'bg-[#1D4ED8] text-white border-[#1E40AF]',
  urgent: 'bg-[#DC2626] text-white border-red-700',
  amber: 'bg-amber-500 text-slate-950 border-amber-600',
  emerald: 'bg-[#059669] text-white border-emerald-700',
  slate: 'bg-[#0F172A] text-white border-slate-800',
};

const SPOTLIGHT_THEME_STYLES: Record<BannerTheme, string> = {
  royal: 'bg-gradient-to-r from-[#1E3A8A] to-[#1D4ED8] text-white border-[#1D4ED8]',
  urgent: 'bg-gradient-to-r from-[#991B1B] to-[#DC2626] text-white border-red-700',
  amber: 'bg-gradient-to-r from-amber-50 to-orange-50 text-slate-900 border-amber-300',
  emerald: 'bg-gradient-to-r from-[#065F46] to-[#059669] text-white border-emerald-700',
  slate: 'bg-gradient-to-r from-[#0F172A] to-slate-800 text-white border-slate-700',
};

export function BroadcastBannerRenderer({
  banners,
  isSignedIn,
  hasPass,
  attemptCount,
  variant,
  onAction,
  onNavigatePath,
  onNotify,
}: BroadcastBannerRendererProps) {
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => loadDismissedSet());
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [welcomeReady, setWelcomeReady] = useState(false);

  const audienceCtx = useMemo(
    () => ({ isSignedIn, hasPass, attemptCount }),
    [isSignedIn, hasPass, attemptCount]
  );

  const eligible = useMemo(
    () =>
      banners
        .filter((b) => b.isActive && !dismissedIds.has(b.id) && matchesAudience(b.audience, audienceCtx))
        .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)),
    [banners, dismissedIds, audienceCtx]
  );

  const welcomeBanner = useMemo(() => {
    const candidate = eligible.find((b) => b.slot === 'welcome_ad');
    if (!candidate) return null;
    if (hasSeenWelcomePersistently(candidate.id)) {
      return null;
    }
    return candidate;
  }, [eligible]);

  useEffect(() => {
    if (variant !== 'overlays' || !welcomeBanner) {
      setWelcomeReady(false);
      return;
    }
    const timer = window.setTimeout(() => setWelcomeReady(true), 800);
    return () => window.clearTimeout(timer);
  }, [variant, welcomeBanner]);

  const dismissBanner = (banner: BroadcastBanner) => {
    saveDismissedId(banner.id);
    if (banner.slot === 'welcome_ad') {
      markWelcomeSeenPersistently(banner.id);
    }
    setDismissedIds((prev) => new Set(prev).add(banner.id));
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      onNotify?.(`Coupon code ${code} copied! Apply it at checkout.`);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  // =========================================================================
  // VARIANT 1: TOP ANNOUNCEMENT BAR + URGENT ALERT STRIP
  // =========================================================================
  if (variant === 'bars') {
    const topBar = eligible.find((b) => b.slot === 'top_bar');
    const urgentAlert = eligible.find((b) => b.slot === 'urgent_alert');

    if (!topBar && !urgentAlert) return null;

    return (
      <div className="w-full">
        {topBar && (
          <div className={`border-b px-4 py-2 text-xs ${BAR_THEME_STYLES[topBar.theme]}`}>
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Megaphone className="w-3.5 h-3.5 shrink-0 opacity-90" />
                <p className="font-semibold truncate">
                  {topBar.title}
                  {topBar.message && (
                    <span className="hidden md:inline font-normal opacity-90">
                      {' — '}
                      {topBar.message}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {topBar.highlightCode && (
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(topBar.highlightCode)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[11px] font-bold bg-white/15 hover:bg-white/25 rounded border border-white/25 cursor-pointer"
                  >
                    <Tag className="w-3 h-3" />
                    {topBar.highlightCode}
                    {copiedCode === topBar.highlightCode ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3 opacity-80" />
                    )}
                  </button>
                )}
                {topBar.ctaAction !== 'none' && topBar.ctaLabel && (
                  <button
                    type="button"
                    onClick={() => onAction(topBar.ctaAction, topBar.highlightCode)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-white text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    {topBar.ctaLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {topBar.dismissible && (
                  <button
                    type="button"
                    onClick={() => dismissBanner(topBar)}
                    aria-label="Dismiss announcement"
                    className="p-1 opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {urgentAlert && (
          <div
            className={`border-b px-4 py-2.5 text-xs ${
              BAR_THEME_STYLES[urgentAlert.theme || 'urgent']
            }`}
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <p className="font-bold">
                  {urgentAlert.badgeText || 'URGENT UPDATE'}:{' '}
                  <span className="font-semibold">{urgentAlert.title}</span>
                  {urgentAlert.message && (
                    <span className="font-normal opacity-95"> — {urgentAlert.message}</span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {urgentAlert.ctaAction !== 'none' && urgentAlert.ctaLabel && (
                  <button
                    type="button"
                    onClick={() => onAction(urgentAlert.ctaAction, urgentAlert.highlightCode)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-white text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    {urgentAlert.ctaLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {urgentAlert.dismissible && (
                  <button
                    type="button"
                    onClick={() => dismissBanner(urgentAlert)}
                    aria-label="Dismiss urgent update"
                    className="p-1 opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VARIANT 2: HOMEPAGE SPOTLIGHT CAMPAIGN BANNER
  // =========================================================================
  if (variant === 'spotlight') {
    const spotlight = eligible.find((b) => b.slot === 'promo_spotlight');
    if (!spotlight) return null;
    const isLight = spotlight.theme === 'amber';

    return (
      <div
        className={`rounded-2xl border p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5 ${
          SPOTLIGHT_THEME_STYLES[spotlight.theme]
        }`}
      >
        <div className="space-y-1.5 max-w-2xl">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
              isLight ? 'text-amber-800' : 'text-white/85'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {spotlight.badgeText || 'Featured Post'}
          </span>
          <h3 className="text-lg sm:text-xl font-bold leading-snug">{spotlight.title}</h3>
          {spotlight.message && (
            <p className={`text-sm leading-relaxed ${isLight ? 'text-slate-700' : 'text-white/85'}`}>
              {spotlight.message}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {spotlight.highlightCode && (
            <button
              type="button"
              onClick={() => void handleCopyCode(spotlight.highlightCode)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-mono font-bold rounded-lg border border-dashed cursor-pointer ${
                isLight
                  ? 'bg-white border-amber-500 text-amber-900'
                  : 'bg-white/10 border-white/40 text-white hover:bg-white/20'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              {spotlight.highlightCode}
              {copiedCode === spotlight.highlightCode ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5 opacity-80" />
              )}
            </button>
          )}
          {spotlight.ctaAction !== 'none' && spotlight.ctaLabel && (
            <button
              type="button"
              onClick={() => onAction(spotlight.ctaAction, spotlight.highlightCode)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap ${
                isLight
                  ? 'bg-[#0F172A] text-white hover:bg-slate-800'
                  : 'bg-white text-[#0F172A] hover:bg-slate-100'
              }`}
            >
              {spotlight.ctaLabel}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {spotlight.dismissible && (
            <button
              type="button"
              onClick={() => dismissBanner(spotlight)}
              aria-label="Dismiss spotlight banner"
              className={`p-1.5 rounded-lg cursor-pointer ${
                isLight ? 'text-slate-500 hover:bg-amber-200/50' : 'text-white/70 hover:bg-white/10'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // VARIANT 3: NEW-USER ENTRY AD POPUP + BOTTOM-LEFT FLOATING OFFER CARD
  // =========================================================================
  const floatingOffer = eligible.find((b) => b.slot === 'floating_offer');

  return (
    <>
      {/* Front-Page Entry Banner Popup (admin-controlled — X cross & button both open the fed link if configured) */}
      <AnimatePresence>
        {welcomeBanner && welcomeReady && (() => {
          const safeUrl = sanitizeBannerUrl(welcomeBanner.ctaUrl);
          const safeImageUrl = sanitizeBannerUrl(welcomeBanner.imageUrl);
          const isExternalUrl = /^https?:\/\//i.test(safeUrl);
          const triggerBannerLink = () => {
            dismissBanner(welcomeBanner);
            if (safeUrl && !isExternalUrl) {
              if (onNavigatePath) onNavigatePath(safeUrl);
            } else if (!safeUrl) {
              onAction(welcomeBanner.ctaAction, welcomeBanner.highlightCode);
            }
          };

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-safe bg-slate-950/65 backdrop-blur-[2px]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="welcome-ad-title"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.2 }}
                className="relative w-full max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
              >
                {/* Cross (X) button — closes popup and opens fed link directly when configured */}
                {safeUrl && isExternalUrl ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => dismissBanner(welcomeBanner)}
                    aria-label="Close banner and open link"
                    title="Close"
                    className="absolute top-3 right-3 z-20 w-8 h-8 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white flex items-center justify-center shadow-md cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      dismissBanner(welcomeBanner);
                      if (safeUrl && !isExternalUrl && onNavigatePath) {
                        onNavigatePath(safeUrl);
                      }
                    }}
                    aria-label="Close welcome advertisement"
                    title="Close"
                    className="absolute top-3 right-3 z-20 w-8 h-8 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white flex items-center justify-center shadow-md cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}

                <div className="flex-1 min-h-0 overflow-y-auto sv-scroll-pane">
                  {safeImageUrl ? (
                    <div className="relative w-full bg-slate-950">
                      <img
                        src={safeImageUrl}
                        alt={welcomeBanner.title}
                        className="w-full max-h-52 object-cover"
                      />
                    </div>
                  ) : null}

                  <div
                    className={`px-6 py-5 relative ${
                      BAR_THEME_STYLES[welcomeBanner.theme || 'slate']
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold opacity-85">
                      <Gift className="w-3.5 h-3.5" />
                      {welcomeBanner.badgeText || 'Announcement'}
                    </span>
                    <h2 id="welcome-ad-title" className="mt-2 text-xl font-bold leading-snug pr-8">
                      {welcomeBanner.title}
                    </h2>
                  </div>

                  <div className="p-5 sm:p-6 space-y-4">
                    {welcomeBanner.message && (
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {welcomeBanner.message}
                      </p>
                    )}

                    {welcomeBanner.highlightCode && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-dashed border-[#1D4ED8]/50 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Use Promo Code at Checkout
                          </p>
                          <p className="font-mono text-lg font-bold text-[#1D4ED8] dark:text-blue-400 tracking-wider">
                            {welcomeBanner.highlightCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(welcomeBanner.highlightCode)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A] rounded-lg cursor-pointer"
                        >
                          {copiedCode === welcomeBanner.highlightCode ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-700" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy Code
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2.5 pt-1">
                      {safeUrl && isExternalUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => dismissBanner(welcomeBanner)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-xl cursor-pointer"
                        >
                          {welcomeBanner.ctaLabel || 'Open Offer'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </a>
                      ) : (safeUrl || (welcomeBanner.ctaAction !== 'none' && welcomeBanner.ctaLabel)) ? (
                        <button
                          type="button"
                          onClick={triggerBannerLink}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-xl cursor-pointer"
                        >
                          {welcomeBanner.ctaLabel || 'Open Offer'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* Bottom-Left Floating Corner Offer Card (never overlaps bottom-right chatbot) */}
      <AnimatePresence>
        {floatingOffer && (
          <motion.aside
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed left-4 bottom-16 lg:bottom-4 z-30 w-72 max-w-[calc(100vw-5.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg overflow-hidden"
          >
            <div
              className={`px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] font-bold ${
                BAR_THEME_STYLES[floatingOffer.theme || 'emerald']
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                {floatingOffer.badgeText || 'Live Update'}
              </span>
              {floatingOffer.dismissible && (
                <button
                  type="button"
                  onClick={() => dismissBanner(floatingOffer)}
                  aria-label="Close offer card"
                  className="opacity-80 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                {floatingOffer.title}
              </p>
              {floatingOffer.message && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                  {floatingOffer.message}
                </p>
              )}
              <div className="flex items-center justify-between gap-2 pt-1">
                {floatingOffer.highlightCode ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(floatingOffer.highlightCode)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-bold text-[#1D4ED8] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-dashed border-[#1D4ED8]/50 rounded cursor-pointer"
                  >
                    {floatingOffer.highlightCode}
                    {copiedCode === floatingOffer.highlightCode ? (
                      <Check className="w-3 h-3 text-[#059669] dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                ) : (
                  <span />
                )}
                {floatingOffer.ctaAction !== 'none' && floatingOffer.ctaLabel && (
                  <button
                    type="button"
                    onClick={() => onAction(floatingOffer.ctaAction, floatingOffer.highlightCode)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A] rounded-md cursor-pointer"
                  >
                    {floatingOffer.ctaLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}

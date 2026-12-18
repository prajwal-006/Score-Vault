import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, BellRing, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { PushNotificationRecord } from '../types/platform';

const SEEN_TOASTS_KEY = 'scorevault_seen_live_toasts_v1';

function loadSeenToastIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_TOASTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveSeenToastId(id: string) {
  try {
    const set = loadSeenToastIds();
    set.add(id);
    const trimmed = Array.from(set).slice(-120);
    localStorage.setItem(SEEN_TOASTS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

function toMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

interface LiveNotificationToastProps {
  notifications: PushNotificationRecord[];
  enabled: boolean;
  onOpenAction: (actionUrl?: string) => void;
}

/**
 * Clean slide-in toast alert showing the newest active website notification
 * once per notification ID when a user enters or browses the site.
 */
export function LiveNotificationToast({
  notifications,
  enabled,
  onOpenAction,
}: LiveNotificationToastProps) {
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => loadSeenToastIds());
  const [ready, setReady] = useState(false);

  const activeToast = useMemo(() => {
    if (!enabled) return null;
    const now = Date.now();
    const freshCutoff = now - 7 * 24 * 60 * 60 * 1000; // last 7 days

    const candidates = notifications
      .filter((n) => {
        if (!n.isActive) return false;
        if (dismissedIds.has(n.id)) return false;
        const createdMs = toMs(n.createdAt);
        // Urgent notifications always pop if unseen; normal ones pop if created within last 7 days
        return n.priority === 'urgent' || createdMs === 0 || createdMs >= freshCutoff;
      })
      .sort((a, b) => {
        if (a.priority === 'urgent' && b.priority !== 'urgent') return -1;
        if (b.priority === 'urgent' && a.priority !== 'urgent') return 1;
        return toMs(b.createdAt) - toMs(a.createdAt);
      });

    return candidates[0] || null;
  }, [notifications, enabled, dismissedIds]);

  useEffect(() => {
    if (!activeToast) {
      setReady(false);
      return;
    }
    const showTimer = window.setTimeout(() => setReady(true), 2200);
    return () => window.clearTimeout(showTimer);
  }, [activeToast?.id]);

  // Auto-hide non-urgent toasts after 9 seconds (still available in the Bell Inbox)
  useEffect(() => {
    if (!ready || !activeToast || activeToast.priority === 'urgent') return;
    const autoTimer = window.setTimeout(() => {
      saveSeenToastId(activeToast.id);
      setDismissedIds((prev) => new Set(prev).add(activeToast.id));
    }, 9000);
    return () => window.clearTimeout(autoTimer);
  }, [ready, activeToast]);

  const handleDismiss = (id: string) => {
    saveSeenToastId(id);
    setDismissedIds((prev) => new Set(prev).add(id));
  };

  const isUrgent = activeToast?.priority === 'urgent';

  return (
    <AnimatePresence>
      {activeToast && ready && (
        <motion.aside
          key={activeToast.id}
          initial={{ opacity: 0, y: -16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.98 }}
          transition={{ duration: 0.2 }}
          role="status"
          aria-live={isUrgent ? 'assertive' : 'polite'}
          className={`fixed top-18 right-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border shadow-xl overflow-hidden ${
            isUrgent
              ? 'bg-red-50 dark:bg-slate-900 border-red-300 dark:border-red-500/50 text-slate-900 dark:text-white'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
          }`}
        >
          <div className="p-3.5 flex items-start gap-3">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                isUrgent
                  ? 'bg-[#DC2626] text-white'
                  : 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
              }`}
            >
              {isUrgent ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <BellRing className="w-4 h-4" />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold leading-snug text-slate-950 dark:text-white">
                  {activeToast.title}
                </p>
                <button
                  type="button"
                  onClick={() => handleDismiss(activeToast.id)}
                  aria-label="Dismiss notification"
                  className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {activeToast.body && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                  {activeToast.body}
                </p>
              )}
              <div className="pt-1 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isUrgent ? 'Urgent update' : 'New update'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    handleDismiss(activeToast.id);
                    onOpenAction(activeToast.actionUrl);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1D4ED8] dark:text-[#FACC15] hover:underline cursor-pointer whitespace-nowrap"
                >
                  <span>{activeToast.actionLabel || 'Open'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

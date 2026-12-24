import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Loader2,
  Smartphone,
  X,
} from 'lucide-react';
import { SOFT_EASE, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import {
  formatNotificationDateTime,
  getCurrentPushSubscriptionStatus,
  getNotificationsLastReadMs,
  isIosSafariWithoutPwa,
  markNotificationsReadNow,
  subscribeDeviceToWebPush,
  subscribeToPublicNotifications,
  unsubscribeDeviceFromWebPush,
} from '../lib/pushNotificationService';
import {
  canViewNotificationForPaidExams,
  EXAM_CATEGORY_LABELS,
  type AppRoute,
  type PassPurchase,
  type PushNotificationRecord,
  type UserProfile,
} from '../types/platform';

interface NotificationBellMenuProps {
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
  userPasses?: PassPurchase[];
  isAdmin?: boolean;
  /** Optional pre-filtered notification feed lifted to App.tsx (avoids duplicate Firestore listeners) */
  notifications?: PushNotificationRecord[];
  onNavigatePath: (path: string) => void;
  onNavigateRoute?: (route: AppRoute) => void;
}

export function NotificationBellMenu({
  userId,
  userEmail,
  profile = null,
  userPasses = [],
  isAdmin = false,
  notifications,
  onNavigatePath,
  onNavigateRoute,
}: NotificationBellMenuProps) {
  const [open, setOpen] = useState(false);
  const [rawItems, setRawItems] = useState<PushNotificationRecord[]>([]);
  const [lastReadMs, setLastReadMs] = useState<number>(() => getNotificationsLastReadMs());
  const [pushSupported, setPushSupported] = useState(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (notifications !== undefined) return;
    const unsub = subscribeToPublicNotifications(
      (list) => setRawItems(list),
      () => setRawItems([])
    );
    return unsub;
  }, [notifications]);

  // Strictly show exam-specific test notifications ONLY for exams the learner has paid for
  const items = useMemo(() => {
    if (notifications !== undefined) return notifications;
    return rawItems.filter((notif) =>
      canViewNotificationForPaidExams(notif, profile, userPasses, isAdmin)
    );
  }, [notifications, rawItems, profile, userPasses, isAdmin]);

  useEffect(() => {
    let active = true;
    void getCurrentPushSubscriptionStatus().then((st) => {
      if (!active) return;
      setPushSupported(st.supported);
      setPushPermission(st.permission);
      setPushSubscribed(st.subscribed);
    });
    return () => {
      active = false;
    };
  }, [open, userId]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const unreadCount = useMemo(() => {
    return items.filter((item) => {
      const createdMs =
        item.createdAt && typeof item.createdAt.toMillis === 'function'
          ? item.createdAt.toMillis()
          : 0;
      return createdMs > lastReadMs;
    }).length;
  }, [items, lastReadMs]);

  const [chimeCycle, setChimeCycle] = useState(0);
  const prevUnreadRef = useRef(0);

  useEffect(() => {
    if (unreadCount > prevUnreadRef.current) {
      setChimeCycle((c) => c + 1);
    }
    prevUnreadRef.current = unreadCount;
  }, [unreadCount]);

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const now = markNotificationsReadNow();
        setLastReadMs(now);
        setPushFeedback(null);
      }
      return next;
    });
  };

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await subscribeDeviceToWebPush({ userId, userEmail });
      if (res.ok) {
        setPushSubscribed(true);
        setPushPermission('granted');
        setPushFeedback('Phone & browser alerts enabled! You will receive updates even when offline or logged out.');
      } else {
        setPushFeedback(res.reason || 'Could not enable phone notifications.');
        const st = await getCurrentPushSubscriptionStatus();
        setPushPermission(st.permission);
        setPushSubscribed(st.subscribed);
      }
    } catch (err) {
      setPushFeedback(err instanceof Error ? err.message : 'Failed to enable notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      await unsubscribeDeviceFromWebPush(userId);
      setPushSubscribed(false);
      setPushFeedback('Phone alerts turned off on this device.');
    } finally {
      setPushBusy(false);
    }
  };

  const iosNeedsHomeScreen = isIosSafariWithoutPwa();

  return (
    <div className="relative" ref={containerRef}>
      <motion.button
        type="button"
        whileHover={TACTILE_HOVER}
        whileTap={TACTILE_TAP}
        onClick={handleToggleOpen}
        aria-label="Notifications"
        aria-expanded={open}
        title="Notifications & Phone Alerts"
        className="relative h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800 hover:text-[#0F172A] dark:hover:text-[#FACC15] transition-colors shrink-0 cursor-pointer"
      >
        {/* Gentle two-swing pendulum chime on incoming notifications/requests */}
        <motion.span
          key={`bell-chime-${chimeCycle}`}
          style={{ transformOrigin: '50% 15%' }}
          animate={
            chimeCycle > 0 || unreadCount > 0
              ? { rotate: [0, 16, -13, 9, -5, 0] }
              : { rotate: 0 }
          }
          transition={{ duration: 0.85, ease: 'easeInOut' }}
          className="inline-flex will-change-transform"
        >
          {pushSubscribed ? <BellRing className="w-4 h-4 text-[#EAB308]" /> : <Bell className="w-4 h-4" />}
        </motion.span>
        {unreadCount > 0 && (
          <motion.span
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 520, damping: 24 }}
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white font-mono text-[10px] font-extrabold tabular-nums flex items-center justify-center shadow-xs"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </motion.span>
        )}
      </motion.button>

      <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-label="Notifications Inbox"
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.98 }}
          transition={{ duration: 0.18, ease: SOFT_EASE }}
          className="absolute right-0 mt-2 w-[340px] sm:w-[380px] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden z-50"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between gap-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#FACC15]" />
              <span className="text-xs font-extrabold tracking-tight">Notifications &amp; Alerts</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close notifications"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Phone / Browser Push Opt-In Strip (Never Auto-Prompts — Strictly On Click) */}
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <Smartphone className="w-4 h-4 text-[#EAB308] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                    {pushSubscribed ? 'Phone & Browser Alerts Active' : 'Get Instant Phone & Browser Alerts'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {pushSubscribed
                      ? 'Works even when you are offline, logged out, or the tab is closed.'
                      : 'Receive exam updates on your phone even without logging in.'}
                  </p>
                </div>
              </div>

              {pushSupported && !iosNeedsHomeScreen && (
                pushSubscribed ? (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleDisablePush()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {pushBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <BellOff className="w-3 h-3" />
                    )}
                    Turn Off
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={pushBusy || pushPermission === 'denied'}
                    onClick={() => void handleEnablePush()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-[11px] font-extrabold shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {pushBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <BellRing className="w-3 h-3" />
                    )}
                    {pushPermission === 'denied' ? 'Blocked' : 'Allow Alerts'}
                  </button>
                )
              )}
            </div>

            {iosNeedsHomeScreen && (
              <p className="text-[11px] text-amber-800 dark:text-[#FACC15] bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-2.5 py-1.5">
                On iPhone/iPad: tap <strong>Share → Add to Home Screen</strong> to receive lock-screen push alerts.
              </p>
            )}

            {pushFeedback && (
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{pushFeedback}</span>
              </p>
            )}
          </div>

          {/* Notification Inbox Feed */}
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-1.5">
                <Bell className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  No announcements yet
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Exam alerts, new mock test releases, and important updates will appear here.
                </p>
              </div>
            ) : (
              items.map((notif) => {
                const createdMs =
                  notif.createdAt && typeof notif.createdAt.toMillis === 'function'
                    ? notif.createdAt.toMillis()
                    : 0;
                const isUrgent = notif.priority === 'urgent';

                return (
                  <div
                    key={notif.id}
                    className={`px-4 py-3 space-y-1.5 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-900/60 ${
                      isUrgent ? 'bg-amber-50/40 dark:bg-amber-500/5' : ''
                    }`}
                  >
                    <div className="space-y-0.5">
                      <p className="text-xs font-extrabold text-[#0F172A] dark:text-white leading-snug">
                        {notif.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <span>{formatNotificationDateTime(createdMs)}</span>
                        {notif.isPersonal && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans font-bold text-emerald-700 dark:text-emerald-400">
                              Personal
                            </span>
                          </>
                        )}
                        {notif.examCategory && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans font-semibold text-amber-800 dark:text-[#FACC15]">
                              {EXAM_CATEGORY_LABELS[notif.examCategory]}
                            </span>
                          </>
                        )}
                        {isUrgent && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans font-bold text-red-600 dark:text-red-400">
                              Urgent
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {notif.body}
                    </p>

                    {notif.actionUrl && notif.actionUrl !== '/' && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onNavigatePath(notif.actionUrl);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-800 dark:text-[#FACC15] hover:underline pt-0.5 cursor-pointer"
                      >
                        <span>{notif.actionLabel || 'Open Now'}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {onNavigateRoute && (
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigateRoute({ view: 'notifications' });
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-[#FACC15] transition-colors cursor-pointer"
              >
                <span>View all notifications</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}

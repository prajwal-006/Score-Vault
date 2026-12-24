import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Search,
  Smartphone,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  acceptConnectRequest,
  rejectConnectRequest,
  subscribeToIncomingFriendRequests,
} from '../lib/friendsService';
import { PatronTierBadge } from './PatronBadge';
import {
  formatNotificationDateTime,
  getCurrentPushSubscriptionStatus,
  isIosSafariWithoutPwa,
  markNotificationsReadNow,
  subscribeDeviceToWebPush,
  unsubscribeDeviceFromWebPush,
} from '../lib/pushNotificationService';
import {
  EXAM_CATEGORY_LABELS,
  type FriendRequestRecord,
  type PushNotificationRecord,
} from '../types/platform';
import {
  SOFT_EASE,
  TAB_SPRING,
  TACTILE_HOVER,
  TACTILE_TAP,
} from './MotionPrimitives';

interface NotificationsPageProps {
  userId?: string | null;
  userEmail?: string | null;
  friendsEnabled?: boolean;
  notifications: PushNotificationRecord[];
  onNavigatePath: (path: string) => void;
  onNotificationsRead?: (readMs: number) => void;
}

type InboxSection = 'alerts' | 'requests';
type NotificationFilter = 'all' | 'personal' | 'urgent' | 'exams';

export function NotificationsPage({
  userId,
  userEmail,
  friendsEnabled = true,
  notifications,
  onNavigatePath,
  onNotificationsRead,
}: NotificationsPageProps) {
  const [section, setSection] = useState<InboxSection>('alerts');
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pushSupported, setPushSupported] = useState(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(
    'default'
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [liveFriendRequests, setLiveFriendRequests] = useState<FriendRequestRecord[]>([]);
  const [liveReqBusyId, setLiveReqBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!friendsEnabled && section === 'requests') {
      setSection('alerts');
    }
  }, [friendsEnabled, section]);

  useEffect(() => {
    if (!userId || !friendsEnabled) {
      setLiveFriendRequests([]);
      return;
    }
    const unsub = subscribeToIncomingFriendRequests(userId, setLiveFriendRequests);
    return () => unsub();
  }, [userId, friendsEnabled]);

  // Mark all notifications as read whenever this page is opened or updated
  useEffect(() => {
    const now = markNotificationsReadNow();
    onNotificationsRead?.(now);
  }, [notifications.length, onNotificationsRead]);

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
  }, [userId]);

  const personalCount = useMemo(
    () => notifications.filter((n) => Boolean(n.isPersonal)).length,
    [notifications]
  );

  const urgentCount = useMemo(
    () => notifications.filter((n) => n.priority === 'urgent').length,
    [notifications]
  );

  const examScopedCount = useMemo(
    () => notifications.filter((n) => Boolean(n.examCategory)).length,
    [notifications]
  );

  const pendingRequestCount = liveFriendRequests.length;

  const handleAcceptLiveRequest = async (req: FriendRequestRecord) => {
    setLiveReqBusyId(req.id);
    try {
      await acceptConnectRequest(req);
    } catch {
      // handled gracefully by snapshot listener
    } finally {
      setLiveReqBusyId(null);
    }
  };

  const handleRejectLiveRequest = async (reqId: string) => {
    setLiveReqBusyId(reqId);
    try {
      await rejectConnectRequest(reqId);
    } catch {
      // handled gracefully by snapshot listener
    } finally {
      setLiveReqBusyId(null);
    }
  };

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((notif) => {
      if (filter === 'personal' && !notif.isPersonal) return false;
      if (filter === 'urgent' && notif.priority !== 'urgent') return false;
      if (filter === 'exams' && !notif.examCategory) return false;
      if (!q) return true;
      const catLabel = notif.examCategory ? EXAM_CATEGORY_LABELS[notif.examCategory] : '';
      return `${notif.title} ${notif.body} ${catLabel}`.toLowerCase().includes(q);
    });
  }, [notifications, filter, searchQuery]);

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await subscribeDeviceToWebPush({ userId, userEmail });
      if (res.ok) {
        setPushSubscribed(true);
        setPushPermission('granted');
        setPushFeedback('Phone & browser alerts enabled on this device.');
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
    <section className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="font-sans font-bold text-amber-700 dark:text-[#FACC15]">
              Inbox
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {notifications.length}{' '}
              {notifications.length === 1 ? 'Alert' : 'Alerts'}
            </span>
            {friendsEnabled && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {pendingRequestCount} {pendingRequestCount === 1 ? 'Request' : 'Requests'}
                </span>
              </>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
            {friendsEnabled ? 'Notifications & Study Requests' : 'Notifications'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {friendsEnabled
              ? 'Exam alerts, scheduled test reminders, and live study requests in one calm inbox.'
              : 'Exam alerts, scheduled test reminders, and platform notices in one calm inbox.'}
          </p>
        </div>

        {/* Phone & Browser Push Toggle */}
        {pushSupported && !iosNeedsHomeScreen && (
          <div className="shrink-0">
            {pushSubscribed ? (
              <motion.button
                type="button"
                whileHover={TACTILE_HOVER}
                whileTap={TACTILE_TAP}
                disabled={pushBusy}
                onClick={() => void handleDisablePush()}
                className="h-10 px-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {pushBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <BellOff className="w-4 h-4 text-slate-500" />
                )}
                <span>Turn Off Phone Alerts</span>
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileHover={TACTILE_HOVER}
                whileTap={TACTILE_TAP}
                disabled={pushBusy || pushPermission === 'denied'}
                onClick={() => void handleEnablePush()}
                className="h-10 px-4 inline-flex items-center gap-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
              >
                {pushBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <BellRing className="w-4 h-4" />
                )}
                <span>
                  {pushPermission === 'denied' ? 'Browser Alerts Blocked' : 'Enable Phone Alerts'}
                </span>
              </motion.button>
            )}
          </div>
        )}
      </div>

      {/* Primary Sliding Tab Pill: Alerts | Requests */}
      {friendsEnabled && (
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          {(
            [
              { id: 'alerts' as const, label: 'Alerts', count: notifications.length, icon: Bell },
              { id: 'requests' as const, label: 'Requests', count: pendingRequestCount, icon: Users },
            ]
          ).map((tab) => {
            const active = section === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
              className={`relative px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-2 ${
                active
                  ? 'text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="notif-primary-tab-pill"
                  transition={TAB_SPRING}
                  className="absolute inset-0 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] shadow-xs"
                />
              )}
              <Icon className="relative z-10 w-4 h-4" />
              <span className="relative z-10">{tab.label}</span>
              <span
                className={`relative z-10 font-mono text-[11px] tabular-nums ${
                  active ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {tab.count}
              </span>
              </button>
            );
          })}
        </div>
      )}

      {/* iOS / Feedback Notices */}
      {iosNeedsHomeScreen && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-[#FACC15] flex items-center gap-2.5">
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>
            On iPhone/iPad: tap <strong>Share → Add to Home Screen</strong> to receive lock-screen push alerts.
          </span>
        </div>
      )}

      {pushFeedback && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{pushFeedback}</span>
        </div>
      )}

      <AnimatePresence mode="wait">
        {section === 'alerts' ? (
          <motion.div
            key="alerts-section"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: SOFT_EASE }}
            className="space-y-4"
          >
            {/* Filter Tabs + Inline Filter Search */}
            {notifications.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 self-start">
                  {(
                    [
                      { id: 'all', label: 'All', count: notifications.length },
                      ...(personalCount > 0
                        ? [{ id: 'personal' as const, label: 'For You', count: personalCount }]
                        : []),
                      { id: 'exams', label: 'Exam Alerts', count: examScopedCount },
                      { id: 'urgent', label: 'Urgent', count: urgentCount },
                    ] as const
                  ).map((tab) => {
                    const active = filter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        className={`relative px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                          active
                            ? 'text-[#0F172A] dark:text-[#0F172A]'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="notif-alert-filter-pill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-lg bg-white dark:bg-[#FACC15] shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                        <span
                          className={`relative z-10 font-mono text-[11px] tabular-nums ${
                            active ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter notifications..."
                    aria-label="Filter notifications"
                    className="w-full h-9 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#5C8D76] dark:focus:border-emerald-400"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear filter"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Complete Chronological Notification List */}
            {filteredNotifications.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-14 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mx-auto">
                  <Bell className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-[#0F172A] dark:text-white">
                  {notifications.length === 0 ? 'No notifications yet' : 'No matching notifications'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {notifications.length === 0
                    ? 'Upcoming test dates for your enrolled exams, new mock releases, and announcements will appear here.'
                    : 'Try clearing your filter or switching back to All notifications.'}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800 overflow-hidden">
                {filteredNotifications.map((notif, idx) => {
                  const createdMs =
                    notif.createdAt && typeof notif.createdAt.toMillis === 'function'
                      ? notif.createdAt.toMillis()
                      : 0;
                  const isUrgent = notif.priority === 'urgent';
                  const hasAction = Boolean(notif.actionUrl && notif.actionUrl !== '/');

                  return (
                    <motion.article
                      key={notif.id}
                      initial={{ opacity: 0, y: 8 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 'some' }}
                      transition={{ duration: 0.25, delay: Math.min(idx, 10) * 0.035, ease: SOFT_EASE }}
                      className={`p-5 sm:p-6 space-y-2.5 transition-colors hover:bg-[#FFFDF7] dark:hover:bg-slate-800/40 ${
                        isUrgent ? 'bg-amber-50/40 dark:bg-amber-500/5' : ''
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white leading-snug">
                          {notif.title}
                        </h2>
                        <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-[#FACC15]" />
                          <time>{formatNotificationDateTime(createdMs)}</time>
                        </div>
                      </div>

                      {(notif.isPersonal || notif.examCategory || isUrgent) && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {notif.isPersonal && (
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              Personal
                            </span>
                          )}
                          {notif.isPersonal && (notif.examCategory || isUrgent) && (
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                              ·
                            </span>
                          )}
                          {notif.examCategory && (
                            <span className="font-semibold text-amber-800 dark:text-[#FACC15]">
                              {EXAM_CATEGORY_LABELS[notif.examCategory]}
                            </span>
                          )}
                          {notif.examCategory && isUrgent && (
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                              ·
                            </span>
                          )}
                          {isUrgent && (
                            <span className="font-bold text-red-600 dark:text-red-400">
                              Urgent Notice
                            </span>
                          )}
                        </div>
                      )}

                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {notif.body}
                      </p>

                      {hasAction && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => onNavigatePath(notif.actionUrl)}
                            className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F172A] dark:text-[#FACC15] hover:underline cursor-pointer"
                          >
                            <span>{notif.actionLabel || 'Open Details'}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </motion.article>
                  );
                })}
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="requests-section"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: SOFT_EASE }}
            className="space-y-6"
          >
            {/* Incoming Study Partner Requests */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#0F172A] dark:text-white inline-flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#5C8D76] dark:text-emerald-400" />
                  Incoming Study Requests
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {pendingRequestCount} awaiting response
                </span>
              </div>

              <div className="space-y-3">
                {liveFriendRequests.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center space-y-2">
                    <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mx-auto">
                      <Users className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                      No pending study requests
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      When an existing user sends you a connect request via Find Friends, it will appear here.
                    </p>
                  </div>
                ) : (
                  liveFriendRequests.map((req) => {
                    const isGolden = Boolean(req.hasGoldenFrame);
                    const isBusy = liveReqBusyId === req.id;
                    return (
                      <motion.div
                        key={`live_${req.id}`}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={TAB_SPRING}
                        className={`rounded-2xl p-4 sm:p-5 overflow-hidden transition-all ${
                          isGolden
                            ? 'border-2 border-amber-400 bg-gradient-to-br from-amber-50/90 via-white to-yellow-50/70 dark:from-amber-500/15 dark:via-slate-900 dark:to-yellow-500/10 shadow-md shadow-amber-500/10'
                            : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1.5 min-w-0">
                            {isGolden && (
                              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-amber-800 dark:text-amber-300">
                                <Crown className="w-3.5 h-3.5 text-amber-500" />
                                <span>Golden Challenge Frame</span>
                                <Sparkles className="w-3 h-3 text-amber-500" />
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                                {req.fromDisplayName}
                              </span>
                              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                @{req.fromUsername}
                              </span>
                              {req.fromPatronTier && req.fromPatronTier !== 'none' && (
                                <PatronTierBadge tierId={req.fromPatronTier} compact />
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              {req.challengeNote ||
                                'Sent a Connect & 1v1 Study Duel request. Accept to unlock mutual Focus Study Hours.'}
                            </p>
                            <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              <span>
                                Duel Elo:{' '}
                                <strong className="text-amber-700 dark:text-[#FACC15]">
                                  {req.fromRating || 1000}
                                </strong>
                              </span>
                              <span>
                                Tier:{' '}
                                <strong className="text-slate-800 dark:text-slate-200">
                                  {req.fromTier || 'Bronze'}
                                </strong>
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <motion.button
                              type="button"
                              disabled={isBusy}
                              whileHover={TACTILE_HOVER}
                              whileTap={TACTILE_TAP}
                              onClick={() => void handleAcceptLiveRequest(req)}
                              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-60 ${
                                isGolden
                                  ? 'bg-amber-400 hover:bg-amber-500 text-[#0F172A]'
                                  : 'bg-[#4A7C59] hover:bg-[#3d674a] text-white'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Accept</span>
                            </motion.button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRejectLiveRequest(req.id)}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Decline</span>
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

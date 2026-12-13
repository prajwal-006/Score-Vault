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
  ConnectPaperPlaneButton,
  RollingNumber,
  SOFT_EASE,
  TAB_SPRING,
  TACTILE_HOVER,
  TACTILE_TAP,
} from './MotionPrimitives';

interface NotificationsPageProps {
  userId?: string | null;
  userEmail?: string | null;
  notifications: PushNotificationRecord[];
  onNavigatePath: (path: string) => void;
  onNotificationsRead?: (readMs: number) => void;
}

type InboxSection = 'alerts' | 'requests';
type NotificationFilter = 'all' | 'urgent' | 'exams';

interface StudyPartnerRequest {
  id: string;
  name: string;
  handle: string;
  targetExam: string;
  weeklyHours: number;
  eloRating: number;
  note: string;
  status: 'pending' | 'connected' | 'declined';
}

interface SuggestedPartner {
  id: string;
  name: string;
  handle: string;
  targetExam: string;
  weeklyHours: number;
  eloRating: number;
  status: 'idle' | 'sent' | 'connected';
}

const DEFAULT_INCOMING_REQUESTS: StudyPartnerRequest[] = [
  {
    id: 'req_ananya',
    name: 'Ananya Verma',
    handle: '@ananya_cse26',
    targetExam: 'UPSC CSE Prelims',
    weeklyHours: 34,
    eloRating: 1640,
    note: 'Looking for a daily Polity & Economy MCQ accountability partner.',
    status: 'pending',
  },
  {
    id: 'req_rohan',
    name: 'Rohan Kulkarni',
    handle: '@rohan_sbi_po',
    targetExam: 'SBI PO & IBPS PO',
    weeklyHours: 28,
    eloRating: 1585,
    note: 'Let us compare sectional Quant & Puzzle accuracy after evening mocks.',
    status: 'pending',
  },
];

const DEFAULT_SUGGESTED_PARTNERS: SuggestedPartner[] = [
  {
    id: 'sug_meera',
    name: 'Meera Nair',
    handle: '@meera_upscmains',
    targetExam: 'UPSC CSE + CAPF',
    weeklyHours: 41,
    eloRating: 1712,
    status: 'idle',
  },
  {
    id: 'sug_kabir',
    name: 'Kabir Sharma',
    handle: '@kabir_cgl_top',
    targetExam: 'SSC CGL Tier I & II',
    weeklyHours: 26,
    eloRating: 1520,
    status: 'idle',
  },
  {
    id: 'sug_priya',
    name: 'Priya Menon',
    handle: '@priya_banking',
    targetExam: 'Complete Banking Pack',
    weeklyHours: 31,
    eloRating: 1605,
    status: 'idle',
  },
];

export function NotificationsPage({
  userId,
  userEmail,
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
    if (!userId) {
      setLiveFriendRequests([]);
      return;
    }
    const unsub = subscribeToIncomingFriendRequests(userId, setLiveFriendRequests);
    return () => unsub();
  }, [userId]);

  // Study Partner Requests state persisted cleanly per user
  const reqStorageKey = `sv_partner_requests_v1_${userId || 'guest'}`;
  const sugStorageKey = `sv_partner_suggested_v1_${userId || 'guest'}`;

  const [incomingRequests, setIncomingRequests] = useState<StudyPartnerRequest[]>(() => {
    try {
      const raw = localStorage.getItem(reqStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as StudyPartnerRequest[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_INCOMING_REQUESTS;
  });

  const [suggestedPartners, setSuggestedPartners] = useState<SuggestedPartner[]>(() => {
    try {
      const raw = localStorage.getItem(sugStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as SuggestedPartner[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_SUGGESTED_PARTNERS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(reqStorageKey, JSON.stringify(incomingRequests));
    } catch {
      // ignore
    }
  }, [reqStorageKey, incomingRequests]);

  useEffect(() => {
    try {
      localStorage.setItem(sugStorageKey, JSON.stringify(suggestedPartners));
    } catch {
      // ignore
    }
  }, [sugStorageKey, suggestedPartners]);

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

  const urgentCount = useMemo(
    () => notifications.filter((n) => n.priority === 'urgent').length,
    [notifications]
  );

  const examScopedCount = useMemo(
    () => notifications.filter((n) => Boolean(n.examCategory)).length,
    [notifications]
  );

  const pendingRequestCount = useMemo(
    () =>
      liveFriendRequests.length +
      incomingRequests.filter((r) => r.status === 'pending').length,
    [liveFriendRequests, incomingRequests]
  );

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

  const handleAcceptRequest = (id: string) => {
    setIncomingRequests((prev) =>
      prev.map((req) => (req.id === id ? { ...req, status: 'connected' } : req))
    );
  };

  const handleDeclineRequest = (id: string) => {
    setIncomingRequests((prev) => prev.filter((req) => req.id !== id));
  };

  const handleSendConnect = (id: string) => {
    setSuggestedPartners((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status: 'sent' } : p))
    );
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
            <span aria-hidden="true">·</span>
            <span>
              {pendingRequestCount} {pendingRequestCount === 1 ? 'Request' : 'Requests'}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
            Notifications &amp; Study Requests
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Exam alerts, scheduled test reminders, and study-partner invitations in one calm inbox.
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

                      {(notif.examCategory || isUrgent) && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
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
                {/* Live Firestore Rival Connect & Golden Challenge Frame Requests */}
                {liveFriendRequests.map((req) => {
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
                })}

                <AnimatePresence initial={false}>
                  {incomingRequests.map((req) => (
                    <motion.div
                      key={req.id}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={TAB_SPRING}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 overflow-hidden"
                    >
                      <AnimatePresence mode="wait" initial={false}>
                        {req.status === 'connected' ? (
                          <motion.div
                            key="connected-pill-row"
                            initial={{ opacity: 0, scale: 0.92 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={TAB_SPRING}
                            className="flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center shrink-0">
                                {req.name.charAt(0)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                                  {req.name}{' '}
                                  <span className="font-mono text-xs font-normal text-slate-500">
                                    {req.handle}
                                  </span>
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {req.targetExam} ·{' '}
                                  <RollingNumber value={req.weeklyHours} suffix="h/wk" className="font-mono font-semibold text-slate-700 dark:text-slate-300" />
                                </p>
                              </div>
                            </div>

                            <motion.span
                              initial={{ scale: 0.75, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-extrabold shadow-xs shrink-0"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Connected
                            </motion.span>
                          </motion.div>
                        ) : (
                          <motion.div
                            key="pending-card"
                            initial={{ opacity: 1 }}
                            exit={{ opacity: 0, scale: 0.96 }}
                            transition={{ duration: 0.16 }}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                          >
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                                  {req.name}
                                </span>
                                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                  {req.handle}
                                </span>
                                <span className="text-slate-300 dark:text-slate-700">·</span>
                                <span className="text-xs font-semibold text-[#5C8D76] dark:text-emerald-400">
                                  {req.targetExam}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {req.note}
                              </p>
                              <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                <span>
                                  Study Hours:{' '}
                                  <RollingNumber value={req.weeklyHours} suffix="h / wk" className="font-bold text-slate-800 dark:text-slate-200" />
                                </span>
                                <span>
                                  Duel Elo:{' '}
                                  <RollingNumber value={req.eloRating} className="font-bold text-amber-700 dark:text-[#FACC15]" />
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <motion.button
                                type="button"
                                whileHover={TACTILE_HOVER}
                                whileTap={TACTILE_TAP}
                                onClick={() => handleAcceptRequest(req.id)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors cursor-pointer"
                              >
                                Accept
                              </motion.button>
                              <motion.button
                                type="button"
                                whileHover={TACTILE_HOVER}
                                whileTap={TACTILE_TAP}
                                onClick={() => handleDeclineRequest(req.id)}
                                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer"
                              >
                                Dismiss
                              </motion.button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>

            {/* Connect with Fellow Aspirants (Paper-Plane Glide Button) */}
            <div className="space-y-3 pt-2">
              <h2 className="text-sm font-extrabold text-[#0F172A] dark:text-white inline-flex items-center gap-2">
                <Users className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
                Suggested Study Partners
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {suggestedPartners.map((partner, idx) => (
                  <motion.div
                    key={partner.id}
                    initial={{ opacity: 0, y: 10 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 'some' }}
                    transition={{ duration: 0.28, delay: idx * 0.035, ease: SOFT_EASE }}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <p className="text-sm font-extrabold text-[#0F172A] dark:text-white truncate">
                        {partner.name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {partner.handle}
                      </p>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        {partner.targetExam}
                      </p>
                      <div className="pt-1 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        <span>
                          <RollingNumber value={partner.weeklyHours} suffix="h/wk" className="font-bold text-slate-800 dark:text-slate-200" />
                        </span>
                        <span>
                          Elo{' '}
                          <RollingNumber value={partner.eloRating} className="font-bold text-amber-700 dark:text-[#FACC15]" />
                        </span>
                      </div>
                    </div>

                    <ConnectPaperPlaneButton
                      status={partner.status}
                      onConnect={() => handleSendConnect(partner.id)}
                      className="w-full justify-center"
                    />
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

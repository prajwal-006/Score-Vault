import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Globe,
  Info,
  Loader2,
  Send,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import {
  cleanupExpiredNotificationsViaApi,
  deleteAdminPushNotification,
  fetchVapidPublicKey,
  isNotificationWithinRetention,
  MAX_NOTIFICATION_RETENTION_MONTHS,
  purgeExpiredPushNotifications,
  sendAdminPushNotification,
  setAdminPushNotificationActive,
  subscribeToAdminNotifications,
  subscribeToAdminPushSubscriptions,
} from '../../lib/pushNotificationService';
import type {
  PushAudience,
  PushNotificationRecord,
  PushSubscriptionRecord,
} from '../../types/platform';

interface AdminPushNotificationsTabProps {
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const QUICK_TEMPLATES = [
  {
    label: 'New Mock Live',
    title: 'New UPSC Prelims Mock Test is Live!',
    body: 'Attempt the latest 2026 UPSC trend paper now and check your All-India percentile and negative marking analysis.',
    actionUrl: '/',
    actionLabel: 'Attempt Now',
    priority: 'normal' as const,
  },
  {
    label: 'Sunday All-India Test',
    title: 'Sunday All-India UPSC Mock Starting Soon',
    body: 'Paper Hall Mode is ready with OMR bubble tracking. Open ScoreVault to join live before the window closes.',
    actionUrl: '/',
    actionLabel: 'Join Live Mock',
    priority: 'urgent' as const,
  },
  {
    label: 'Revision Reminder',
    title: '10-Minute Error Notebook Revision',
    body: 'Clear your wrong and guessed questions before they fade from memory. Open your synced Error Notebook now.',
    actionUrl: '/revision',
    actionLabel: 'Open Error Notebook',
    priority: 'normal' as const,
  },
  {
    label: 'Special Pass Offer',
    title: 'Unlimited UPSC Pass Offer Active',
    body: 'Unlock all Prelims + Mains QCAB mock series, AI Mistake-Twins, and Unlimited Doubt Solver with a ScoreVault Pass.',
    actionUrl: '/passes',
    actionLabel: 'View Passes',
    priority: 'normal' as const,
  },
];

const DESTINATION_OPTIONS = [
  { label: 'Home / Explore Exams', path: '/' },
  { label: 'Unlimited Passes Page', path: '/passes' },
  { label: 'Revision & Error Notebook', path: '/revision' },
  { label: 'AI Doubt Solver', path: '/doubt-solver' },
  { label: 'Refer & Earn', path: '/refer' },
];

export function AdminPushNotificationsTab({ onNotify }: AdminPushNotificationsTabProps) {
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionRecord[]>([]);
  const [notifications, setNotifications] = useState<PushNotificationRecord[]>([]);
  const [configuredViaEnv, setConfiguredViaEnv] = useState<boolean | null>(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [actionUrl, setActionUrl] = useState('/');
  const [actionLabel, setActionLabel] = useState('Open Now');
  const [audience, setAudience] = useState<PushAudience>('all');
  const [priority, setPriority] = useState<'normal' | 'urgent'>('normal');
  const [ttlSeconds, setTtlSeconds] = useState<number>(86400);
  const [sendPhonePush, setSendPhonePush] = useState(true);
  const [sending, setSending] = useState(false);
  const [cleaningExpired, setCleaningExpired] = useState(false);

  useEffect(() => {
    const unsubSubs = subscribeToAdminPushSubscriptions(
      (list) => setSubscriptions(list),
      () => setSubscriptions([])
    );
    const unsubNotifs = subscribeToAdminNotifications(
      (list) => setNotifications(list),
      () => setNotifications([])
    );
    void fetchVapidPublicKey()
      .then((res) => setConfiguredViaEnv(res.configuredViaEnv))
      .catch(() => setConfiguredViaEnv(null));

    // Auto-purge notifications older than 3 months from Firebase to reduce storage cost
    void cleanupExpiredNotificationsViaApi()
      .catch(() => purgeExpiredPushNotifications().catch(() => 0))
      .then((deletedCount) => {
        if (deletedCount > 0) {
          onNotify(
            `Auto-deleted ${deletedCount} expired notification${deletedCount === 1 ? '' : 's'} older than ${MAX_NOTIFICATION_RETENTION_MONTHS} months from Firebase.`,
            'success'
          );
        }
      });

    return () => {
      unsubSubs();
      unsubNotifs();
    };
  }, [onNotify]);

  const expiredNotificationsCount = useMemo(
    () => notifications.filter((n) => !isNotificationWithinRetention(n.createdAt)).length,
    [notifications]
  );

  const handleCleanupExpired = async () => {
    setCleaningExpired(true);
    try {
      const deleted = await cleanupExpiredNotificationsViaApi().catch(() =>
        purgeExpiredPushNotifications()
      );
      if (deleted > 0) {
        onNotify(
          `Permanently deleted ${deleted} notification${deleted === 1 ? '' : 's'} older than ${MAX_NOTIFICATION_RETENTION_MONTHS} months.`,
          'success'
        );
      } else {
        onNotify(
          `All stored notifications are within the ${MAX_NOTIFICATION_RETENTION_MONTHS}-month retention limit.`,
          'success'
        );
      }
    } catch {
      onNotify('Could not clean up expired notifications right now.', 'error');
    } finally {
      setCleaningExpired(false);
    }
  };

  const stats = useMemo(() => {
    const activeSubs = subscriptions.filter((s) => s.isActive);
    const mobileCount = activeSubs.filter(
      (s) => s.deviceType === 'mobile' || s.deviceType === 'tablet'
    ).length;
    const desktopCount = activeSubs.length - mobileCount;
    const guestCount = activeSubs.filter((s) => !s.userId).length;
    const signedInCount = activeSubs.length - guestCount;
    return {
      totalActive: activeSubs.length,
      mobileCount,
      desktopCount,
      guestCount,
      signedInCount,
    };
  }, [subscriptions]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2 || body.trim().length < 2) {
      onNotify('Please write both a notification title and a short message.', 'error');
      return;
    }

    setSending(true);
    try {
      const res = await sendAdminPushNotification({
        title: title.trim(),
        body: body.trim(),
        actionUrl: actionUrl.trim() || '/',
        actionLabel: actionLabel.trim() || undefined,
        audience,
        priority,
        ttlSeconds,
        sendPhonePush,
      });

      const deviceSummary = sendPhonePush
        ? `Sent to ${res.deliveredCount}/${res.totalTargets} subscribed phone/browser devices`
        : 'Posted to Website Notification Bell';
      onNotify(
        `${deviceSummary} and published to the Website Bell Inbox!`,
        'success'
      );
      setTitle('');
      setBody('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send notification.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Simple Plain-English Explainer + Reach Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>Phones &amp; Browsers Ready</span>
            <Smartphone className="w-4 h-4 text-[#EAB308]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-black text-[#0F172A] dark:text-white tabular-nums">
            {stats.totalActive}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {stats.mobileCount} Mobile · {stats.desktopCount} Desktop · {stats.guestCount} Not Logged In
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>Website Bell Inbox</span>
            <Globe className="w-4 h-4 text-[#EAB308]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-black text-[#0F172A] dark:text-white tabular-nums">
            {notifications.filter((n) => n.isActive).length} Live
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Shown to every visitor (even without login) when they open the site.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>Offline Delivery Queue</span>
            <Clock className="w-4 h-4 text-[#EAB308]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
            Up to 72h
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            If a student&apos;s phone is offline, the alert pops up as soon as they reconnect.
          </p>
        </div>
      </section>

      {configuredViaEnv === false && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-100">
          <Info className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              Push notifications are active right now using temporary preview keys.
            </p>
            <p className="text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
              Before launching publicly, add permanent <code className="font-mono font-bold">VAPID_PUBLIC_KEY</code> and{' '}
              <code className="font-mono font-bold">VAPID_PRIVATE_KEY</code> in your AI Studio Secrets (run{' '}
              <code className="font-mono">npx web-push generate-vapid-keys</code> once) so subscribed phones stay connected across server restarts.
            </p>
          </div>
        </div>
      )}

      {/* Main Composer Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#EAB308]" />
              Send Direct Notification to Website &amp; Phones
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Type your alert below and hit Send. It appears in the website Bell icon immediately AND buzzes subscribed phones even if the user is logged out or currently offline.
            </p>
          </div>
        </div>

        {/* One-Click Starter Templates */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Quick Fill Templates
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setTitle(tpl.title);
                  setBody(tpl.body);
                  setActionUrl(tpl.actionUrl);
                  setActionLabel(tpl.actionLabel);
                  setPriority(tpl.priority);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-amber-50 hover:border-[#EAB308] dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={(e) => void handleSend(e)} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Notification Title <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Sunday UPSC Prelims Mock is LIVE!"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FACC15]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                When they tap it, open this page
              </label>
              <select
                value={actionUrl}
                onChange={(e) => setActionUrl(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FACC15]"
              >
                {DESTINATION_OPTIONS.map((opt) => (
                  <option key={opt.path} value={opt.path}>
                    {opt.label} ({opt.path})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Message <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={3}
              required
              maxLength={320}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write a clear, short message (1–2 sentences works best on phone lock screens)..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FACC15] resize-none"
            />
            <p className="text-[11px] text-slate-400 font-mono text-right">{body.length}/320</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Who should receive this?
              </label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as PushAudience)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value="all">Everyone (Guests + Signed-In)</option>
                <option value="signed_in">Only Signed-In Students</option>
                <option value="mobile_only">Mobile Phones &amp; Tablets Only</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Keep trying if phone is offline
              </label>
              <select
                value={ttlSeconds}
                onChange={(e) => setTtlSeconds(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value={43200}>12 Hours</option>
                <option value={86400}>24 Hours (Recommended)</option>
                <option value={172800}>48 Hours</option>
                <option value={259200}>72 Hours (3 Days)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Alert Importance
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'normal' | 'urgent')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value="normal">Normal Update</option>
                <option value="urgent">Urgent (High Priority Buzz)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={sendPhonePush}
                onChange={(e) => setSendPhonePush(e.target.checked)}
                className="w-4 h-4 accent-[#0F172A] dark:accent-[#FACC15] rounded"
              />
              <span>Also send instant push alert to subscribed phones &amp; browsers</span>
            </label>

            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-sm font-extrabold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {sending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Sending Alert...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  Send Notification Now
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Sent Notifications History */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#EAB308]" />
              Recent Sent Notifications ({notifications.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Notifications are kept in Firebase for up to {MAX_NOTIFICATION_RETENTION_MONTHS} months, then permanently auto-deleted.
            </p>
          </div>
          {expiredNotificationsCount > 0 && (
            <button
              type="button"
              disabled={cleaningExpired}
              onClick={() => void handleCleanupExpired()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 dark:bg-red-500/10 dark:hover:bg-red-500/20 text-xs font-bold text-red-700 dark:text-red-300 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {cleaningExpired ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Purge {expiredNotificationsCount} Expired (&gt;{MAX_NOTIFICATION_RETENTION_MONTHS}mo)
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No notifications sent yet. Send your first alert above to test both the Website Bell Inbox and Phone Push!
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {notifications.map((notif) => {
              const sentAt =
                notif.createdAt && typeof notif.createdAt.toDate === 'function'
                  ? notif.createdAt.toDate().toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })
                  : 'Just now';

              return (
                <div
                  key={notif.id}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        {notif.title}
                      </p>
                      {notif.priority === 'urgent' && (
                        <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold uppercase">
                          Urgent
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          notif.isActive
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {notif.isActive ? 'Visible in Bell Inbox' : 'Hidden from Website'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{notif.body}</p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                      <span>{sentAt}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        Push: {notif.deliveredCount}/{notif.totalTargets} devices
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {notif.audience === 'all'
                          ? 'All'
                          : notif.audience === 'signed_in'
                          ? 'Signed-In'
                          : 'Mobile Only'}
                      </span>
                      <span>·</span>
                      <span>Offline hold: {Math.round((notif.ttlSeconds || 86400) / 3600)}h</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void setAdminPushNotificationActive(notif.id, !notif.isActive)
                          .then(() =>
                            onNotify(
                              notif.isActive
                                ? 'Notification hidden from Website Bell Inbox.'
                                : 'Notification restored to Website Bell Inbox.',
                              'success'
                            )
                          )
                          .catch(() => onNotify('Could not update notification status.', 'error'));
                      }}
                      title={notif.isActive ? 'Hide from website inbox' : 'Show in website inbox'}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {notif.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {notif.isActive ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteAdminPushNotification(notif.id)
                          .then(() => onNotify('Notification deleted.', 'success'))
                          .catch(() => onNotify('Could not delete notification.', 'error'));
                      }}
                      aria-label="Delete notification"
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Pencil,
  Play,
  Ticket,
} from 'lucide-react';
import { formatCalendarDateTime } from '../lib/googleCalendarService';
import { MarkTestCalendarModal, type CalendarTestDraftTarget } from './MarkTestCalendarModal';
import {
  getCurrentPushSubscriptionStatus,
  subscribeDeviceToWebPush,
} from '../lib/pushNotificationService';
import {
  EXAM_CATEGORY_LABELS,
  getActivePassScopes,
  hasPaidAccessToScheduledTest,
  resolveScheduledTestCategory,
  type Exam,
  type MockTest,
  type PassPurchase,
  type ScheduledTestEvent,
  type UpscTreeNode,
  type UserProfile,
} from '../types/platform';

interface GoogleCalendarHubSectionProps {
  scheduledTests: ScheduledTestEvent[];
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
  userPasses?: PassPurchase[];
  isAdmin?: boolean;
  upscNodes?: UpscTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  onStartTestById?: (testId: string) => void;
  onEditCalendar?: () => void;
  onNavigatePasses?: () => void;
  onSignIn?: () => void;
  onNotify?: (msg: string) => void;
}

export function GoogleCalendarHubSection({
  scheduledTests,
  userId,
  userEmail,
  profile = null,
  userPasses = [],
  isAdmin = false,
  upscNodes = [],
  legacyTests = [],
  legacyExams = [],
  onStartTestById,
  onEditCalendar,
  onNavigatePasses,
  onSignIn,
  onNotify,
}: GoogleCalendarHubSectionProps) {
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushSupported, setPushSupported] = useState(true);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushHint, setPushHint] = useState<string | null>(null);
  const [calendarModalTarget, setCalendarModalTarget] = useState<CalendarTestDraftTarget | null>(
    null
  );

  useEffect(() => {
    let active = true;
    void getCurrentPushSubscriptionStatus().then((status) => {
      if (!active) return;
      setPushSupported(status.supported);
      setPushSubscribed(status.subscribed);
    });
    return () => {
      active = false;
    };
  }, []);

  const passScopes = useMemo(
    () => getActivePassScopes(profile, userPasses),
    [profile, userPasses]
  );
  const hasAnyPaidExam = isAdmin || passScopes.hasAnyActive;

  const enrolledScopeSummary = useMemo(() => {
    if (isAdmin) return 'All Exams (Admin View)';
    if (passScopes.hasAllAccess) return 'All Competitive Exams';
    if (passScopes.categories.length === 0) return '';
    return passScopes.categories.map((c) => EXAM_CATEGORY_LABELS[c]).join(' · ');
  }, [isAdmin, passScopes]);

  // Strictly show ONLY upcoming official tests for exams the learner has paid for
  const upcomingOfficialTests = useMemo(() => {
    if (!hasAnyPaidExam) return [];
    const cutoff = Date.now() - 4 * 60 * 60 * 1000;
    return scheduledTests.filter((item) => {
      const ms = new Date(item.scheduledStartIso).getTime();
      if (!item.isActive || !Number.isFinite(ms) || ms < cutoff) return false;
      return hasPaidAccessToScheduledTest(
        item,
        profile,
        userPasses,
        isAdmin,
        upscNodes,
        legacyTests,
        legacyExams
      );
    });
  }, [
    hasAnyPaidExam,
    scheduledTests,
    profile,
    userPasses,
    isAdmin,
    upscNodes,
    legacyTests,
    legacyExams,
  ]);

  const handleEnablePushAlerts = async () => {
    setEnablingPush(true);
    setPushHint(null);
    try {
      const result = await subscribeDeviceToWebPush({ userId, userEmail });
      if (result.ok) {
        setPushSubscribed(true);
        onNotify?.(
          'Push alerts enabled! You will be notified whenever a new test date is posted for your paid exams.'
        );
      } else {
        setPushHint(result.reason || 'Could not enable push notifications on this device.');
      }
    } catch (err) {
      setPushHint(
        err instanceof Error ? err.message : 'Could not enable push notifications right now.'
      );
    } finally {
      setEnablingPush(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
      {/* Header: Official Read-Only Test Calendar + Push Alert Subscription */}
      <div className="px-5 sm:px-6 py-4 bg-[#0F172A] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-4 h-4 text-[#FACC15]" />
            <h2 className="text-sm sm:text-base font-bold">Official Test Calendar</h2>
            {enrolledScopeSummary && (
              <span className="text-[11px] font-semibold text-[#FACC15]">
                · {enrolledScopeSummary}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-300">
            Official test dates and instant push alerts are shown exclusively for exams included in
            your active paid pass.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onEditCalendar && (
            <button
              type="button"
              onClick={onEditCalendar}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              <Pencil className="w-3.5 h-3.5 text-[#FACC15]" />
              Edit Calendar
            </button>
          )}
          {hasAnyPaidExam &&
            (pushSubscribed ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Push Alerts Active
              </span>
            ) : pushSupported ? (
              <button
                type="button"
                disabled={enablingPush}
                onClick={() => void handleEnablePushAlerts()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {enablingPush ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BellRing className="w-3.5 h-3.5" />
                )}
                Get Push Alerts for My Exams
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-xs font-medium text-slate-300">
                <Bell className="w-3.5 h-3.5" />
                Read-Only Schedule
              </span>
            ))}
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-4">
        {pushHint && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-200">
            {pushHint}
          </div>
        )}

        {!hasAnyPaidExam ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-[#FACC15] flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Paid Exam Pass Required for Official Test Calendar
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {userId
                  ? 'Only test dates and notifications for exams you have paid for appear here. Enroll in an exam pass to unlock your official schedule and instant alerts.'
                  : 'Sign in and enroll in an exam pass to view official test dates and receive instant notifications for your paid exams.'}
              </p>
            </div>
            {(userId ? onNavigatePasses : onSignIn) && (
              <button
                type="button"
                onClick={userId ? onNavigatePasses : onSignIn}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5" />
                {userId ? 'Unlock Exam Pass' : 'Sign In'}
              </button>
            )}
          </div>
        ) : upcomingOfficialTests.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center space-y-1">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              No upcoming test dates for your paid exams yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Whenever a new test date is published for {enrolledScopeSummary || 'your enrolled exams'}, it will appear here and notify you automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {upcomingOfficialTests.map((item) => {
              const cat = resolveScheduledTestCategory(item, upscNodes, legacyTests, legacyExams);
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-amber-200/80 dark:border-amber-800/40 bg-amber-50/40 dark:bg-amber-950/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-amber-800 dark:text-[#FACC15]">
                      <span>{EXAM_CATEGORY_LABELS[cat]}</span>
                      {item.examLabel && item.examLabel.toLowerCase() !== EXAM_CATEGORY_LABELS[cat].toLowerCase() && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.examLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatCalendarDateTime(item.scheduledStartIso)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.durationMinutes} mins</span>
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {item.testTitle}
                    </p>
                    {item.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarModalTarget({
                          testId: item.testId || undefined,
                          scheduleId: item.id,
                          title: item.testTitle,
                          examLabel: item.examLabel || EXAM_CATEGORY_LABELS[cat],
                          description: item.description,
                          durationMinutes: item.durationMinutes,
                          suggestedStartIso: item.scheduledStartIso,
                          suggestedReminderMinutes: item.reminderMinutes || 30,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <CalendarPlus className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                      Add to Calendar
                    </button>
                    {item.testId && onStartTestById && (
                      <button
                        type="button"
                        onClick={() => onStartTestById(item.testId)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Open Test
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <MarkTestCalendarModal
        target={calendarModalTarget}
        onClose={() => setCalendarModalTarget(null)}
        onMarked={() => {
          onNotify?.('Added to your Google Calendar with reminders!');
        }}
      />
    </section>
  );
}

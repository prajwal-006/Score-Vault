import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bell,
  BellOff,
  BellRing,
  Calendar,
  CalendarCheck,
  Clock,
  ExternalLink,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  addUserStudySeconds,
  formatStudyDuration,
  loadLocalStudySeconds,
} from '../lib/platformService';
import {
  EXAM_CATEGORY_LABELS,
  getActivePassScopes,
  type Exam,
  type MockTest,
  type PassPurchase,
  type ScheduledTestEvent,
  type TestAttempt,
  type UpscTreeNode,
  type UserProfile,
} from '../types/platform';
import {
  AnimatedPadlock,
  FocusVaultModal,
  playFocusAlarmTone,
} from './MotionPrimitives';

function buildGoogleCalendarAddUrl(params: {
  title: string;
  description?: string;
  startIso: string;
  durationMinutes: number;
}): string {
  const startMs = new Date(params.startIso).getTime();
  const safeStart = Number.isFinite(startMs) ? new Date(startMs) : new Date();
  const safeEnd = new Date(safeStart.getTime() + Math.max(5, params.durationMinutes) * 60_000);
  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: params.title,
    dates: `${fmt(safeStart)}/${fmt(safeEnd)}`,
    details: params.description || 'Scheduled ScoreVault Test',
  });
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}

interface StudyPlannerPageProps {
  user: User | null;
  profile: UserProfile | null;
  userPasses?: PassPurchase[];
  userAttempts: TestAttempt[];
  isAdmin?: boolean;
  scheduledTests?: ScheduledTestEvent[];
  testNodes?: UpscTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  onEditCalendar?: () => void;
  onStartTestById?: (testId: string) => void;
  onUpgradePass?: () => void;
  onNavigatePasses?: () => void;
  onOpenFormulaSheet?: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
  onSignIn?: () => void;
  onStudySecondsUpdated?: (nextTotalSeconds: number) => void;
}

const FOCUS_QUICK_MINUTES = [25, 40, 50, 90, 120] as const;

export function StudyPlannerPage({
  user,
  profile,
  userPasses = [],
  isAdmin = false,
  scheduledTests = [],
  onEditCalendar,
  onStartTestById,
  onUpgradePass,
  onNavigatePasses,
  onStudySecondsUpdated,
}: StudyPlannerPageProps) {
  const handleExplorePasses = onNavigatePasses ?? onUpgradePass;

  // Official Test Calendar access (Paid pass holders & admins)
  const passScope = useMemo(
    () => getActivePassScopes(profile, userPasses),
    [profile, userPasses]
  );
  const canSeeOfficialCalendar = isAdmin || passScope.hasAnyActive;

  const visibleScheduledTests = useMemo(() => {
    if (!canSeeOfficialCalendar) return [];
    const now = Date.now();
    return scheduledTests
      .filter((item) => item.isActive)
      .filter((item) => {
        if (isAdmin || passScope.hasAllAccess) return true;
        if (!item.examCategory) return passScope.hasAnyActive;
        return passScope.categories.includes(item.examCategory);
      })
      .sort(
        (a, b) =>
          new Date(a.scheduledStartIso).getTime() - new Date(b.scheduledStartIso).getTime()
      )
      .filter((item) => {
        const endMs =
          new Date(item.scheduledStartIso).getTime() + (item.durationMinutes || 60) * 60_000;
        return Number.isNaN(endMs) || endMs >= now - 6 * 3600_000;
      });
  }, [scheduledTests, canSeeOfficialCalendar, isAdmin, passScope]);

  // Persistent Cumulative Study Time (Profile + localStorage mirror)
  const [totalStudySeconds, setTotalStudySeconds] = useState<number>(() =>
    Math.max(profile?.totalStudySeconds || 0, loadLocalStudySeconds(user?.uid))
  );

  useEffect(() => {
    setTotalStudySeconds((prev) =>
      Math.max(prev, profile?.totalStudySeconds || 0, loadLocalStudySeconds(user?.uid))
    );
  }, [profile?.totalStudySeconds, user?.uid]);

  const totalStudySecondsRef = useRef(totalStudySeconds);
  totalStudySecondsRef.current = totalStudySeconds;

  const recordStudySeconds = useCallback(
    (deltaSeconds: number) => {
      const clean = Math.max(0, Math.floor(deltaSeconds));
      if (clean <= 0) return;
      const optimisticNext = totalStudySecondsRef.current + clean;
      totalStudySecondsRef.current = optimisticNext;
      setTotalStudySeconds(optimisticNext);
      onStudySecondsUpdated?.(optimisticNext);
      void addUserStudySeconds(user?.uid, clean, totalStudySecondsRef.current - clean).then(
        (persisted) => {
          if (persisted > totalStudySecondsRef.current) {
            totalStudySecondsRef.current = persisted;
            setTotalStudySeconds(persisted);
            onStudySecondsUpdated?.(persisted);
          }
        }
      );
    },
    [user?.uid, onStudySecondsUpdated]
  );

  // Focus Timer State (Custom target minutes + alarm + partial session accounting)
  const [targetMinutes, setTargetMinutes] = useState<number>(50);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>('50');
  const [secondsLeft, setSecondsLeft] = useState<number>(50 * 60);
  const [running, setRunning] = useState<boolean>(false);
  const [alarmMuted, setAlarmMuted] = useState<boolean>(false);
  const [alarmRinging, setAlarmRinging] = useState<boolean>(false);
  const [sessionElapsedSeconds, setSessionElapsedSeconds] = useState<number>(0);
  const [focusVaultOpen, setFocusVaultOpen] = useState<boolean>(false);
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);

  const unflushedInlineSecondsRef = useRef<number>(0);
  const alarmIntervalRef = useRef<number | null>(null);

  const stopAlarm = useCallback(() => {
    if (alarmIntervalRef.current !== null) {
      window.clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
    setAlarmRinging(false);
  }, []);

  const triggerAlarm = useCallback(() => {
    stopAlarm();
    setAlarmRinging(true);
    if (!alarmMuted) {
      playFocusAlarmTone();
      let rings = 0;
      alarmIntervalRef.current = window.setInterval(() => {
        rings += 1;
        if (rings >= 20) {
          stopAlarm();
          return;
        }
        playFocusAlarmTone();
      }, 1500);
    }
  }, [alarmMuted, stopAlarm]);

  const flushInlineStudiedTime = useCallback(
    (showToast = false) => {
      const delta = unflushedInlineSecondsRef.current;
      if (delta <= 0) return;
      unflushedInlineSecondsRef.current = 0;
      recordStudySeconds(delta);
      if (showToast && delta >= 5) {
        setLastSavedNotice(`+${formatStudyDuration(delta)} added to your profile study time`);
        window.setTimeout(() => setLastSavedNotice(null), 4000);
      }
    },
    [recordStudySeconds]
  );

  // Flush studied time on tab close / unmount so nothing is ever lost
  useEffect(() => {
    const onBeforeUnload = () => flushInlineStudiedTime(false);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      flushInlineStudiedTime(false);
      stopAlarm();
    };
  }, [flushInlineStudiedTime, stopAlarm]);

  // Inline countdown ticker
  useEffect(() => {
    if (!running || focusVaultOpen) return;
    const id = window.setInterval(() => {
      unflushedInlineSecondsRef.current += 1;
      setSessionElapsedSeconds((prev) => prev + 1);
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          flushInlineStudiedTime(true);
          triggerAlarm();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, focusVaultOpen, flushInlineStudiedTime, triggerAlarm]);

  const applyCustomMinutes = (mins: number) => {
    const clamped = Math.max(1, Math.min(300, Math.round(mins)));
    // Save whatever time the user already studied before changing target!
    flushInlineStudiedTime(true);
    stopAlarm();
    setRunning(false);
    setTargetMinutes(clamped);
    setCustomMinutesInput(String(clamped));
    setSecondsLeft(clamped * 60);
    setSessionElapsedSeconds(0);
  };

  const handleRestartTimer = () => {
    // Example: User set 50 mins, studied 40 mins, and clicked Restart -> 40 mins are added to profile!
    flushInlineStudiedTime(true);
    stopAlarm();
    setSecondsLeft(targetMinutes * 60);
    setSessionElapsedSeconds(0);
    setRunning(true);
  };

  const handleTogglePlayPause = () => {
    stopAlarm();
    if (secondsLeft === 0) {
      setSecondsLeft(targetMinutes * 60);
      setSessionElapsedSeconds(0);
      setRunning(true);
      return;
    }
    if (running) {
      flushInlineStudiedTime(true);
      setRunning(false);
    } else {
      setRunning(true);
    }
  };

  const handleOpenFocusVault = () => {
    flushInlineStudiedTime(false);
    stopAlarm();
    setRunning(false);
    setFocusVaultOpen(true);
  };

  const displayMins = Math.floor(secondsLeft / 60);
  const displaySecs = secondsLeft % 60;
  const totalTargetSeconds = Math.max(60, targetMinutes * 60);
  const progressPct = Math.min(
    100,
    Math.max(0, Math.round(((totalTargetSeconds - secondsLeft) / totalTargetSeconds) * 100))
  );

  const liveTotalStudyLabel = formatStudyDuration(
    totalStudySeconds + unflushedInlineSecondsRef.current
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Page Header with Live Cumulative Study Time */}
      <section className="rounded-3xl bg-[#0F172A] text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
        <div className="space-y-1.5">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#FACC15] inline-flex items-center gap-1.5">
            <CalendarCheck className="w-3.5 h-3.5" />
            <span>Test Calendar &amp; Focus Mode</span>
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Focus Timer &amp; Official Exam Dates
          </h1>
          <p className="text-xs sm:text-sm text-slate-300">
            Set your target study duration with an alarm. Every minute you study is permanently
            added to your profile.
          </p>
        </div>

        <div className="rounded-2xl bg-slate-900/90 border border-slate-700/80 px-5 py-3.5 shrink-0 text-left sm:text-right">
          <p className="text-[11px] font-semibold text-slate-400">Your Total Study Time</p>
          <p className="font-mono text-2xl font-black text-[#FACC15] tabular-nums mt-0.5">
            {liveTotalStudyLabel}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {profile?.username ? `@${profile.username}` : profile?.displayName || 'Saved to account'}
          </p>
        </div>
      </section>

      {/* FOCUS MODE TIMER CARD (Clean Timer + Custom Target + Alarm Only — No AI Timetable) */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-lg font-extrabold text-[#0F172A] dark:text-white inline-flex items-center gap-2">
              <Timer className="w-5 h-5 text-amber-600 dark:text-[#FACC15]" />
              <span>Focus Mode Timer</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Set any study target (1–300 min). Restarting mid-session automatically saves your
              completed minutes.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => playFocusAlarmTone()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <BellRing className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
              Test Alarm
            </button>
            <button
              type="button"
              onClick={() => {
                setAlarmMuted((m) => {
                  const next = !m;
                  if (next) stopAlarm();
                  return next;
                });
              }}
              aria-label={alarmMuted ? 'Unmute alarm' : 'Mute alarm'}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {alarmMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Ringing Alarm Banner */}
        {alarmRinging && (
          <div className="rounded-2xl bg-[#FEF9C3] dark:bg-amber-500/20 border-2 border-[#EAB308] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-extrabold text-[#0F172A] dark:text-[#FACC15]">
              <BellRing className="w-5 h-5 animate-bounce" />
              <span>Focus Session Complete! Time&apos;s up.</span>
            </div>
            <button
              type="button"
              onClick={stopAlarm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] text-[#FACC15] text-xs font-extrabold cursor-pointer"
            >
              <BellOff className="w-3.5 h-3.5" />
              Stop Alarm
            </button>
          </div>
        )}

        {lastSavedNotice && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            {lastSavedNotice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Countdown Dial */}
          <div className="lg:col-span-6 flex flex-col items-center justify-center rounded-2xl bg-[#FAF8F5] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-4">
            <p className="font-mono text-6xl sm:text-7xl font-black tracking-tight text-[#0F172A] dark:text-white tabular-nums">
              {String(displayMins).padStart(2, '0')}:{String(displaySecs).padStart(2, '0')}
            </p>
            <div className="w-full max-w-xs h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#EAB308] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {running
                ? `Focusing · ${formatStudyDuration(sessionElapsedSeconds)} studied in this session`
                : sessionElapsedSeconds > 0
                ? `Paused · ${formatStudyDuration(sessionElapsedSeconds)} saved so far`
                : `Target set to ${targetMinutes} minutes`}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleTogglePlayPause}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-extrabold text-sm cursor-pointer shadow-xs"
              >
                {running ? (
                  <>
                    <Pause className="w-4 h-4" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    {secondsLeft === 0 ? 'Start Again' : sessionElapsedSeconds > 0 ? 'Resume' : 'Start Timer'}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleRestartTimer}
                title="Restart timer — all minutes studied so far are automatically added to your profile"
                className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Restart
              </button>
            </div>
          </div>

          {/* Custom Time Target Controls + Enter Full-Screen Focus Vault */}
          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-2.5">
              <label
                htmlFor="focus-target-minutes"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Custom Time Target (Minutes)
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  id="focus-target-minutes"
                  type="number"
                  min={1}
                  max={300}
                  value={customMinutesInput}
                  onChange={(e) => setCustomMinutesInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const val = Number(customMinutesInput);
                      if (Number.isFinite(val) && val >= 1) applyCustomMinutes(val);
                    }
                  }}
                  placeholder="50"
                  className="w-28 h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-base font-bold text-[#0F172A] dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const val = Number(customMinutesInput);
                    if (Number.isFinite(val) && val >= 1) applyCustomMinutes(val);
                  }}
                  className="h-11 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-white dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                >
                  Apply Target
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {FOCUS_QUICK_MINUTES.map((mins) => {
                  const active = targetMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => applyCustomMinutes(mins)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] dark:border-[#FACC15]'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {mins} min
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <button
                type="button"
                onClick={handleOpenFocusVault}
                className="w-full inline-flex items-center justify-center gap-2.5 h-12 rounded-xl bg-[#0B1412] hover:bg-[#13221F] text-[#94C9AF] border border-[#6E9C87]/40 font-extrabold text-sm transition-colors cursor-pointer shadow-sm"
              >
                <AnimatedPadlock state="locked" size={16} />
                <span>Enter Full-Screen Focus Vault</span>
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Tip: If you set 50 minutes, study 40 minutes, and restart, those 40 minutes are
                instantly added to your permanent profile study time.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* OFFICIAL TEST CALENDAR (Upcoming Scheduled Tests) */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#0F172A] dark:text-white inline-flex items-center gap-2">
              <Calendar className="w-5 h-5 text-amber-600 dark:text-[#FACC15]" />
              <span>Official Test Calendar</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Scheduled live test dates published by ScoreVault faculty.
            </p>
          </div>
          {onEditCalendar && (
            <button
              type="button"
              onClick={onEditCalendar}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F172A] text-[#FACC15] text-xs font-bold hover:bg-slate-800 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Manage Calendar
            </button>
          )}
        </div>

        {!canSeeOfficialCalendar ? (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-amber-700 dark:text-[#FACC15] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                  Official Test Schedule is for Active Pass Holders
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Activate an exam pass to view official mock test dates and automatic reminders.
                </p>
              </div>
            </div>
            {handleExplorePasses && (
              <button
                type="button"
                onClick={handleExplorePasses}
                className="px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer shrink-0"
              >
                Explore Passes
              </button>
            )}
          </div>
        ) : visibleScheduledTests.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No upcoming scheduled tests right now. New test dates added by admins will appear here
            automatically.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {visibleScheduledTests.map((item) => {
              const dt = new Date(item.scheduledStartIso);
              const dateLabel = Number.isNaN(dt.getTime())
                ? item.scheduledStartIso
                : dt.toLocaleString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
              const gcalUrl =
                item.googleCalendarLink ||
                buildGoogleCalendarAddUrl({
                  title: `${item.examLabel}: ${item.testTitle}`,
                  description: item.description || 'Scheduled ScoreVault Test',
                  startIso: item.scheduledStartIso,
                  durationMinutes: item.durationMinutes || 60,
                });
              return (
                <div
                  key={item.id}
                  className="p-4 sm:p-5 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="text-amber-700 dark:text-[#FACC15]">
                        {item.examCategory
                          ? EXAM_CATEGORY_LABELS[item.examCategory]
                          : item.examLabel}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="inline-flex items-center gap-1 font-mono text-slate-600 dark:text-slate-300">
                        <Clock className="w-3 h-3" />
                        {dateLabel}
                      </span>
                      {item.pushEnabled && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <Bell className="w-3 h-3" />
                            Reminder On
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-[#0F172A] dark:text-white">
                      {item.testTitle}
                    </h3>
                    {item.description && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={gcalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Calendar
                    </a>
                    {item.testId && onStartTestById && (
                      <button
                        type="button"
                        onClick={() => onStartTestById(item.testId)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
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
      </section>

      {/* Full-Screen Focus Vault Modal */}
      <FocusVaultModal
        open={focusVaultOpen}
        initialSeconds={secondsLeft > 0 ? secondsLeft : targetMinutes * 60}
        totalProfileStudyLabel={liveTotalStudyLabel}
        onClose={() => setFocusVaultOpen(false)}
        onRecordStudySeconds={recordStudySeconds}
      />
    </div>
  );
}

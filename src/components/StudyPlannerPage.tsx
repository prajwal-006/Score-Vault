import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Megaphone,
  Play,
  ShieldCheck,
} from 'lucide-react';
import {
  EXAM_CATEGORY_LABELS,
  type BroadcastBanner,
  type Exam,
  type MockTest,
  type PassPurchase,
  type PushNotificationRecord,
  type ScheduledTestEvent,
  type TestAttempt,
  type UpscTreeNode,
  type UserProfile,
} from '../types/platform';
import { CircuitButton, CircuitFlowRail } from './CircuitPrimitives';
import { GoogleCalendarHubSection } from './GoogleCalendarHubSection';

function toTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  return 0;
}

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
    details: params.description || 'Scheduled SCORE VAULT Event',
  });
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface StudyPlannerPageProps {
  user: User | null;
  profile: UserProfile | null;
  userPasses?: PassPurchase[];
  userAttempts: TestAttempt[];
  isAdmin?: boolean;
  scheduledTests?: ScheduledTestEvent[];
  notifications?: PushNotificationRecord[];
  banners?: BroadcastBanner[];
  testNodes?: UpscTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  onEditCalendar?: () => void;
  onEditNotifications?: () => void;
  onStartTestById?: (testId: string) => void;
  onUpgradePass?: () => void;
  onNavigatePasses?: () => void;
  onOpenFormulaSheet?: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
  onSignIn?: () => void;
  onStudySecondsUpdated?: (nextTotalSeconds: number) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Clean, Timer-Free Calendar & Updates Page.
 * Displays upcoming exam schedules, admin calendar dates/events, and live platform updates/notifications.
 */
export function StudyPlannerPage({
  user,
  profile,
  userPasses = [],
  isAdmin = false,
  scheduledTests = [],
  notifications = [],
  banners = [],
  testNodes = [],
  legacyTests = [],
  legacyExams = [],
  onEditCalendar,
  onEditNotifications,
  onStartTestById,
  onNavigatePasses,
  onSignIn,
  onNotify,
}: StudyPlannerPageProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = toDayKey(today);

  const [cursorYear, setCursorYear] = useState(today.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(today.getMonth());
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  // All active calendar events scheduled by Admin (visible cleanly to learners)
  const activeEvents = useMemo(() => {
    return scheduledTests
      .filter((item) => item.isActive)
      .slice()
      .sort(
        (a, b) =>
          new Date(a.scheduledStartIso).getTime() - new Date(b.scheduledStartIso).getTime()
      );
  }, [scheduledTests]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, ScheduledTestEvent[]>();
    activeEvents.forEach((ev) => {
      const dt = new Date(ev.scheduledStartIso);
      if (Number.isNaN(dt.getTime())) return;
      const key = toDayKey(dt);
      const list = map.get(key) || [];
      list.push(ev);
      map.set(key, list);
    });
    return map;
  }, [activeEvents]);

  const displayedEvents = useMemo(() => {
    if (selectedDayKey) {
      return eventsByDay.get(selectedDayKey) || [];
    }
    const cutoff = Date.now() - 12 * 3600_000;
    const upcoming = activeEvents.filter((item) => {
      const ms = new Date(item.scheduledStartIso).getTime();
      return Number.isNaN(ms) || ms >= cutoff;
    });
    return upcoming.length > 0 ? upcoming : activeEvents.slice(-10);
  }, [activeEvents, eventsByDay, selectedDayKey]);

  // Combined Updates & Notifications pushed by Admin
  const recentUpdates = useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      body: string;
      dateLabel: string;
      kind: 'notification' | 'update';
      sortMs: number;
    }> = [];

    notifications.forEach((n) => {
      const ms = toTimestampMs(n.createdAt);
      list.push({
        id: `notif_${n.id}`,
        title: n.title,
        body: n.body,
        dateLabel:
          ms > 0
            ? new Date(ms).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })
            : 'Recent',
        kind: 'notification',
        sortMs: ms,
      });
    });

    banners
      .filter((b) => b.isActive)
      .forEach((b) => {
        const ms = toTimestampMs(b.createdAt);
        list.push({
          id: `banner_${b.id}`,
          title: b.title,
          body: b.message,
          dateLabel:
            ms > 0
              ? new Date(ms).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : 'Active Update',
          kind: 'update',
          sortMs: ms,
        });
      });

    return list.sort((a, b) => b.sortMs - a.sortMs).slice(0, 12);
  }, [notifications, banners]);

  // Build calendar month cells
  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(cursorYear, cursorMonth, 1);
    const startWeekday = firstDayOfMonth.getDay();
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();

    const cells: Array<{ key: string; day: number; dayKey: string } | null> = [];
    for (let i = 0; i < startWeekday; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dt = new Date(cursorYear, cursorMonth, day);
      const key = toDayKey(dt);
      cells.push({ key, day, dayKey: key });
    }
    return cells;
  }, [cursorYear, cursorMonth]);

  const monthLabel = useMemo(
    () =>
      new Date(cursorYear, cursorMonth, 1).toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
      }),
    [cursorYear, cursorMonth]
  );

  const shiftMonth = (delta: number) => {
    const next = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(next.getFullYear());
    setCursorMonth(next.getMonth());
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
          Calendar &amp; Updates
        </h1>

        {isAdmin && (onEditCalendar || onEditNotifications) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onEditCalendar && (
              <CircuitButton
                variant="dark"
                size="sm"
                circuitFrom="planner"
                circuitTo="admin"
                onClick={onEditCalendar}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Manage Calendar</span>
              </CircuitButton>
            )}
            {onEditNotifications && (
              <CircuitButton
                variant="secondary"
                size="sm"
                circuitFrom="planner"
                circuitTo="admin"
                onClick={onEditNotifications}
              >
                <Bell className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                <span>Push Update</span>
              </CircuitButton>
            )}
          </div>
        )}
      </div>

      <CircuitFlowRail
        title="Schedule Circuit"
        activeStepId="planner"
        steps={[
          { nodeId: 'portal', label: 'Explore' },
          { nodeId: 'planner', label: 'Test Calendar', clickable: false },
          { nodeId: 'notifications', label: 'Alerts Inbox' },
          { nodeId: 'pretest_modal', label: 'Start Scheduled Test', clickable: false },
        ]}
      />

      {/* Main 2-Column Layout: Monthly Calendar Grid + Scheduled Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Monthly Calendar Widget */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-white">
              {monthLabel}
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCursorYear(today.getFullYear());
                  setCursorMonth(today.getMonth());
                  setSelectedDayKey(null);
                }}
                className="px-2.5 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="py-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500"
              >
                {day}
              </div>
            ))}

            {calendarCells.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} className="h-9" />;
              }
              const dayEvents = eventsByDay.get(cell.dayKey) || [];
              const isToday = cell.dayKey === todayKey;
              const isSelected = selectedDayKey === cell.dayKey;

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() =>
                    setSelectedDayKey((prev) => (prev === cell.dayKey ? null : cell.dayKey))
                  }
                  className={`relative h-9 rounded-lg text-xs font-mono tabular-nums font-semibold flex flex-col items-center justify-center transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] font-bold'
                      : isToday
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-[#FACC15] border border-amber-300 dark:border-amber-700'
                      : dayEvents.length > 0
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-bold hover:bg-amber-50 dark:hover:bg-slate-700'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span>{cell.day}</span>
                  {dayEvents.length > 0 && (
                    <span
                      aria-hidden="true"
                      className={`w-1 h-1 rounded-full mt-0.5 ${
                        isSelected ? 'bg-[#FACC15] dark:bg-[#0F172A]' : 'bg-amber-500'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {selectedDayKey && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-400">
                Showing events for <strong className="font-mono">{selectedDayKey}</strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedDayKey(null)}
                className="font-bold text-amber-700 dark:text-[#FACC15] hover:underline cursor-pointer"
              >
                Show All Upcoming
              </button>
            </div>
          )}
        </section>

        {/* Upcoming Scheduled Dates & Events */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
              <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-white">
                {selectedDayKey ? `Events on ${selectedDayKey}` : 'Upcoming Schedule'}
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {displayedEvents.length} {displayedEvents.length === 1 ? 'Event' : 'Events'}
            </span>
          </div>

          {displayedEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center">
              <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                {selectedDayKey ? 'No events on this date' : 'No upcoming events scheduled'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              {displayedEvents.map((item) => {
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
                    description: item.description || 'Scheduled SCORE VAULT Event',
                    startIso: item.scheduledStartIso,
                    durationMinutes: item.durationMinutes || 60,
                  });

                return (
                  <div
                    key={item.id}
                    className="p-4 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-amber-700 dark:text-[#FACC15]">
                          {item.examCategory
                            ? EXAM_CATEGORY_LABELS[item.examCategory]
                            : item.examLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="w-3 h-3" />
                          {dateLabel}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                        {item.testTitle}
                      </h3>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={gcalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Save Date
                      </a>
                      {item.testId && onStartTestById && (
                        <CircuitButton
                          variant="dark"
                          size="sm"
                          circuitFrom="planner"
                          circuitTo="pretest_modal"
                          onClick={() => onStartTestById(item.testId)}
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Open</span>
                        </CircuitButton>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Personal Google Calendar Sync & Push Alert Hub */}
      <GoogleCalendarHubSection
        scheduledTests={scheduledTests}
        userId={user?.uid}
        userEmail={user?.email}
        profile={profile}
        userPasses={userPasses}
        isAdmin={isAdmin}
        upscNodes={testNodes}
        legacyTests={legacyTests}
        legacyExams={legacyExams}
        onStartTestById={onStartTestById}
        onEditCalendar={onEditCalendar}
        onNavigatePasses={onNavigatePasses}
        onSignIn={onSignIn}
        onNotify={(msg) => onNotify?.(msg, 'success')}
      />

      {/* Latest Updates & Notifications Feed */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
            <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-white">
              Updates &amp; Notifications
            </h2>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {recentUpdates.length} {recentUpdates.length === 1 ? 'Update' : 'Updates'}
          </span>
        </div>

        {recentUpdates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-7 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
            No updates yet
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {recentUpdates.map((item) => (
              <div key={item.id} className="p-4 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-[#FACC15] flex items-center justify-center shrink-0 mt-0.5">
                  {item.kind === 'notification' ? (
                    <Bell className="w-4 h-4" />
                  ) : (
                    <Megaphone className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                      {item.title}
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                      {item.dateLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.body}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

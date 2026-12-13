import { useEffect, useState } from 'react';
import {
  Bell,
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  X,
} from 'lucide-react';
import {
  connectGoogleCalendar,
  createTestCalendarEvent,
  formatCalendarDateTime,
  subscribeCalendarAuth,
  toLocalDateInputValue,
  toLocalTimeInputValue,
  type GoogleCalendarEventItem,
} from '../lib/googleCalendarService';

export interface CalendarTestDraftTarget {
  testId?: string;
  scheduleId?: string;
  title: string;
  examLabel?: string;
  description?: string;
  durationMinutes?: number;
  suggestedStartIso?: string;
  suggestedReminderMinutes?: number;
}

interface MarkTestCalendarModalProps {
  target: CalendarTestDraftTarget | null;
  onClose: () => void;
  onMarked?: (event: GoogleCalendarEventItem) => void;
}

export function GoogleSignInCalendarButton({
  loading,
  label = 'Sign in with Google to connect Calendar',
  onClick,
}: {
  loading?: boolean;
  label?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={loading}
      onClick={onClick}
      className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-[#1f1f1f] border border-slate-300 shadow-xs text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
      ) : (
        <svg
          version="1.1"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 48 48"
          className="w-4 h-4 shrink-0"
          aria-hidden="true"
        >
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
        </svg>
      )}
      <span>{loading ? 'Connecting Google Calendar...' : label}</span>
    </button>
  );
}

const REMINDER_OPTIONS = [
  { label: '1 minute before', value: 1 },
  { label: '2 minutes before', value: 2 },
  { label: '5 minutes before', value: 5 },
  { label: '15 minutes before', value: 15 },
  { label: '30 minutes before', value: 30 },
  { label: '1 hour before', value: 60 },
  { label: '1 day before', value: 1440 },
  { label: '1 week before', value: 10080 },
  { label: '4 weeks before (1 month)', value: 40320 },
];

export function MarkTestCalendarModal({
  target,
  onClose,
  onMarked,
}: MarkTestCalendarModalProps) {
  const [calendarAuth, setCalendarAuth] = useState<{ connected: boolean; email: string | null }>({
    connected: false,
    email: null,
  });
  const [connecting, setConnecting] = useState(false);

  const [eventTitle, setEventTitle] = useState('');
  const [dateVal, setDateVal] = useState('');
  const [timeVal, setTimeVal] = useState('09:30');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [reminderMinutes, setReminderMinutes] = useState(30);
  const [note, setNote] = useState('');

  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdEvent, setCreatedEvent] = useState<GoogleCalendarEventItem | null>(null);

  useEffect(() => subscribeCalendarAuth(setCalendarAuth), []);

  useEffect(() => {
    if (!target) return;
    const baseDate = target.suggestedStartIso
      ? new Date(target.suggestedStartIso)
      : (() => {
          const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
          d.setHours(9, 30, 0, 0);
          return d;
        })();

    const validDate = Number.isFinite(baseDate.getTime()) ? baseDate : new Date();
    setEventTitle(
      target.examLabel ? `${target.examLabel}: ${target.title}` : target.title
    );
    setDateVal(toLocalDateInputValue(validDate));
    setTimeVal(toLocalTimeInputValue(validDate));
    setDurationMinutes(Math.min(360, Math.max(10, target.durationMinutes || 60)));
    setReminderMinutes(target.suggestedReminderMinutes || 30);
    setNote(target.description || '');
    setConfirmStep(false);
    setCreatedEvent(null);
    setErrorMsg(null);
  }, [target]);

  if (!target) return null;

  const computedStartIso = (() => {
    if (!dateVal || !timeVal) return '';
    const dt = new Date(`${dateVal}T${timeVal}:00`);
    return Number.isFinite(dt.getTime()) ? dt.toISOString() : '';
  })();

  const handleConnect = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      await connectGoogleCalendar();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google Calendar connection was cancelled.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleProceedConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!eventTitle.trim()) {
      setErrorMsg('Please enter a title for the test event.');
      return;
    }
    if (!computedStartIso) {
      setErrorMsg('Please pick a valid date and time.');
      return;
    }
    setConfirmStep(true);
  };

  const handleConfirmCreate = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await createTestCalendarEvent({
        title: eventTitle.trim(),
        description: note.trim() || `Mock test scheduled from Prashna (${target.title}).`,
        startIso: computedStartIso,
        durationMinutes,
        reminderMinutes,
        testId: target.testId,
        scheduleId: target.scheduleId,
      });
      setCreatedEvent(created);
      setConfirmStep(false);
      onMarked?.(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not add this test to Google Calendar.'
      );
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mark-calendar-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
              <CalendarPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="mark-calendar-modal-title" className="text-sm font-bold truncate">
                Mark Test on Google Calendar
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                Get automatic reminders before your test starts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 font-medium">
              {errorMsg}
            </div>
          )}

          {createdEvent ? (
            <div className="py-4 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900 dark:text-white">
                  Marked on Your Google Calendar
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  <strong>{createdEvent.summary}</strong> is saved for{' '}
                  {formatCalendarDateTime(createdEvent.start?.dateTime)} with automatic reminders.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {createdEvent.htmlLink && (
                  <a
                    href={createdEvent.htmlLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold transition-colors"
                  >
                    Open in Google Calendar
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : !calendarAuth.connected ? (
            <div className="py-3 text-center space-y-4">
              <div className="w-11 h-11 rounded-xl bg-[#FEF9C3] text-[#0F172A] flex items-center justify-center mx-auto">
                <CalendarCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Connect Google Calendar
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Sign in with Google once to mark <strong>{target.title}</strong> on your calendar
                  with automatic reminders before test time.
                </p>
              </div>
              <div className="flex justify-center">
                <GoogleSignInCalendarButton loading={connecting} onClick={() => void handleConnect()} />
              </div>
            </div>
          ) : confirmStep ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-[#FACC15]">
                  Confirm Google Calendar Event
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white">{eventTitle}</p>
                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1 pt-1">
                  <p className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      {formatCalendarDateTime(computedStartIso)} · {durationMinutes} mins
                    </span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      Reminder:{' '}
                      {REMINDER_OPTIONS.find((r) => r.value === reminderMinutes)?.label ||
                        `${reminderMinutes} mins before`}
                    </span>
                  </p>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  Account: {calendarAuth.email}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmStep(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmCreate()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Marking...
                    </>
                  ) : (
                    <>
                      <CalendarCheck className="w-3.5 h-3.5" />
                      Confirm &amp; Mark Event
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleProceedConfirm} className="space-y-3.5">
              <div className="flex items-center justify-between text-[11px] px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300">
                <span className="truncate font-medium">Connected: {calendarAuth.email}</span>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Test Event Title
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Test Date
                  </label>
                  <input
                    type="date"
                    required
                    value={dateVal}
                    onChange={(e) => setDateVal(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Start Time
                  </label>
                  <input
                    type="time"
                    required
                    value={timeVal}
                    onChange={(e) => setTimeVal(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Duration (mins)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={360}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Reminder
                  </label>
                  <select
                    value={reminderMinutes}
                    onChange={(e) => setReminderMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    {REMINDER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Study Note (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Revise Polity articles before starting"
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-bold cursor-pointer"
                >
                  Review &amp; Mark
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

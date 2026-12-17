import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BellOff,
  BellRing,
  Calendar,
  CalendarCheck,
  CalendarPlus,
  Check,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  connectGoogleCalendar,
  createScheduledTestDoc,
  createTestCalendarEvent,
  deleteScheduledTestDoc,
  deleteTestCalendarEvent,
  disconnectGoogleCalendar,
  formatCalendarDateTime,
  subscribeCalendarAuth,
  subscribeToScheduledTests,
  toggleScheduledTestActive,
  toLocalDateInputValue,
  toLocalTimeInputValue,
  updateScheduledTestDoc,
  updateTestCalendarEvent,
} from '../../lib/googleCalendarService';
import {
  scheduleAdminPushNotification,
  sendAdminPushNotification,
} from '../../lib/pushNotificationService';
import {
  ALL_EXAM_CATEGORIES,
  EXAM_CATEGORY_LABELS,
  hasPassAccessForCategory,
  resolveScheduledTestCategory,
  type ExamCategory,
  type ScheduledTestAudience,
  type ScheduledTestEvent,
  type UpscTreeNode,
  type UserProfile,
} from '../../types/platform';
import { GoogleSignInCalendarButton } from '../MarkTestCalendarModal';

interface AdminCalendarScheduleTabProps {
  canEditCalendar: boolean;
  upscNodes: UpscTreeNode[];
  users: UserProfile[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

interface PushLeadOption {
  label: string;
  shortLabel: string;
  minutes: number;
}

const PUSH_TIMING_OPTIONS: PushLeadOption[] = [
  { label: 'Send Immediately Now', shortLabel: 'Now', minutes: 0 },
  { label: '1 minute before', shortLabel: '1 min', minutes: 1 },
  { label: '2 minutes before', shortLabel: '2 mins', minutes: 2 },
  { label: '5 minutes before', shortLabel: '5 mins', minutes: 5 },
  { label: '15 minutes before', shortLabel: '15 mins', minutes: 15 },
  { label: '30 minutes before', shortLabel: '30 mins', minutes: 30 },
  { label: '1 hour before', shortLabel: '1 hour', minutes: 60 },
  { label: '1 day before', shortLabel: '1 day', minutes: 1440 },
  { label: '1 week before', shortLabel: '1 week', minutes: 10080 },
  { label: '1 month before', shortLabel: '1 month', minutes: 43200 },
];

function formatLeadMinutesLabel(minutes?: number): string {
  if (minutes === undefined || minutes === null) return '30 mins before';
  const exact = PUSH_TIMING_OPTIONS.find((opt) => opt.minutes === minutes);
  if (exact) return exact.label;
  if (minutes === 0) return 'Immediately';
  if (minutes < 60) return `${minutes} min${minutes === 1 ? '' : 's'} before`;
  if (minutes < 1440) {
    const h = Math.round(minutes / 60);
    return `${h} hour${h === 1 ? '' : 's'} before`;
  }
  const d = Math.round(minutes / 1440);
  return `${d} day${d === 1 ? '' : 's'} before`;
}

type WizardStep = 1 | 2 | 3 | 4;

export function AdminCalendarScheduleTab({
  canEditCalendar,
  upscNodes,
  users,
  onNotify,
}: AdminCalendarScheduleTabProps) {
  const [calendarAuth, setCalendarAuth] = useState<{ connected: boolean; email: string | null }>({
    connected: false,
    email: null,
  });
  const [connecting, setConnecting] = useState(false);
  const [scheduledTests, setScheduledTests] = useState<ScheduledTestEvent[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'hidden'>('all');

  const publishedTests = useMemo(
    () =>
      upscNodes
        .filter((n) => n.nodeType === 'test' && n.isPublished !== false)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)),
    [upscNodes]
  );

  const defaultTomorrow = useMemo(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setHours(9, 30, 0, 0);
    return d;
  }, []);

  // Guided 4-Step Tree Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState<WizardStep>(1);
  const [editingSchedule, setEditingSchedule] = useState<ScheduledTestEvent | null>(null);

  // Step 1: Test & Category
  const [selectedTestId, setSelectedTestId] = useState<string>('');
  const [testTitle, setTestTitle] = useState('');
  const [examCategory, setExamCategory] = useState<ExamCategory>('banking');
  const [examLabel, setExamLabel] = useState('SCORE VAULT Schedule');
  const [description, setDescription] = useState('');

  // Step 2: Date, Time & Google Calendar
  const [dateVal, setDateVal] = useState(() => toLocalDateInputValue(defaultTomorrow));
  const [timeVal, setTimeVal] = useState(() => toLocalTimeInputValue(defaultTomorrow));
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [syncToGoogleCalendar, setSyncToGoogleCalendar] = useState(false);
  const [audience, setAudience] = useState<ScheduledTestAudience>('all');
  const [customEmailsInput, setCustomEmailsInput] = useState('');

  // Step 3: Push Notification Timing
  const [pushEnabled, setPushEnabled] = useState(true);
  const [pushLeadMinutes, setPushLeadMinutes] = useState<number>(60);
  const [alsoSendNow, setAlsoSendNow] = useState(false);

  // Dialog & action state
  const [deleteTarget, setDeleteTarget] = useState<ScheduledTestEvent | null>(null);
  const [alsoDeleteGoogleEvent, setAlsoDeleteGoogleEvent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => subscribeCalendarAuth(setCalendarAuth), []);
  useEffect(() => subscribeToScheduledTests(canEditCalendar, setScheduledTests), [canEditCalendar]);

  const allStudentEmails = useMemo(
    () =>
      Array.from(
        new Set(
          users
            .map((u) => (u.email || '').trim().toLowerCase())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
        )
      ),
    [users]
  );

  const passHolderEmails = useMemo(
    () =>
      Array.from(
        new Set(
          users
            .filter((u) => hasPassAccessForCategory(u, [], examCategory))
            .map((u) => (u.email || '').trim().toLowerCase())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
        )
      ),
    [users, examCategory]
  );

  const selectedEmails = useMemo(() => {
    if (audience === 'all') return allStudentEmails.slice(0, 100);
    if (audience === 'pass_holders') return passHolderEmails.slice(0, 100);
    return Array.from(
      new Set(
        customEmailsInput
          .split(/[\s,;]+/)
          .map((e) => e.trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      )
    ).slice(0, 100);
  }, [audience, allStudentEmails, passHolderEmails, customEmailsInput]);

  const computedStartIso = useMemo(() => {
    if (!dateVal || !timeVal) return '';
    const dt = new Date(`${dateVal}T${timeVal}:00`);
    return Number.isFinite(dt.getTime()) ? dt.toISOString() : '';
  }, [dateVal, timeVal]);

  const computedPushSendIso = useMemo(() => {
    if (!pushEnabled || !computedStartIso) return '';
    const startMs = new Date(computedStartIso).getTime();
    if (!Number.isFinite(startMs)) return '';
    if (pushLeadMinutes <= 0) return new Date().toISOString();
    const targetMs = startMs - pushLeadMinutes * 60 * 1000;
    return new Date(Math.max(Date.now(), targetMs)).toISOString();
  }, [pushEnabled, computedStartIso, pushLeadMinutes]);

  const filteredTests = useMemo(() => {
    if (statusFilter === 'active') return scheduledTests.filter((item) => item.isActive);
    if (statusFilter === 'hidden') return scheduledTests.filter((item) => !item.isActive);
    return scheduledTests;
  }, [scheduledTests, statusFilter]);

  const openCreateWizard = () => {
    setEditingSchedule(null);
    setSelectedTestId('');
    setTestTitle('');
    setExamCategory('banking');
    setExamLabel('SCORE VAULT Schedule');
    setDescription('');
    setDateVal(toLocalDateInputValue(defaultTomorrow));
    setTimeVal(toLocalTimeInputValue(defaultTomorrow));
    setDurationMinutes(60);
    setSyncToGoogleCalendar(calendarAuth.connected);
    setAudience('all');
    setCustomEmailsInput('');
    setPushEnabled(true);
    setPushLeadMinutes(60);
    setAlsoSendNow(false);
    setErrorMsg(null);
    setStep(1);
    setWizardOpen(true);
  };

  const openEditWizard = (item: ScheduledTestEvent) => {
    setEditingSchedule(item);
    setSelectedTestId(item.testId || '');
    setTestTitle(item.testTitle);
    setExamCategory(resolveScheduledTestCategory(item, upscNodes));
    setExamLabel(item.examLabel || 'UPSC Prelims');
    setDescription(item.description || '');
    const dt = new Date(item.scheduledStartIso);
    if (Number.isFinite(dt.getTime())) {
      setDateVal(toLocalDateInputValue(dt));
      setTimeVal(toLocalTimeInputValue(dt));
    }
    setDurationMinutes(item.durationMinutes || 120);
    setSyncToGoogleCalendar(Boolean(item.googleCalendarEventId && calendarAuth.connected));
    setPushEnabled(item.pushEnabled !== false);
    setPushLeadMinutes(
      typeof item.pushLeadMinutes === 'number'
        ? item.pushLeadMinutes
        : item.reminderMinutes || 60
    );
    setAlsoSendNow(false);
    setErrorMsg(null);
    setStep(1);
    setWizardOpen(true);
  };

  const closeWizard = () => {
    setWizardOpen(false);
    setEditingSchedule(null);
    setErrorMsg(null);
  };

  const handleSelectTest = (id: string) => {
    setSelectedTestId(id);
    const found = publishedTests.find((t) => t.id === id);
    if (found) {
      setTestTitle(found.title);
      setDurationMinutes(found.durationMinutes || 120);
      if (found.sectionTag) setExamLabel(found.sectionTag);
      const inferredCategory = resolveScheduledTestCategory(
        {
          testId: found.id,
          examLabel: found.sectionTag || '',
          testTitle: found.title,
        },
        upscNodes
      );
      setExamCategory(inferredCategory);
      if (found.description && !description.trim()) {
        setDescription(found.description.slice(0, 300));
      }
    }
  };

  const handleConnect = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const res = await connectGoogleCalendar();
      onNotify(`Connected Google Calendar (${res.email}).`, 'success');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Google Calendar sign-in was cancelled. Click the button again whenever ready.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleNextStep = () => {
    setErrorMsg(null);
    if (step === 1) {
      if (!testTitle.trim() || testTitle.trim().length < 2) {
        setErrorMsg('Enter a test title or pick an existing mock test to continue.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!computedStartIso) {
        setErrorMsg('Choose a valid test date and start time.');
        return;
      }
      if (syncToGoogleCalendar && !calendarAuth.connected) {
        setErrorMsg(
          'Connect your Google Calendar first, or switch Google Calendar sync off to continue.'
        );
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      setStep(4);
    }
  };

  const handleConfirmPublish = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || !canEditCalendar) {
      setErrorMsg('Only Owners or admins with Test Calendar permission can modify dates.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const isEdit = Boolean(editingSchedule);
      const cleanTitle = testTitle.trim();
      const cleanExamLabel = examLabel.trim() || EXAM_CATEGORY_LABELS[examCategory];
      const reminderMins = pushEnabled ? pushLeadMinutes : 30;
      const pushSendAtIso = pushEnabled ? computedPushSendIso : '';

      let scheduleId = editingSchedule?.id || `sched_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      let calendarSyncWarning = '';
      if (editingSchedule) {
        if (syncToGoogleCalendar && editingSchedule.googleCalendarEventId && calendarAuth.connected) {
          try {
            await updateTestCalendarEvent(editingSchedule.googleCalendarEventId, {
              title: `${cleanExamLabel}: ${cleanTitle}`,
              startIso: computedStartIso,
              durationMinutes,
              reminderMinutes: Math.max(1, reminderMins),
            });
          } catch (calErr) {
            calendarSyncWarning =
              calErr instanceof Error
                ? ` Google Calendar update failed (${calErr.message}).`
                : ' Google Calendar event could not be updated.';
          }
        }

        await updateScheduledTestDoc(editingSchedule.id, {
          testId: selectedTestId,
          testTitle: cleanTitle,
          examLabel: cleanExamLabel,
          examCategory,
          description: description.trim(),
          scheduledStartIso: computedStartIso,
          durationMinutes,
          reminderMinutes: reminderMins,
          pushEnabled,
          pushLeadMinutes: pushEnabled ? pushLeadMinutes : 0,
          pushSendAtIso,
        });
      } else {
        let googleEventId = '';
        let googleLink = '';
        let invitedCount = 0;

        if (syncToGoogleCalendar && calendarAuth.connected) {
          const created = await createTestCalendarEvent({
            title: cleanTitle,
            description: description.trim() || undefined,
            startIso: computedStartIso,
            durationMinutes,
            reminderMinutes: Math.max(1, reminderMins),
            testId: selectedTestId || undefined,
            scheduleId,
            attendeeEmails: selectedEmails,
            sendUpdates: selectedEmails.length > 0 ? 'all' : 'none',
          });
          googleEventId = created.id || '';
          googleLink = created.htmlLink || '';
          invitedCount = selectedEmails.length;
        }

        await createScheduledTestDoc({
          id: scheduleId,
          testId: selectedTestId,
          testTitle: cleanTitle,
          examLabel: cleanExamLabel,
          examCategory,
          description: description.trim(),
          scheduledStartIso: computedStartIso,
          durationMinutes,
          reminderMinutes: reminderMins,
          pushEnabled,
          pushLeadMinutes: pushEnabled ? pushLeadMinutes : 0,
          pushSendAtIso,
          audience,
          invitedCount,
          googleCalendarEventId: googleEventId,
          googleCalendarLink: googleLink,
          createdByUid: currentUser.uid,
          createdByEmail: currentUser.email || 'scorevault47@gmail.com',
        });
      }

      // Trigger or schedule automated push notification according to admin choice
      let pushNote = '';
      if (pushEnabled) {
        const whenText = formatCalendarDateTime(computedStartIso);
        const noteSuffix = description.trim() ? ` — ${description.trim()}` : '';
        const pushTitle = (
          pushLeadMinutes === 0
            ? isEdit
              ? `Test Updated: ${cleanTitle}`
              : `New Test Scheduled: ${cleanTitle}`
            : `Upcoming Test (${formatLeadMinutesLabel(pushLeadMinutes)}): ${cleanTitle}`
        ).slice(0, 100);
        const pushBody = `${cleanExamLabel} · ${whenText} (${durationMinutes} mins)${noteSuffix}`.slice(
          0,
          320
        );

        try {
          if (pushLeadMinutes === 0) {
            const res = await sendAdminPushNotification({
              title: pushTitle,
              body: pushBody,
              actionUrl: '/planner',
              actionLabel: 'View Calendar',
              examCategory,
              audience: 'signed_in',
              priority: 'urgent',
              ttlSeconds: 86400,
              sendPhonePush: true,
            });
            pushNote =
              res.deliveredCount > 0
                ? ` Sent push immediately to ${res.deliveredCount} device${
                    res.deliveredCount === 1 ? '' : 's'
                  }.`
                : ' Published alert to student notification bell.';
          } else {
            const res = await scheduleAdminPushNotification({
              scheduleId,
              title: pushTitle,
              body: pushBody,
              actionUrl: '/planner',
              actionLabel: 'View Calendar',
              examCategory,
              audience: 'signed_in',
              priority: 'urgent',
              sendAtIso: pushSendAtIso || computedStartIso,
              sendNowCopy: alsoSendNow,
            });
            pushNote = res.sentImmediately
              ? ' Push alert sent immediately.'
              : ` Auto-push scheduled for ${formatCalendarDateTime(res.sendAtIso)}${
                  alsoSendNow ? ' (+ instant announcement sent).' : '.'
                }`;
          }
        } catch (pushErr) {
          pushNote = ` (Calendar saved, but push scheduler returned: ${
            pushErr instanceof Error ? pushErr.message : 'error'
          })`;
        }
      }

      closeWizard();
      if (calendarSyncWarning) {
        setErrorMsg(calendarSyncWarning.trim());
      }
      onNotify(
        `${isEdit ? 'Test date updated.' : 'Test date published.'}${pushNote}${calendarSyncWarning}`,
        calendarSyncWarning ? 'error' : 'success'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save calendar entry.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canEditCalendar) return;
    setBusy(true);
    setErrorMsg(null);
    let calendarDeleteWarning = '';
    try {
      if (alsoDeleteGoogleEvent && deleteTarget.googleCalendarEventId && calendarAuth.connected) {
        try {
          await deleteTestCalendarEvent(
            deleteTarget.googleCalendarEventId,
            deleteTarget.invitedCount > 0 ? 'all' : 'none'
          );
        } catch (calErr) {
          calendarDeleteWarning =
            calErr instanceof Error
              ? ` Google Calendar event could not be removed (${calErr.message}).`
              : ' Google Calendar event could not be removed.';
        }
      }
      await deleteScheduledTestDoc(deleteTarget.id);
      setDeleteTarget(null);
      if (calendarDeleteWarning) {
        setErrorMsg(calendarDeleteWarning.trim());
      }
      onNotify(
        `Scheduled test removed.${calendarDeleteWarning}`,
        calendarDeleteWarning ? 'error' : 'success'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete scheduled test.');
    } finally {
      setBusy(false);
    }
  };

  if (!canEditCalendar) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
        <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 mx-auto flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Calendar Editing Restricted
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          Only Owners or admins granted Test Calendar permission in Admin Team Tree can publish
          official test dates.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Compact Header & Primary Actions */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
            Test Calendar &amp; Auto-Push Reminders
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Shows in <strong className="text-slate-700 dark:text-slate-200">Student Test Calendar</strong>{' '}
            &amp; <strong className="text-slate-700 dark:text-slate-200">Push Alerts</strong> · Students
            can also add dates to their own Google Calendar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {calendarAuth.connected ? (
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs">
              <CalendarCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-semibold text-emerald-900 dark:text-emerald-200 max-w-[180px] truncate">
                {calendarAuth.email}
              </span>
              <button
                type="button"
                onClick={() => {
                  disconnectGoogleCalendar();
                  onNotify('Disconnected Google Calendar.', 'success');
                }}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                title="Disconnect Google Calendar"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <GoogleSignInCalendarButton
              loading={connecting}
              label="Link Google Calendar"
              onClick={() => void handleConnect()}
            />
          )}

          <button
            type="button"
            onClick={openCreateWizard}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            <CalendarPlus className="w-4 h-4" />
            Schedule Test Date
          </button>
        </div>
      </div>

      {errorMsg && !wizardOpen && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-amber-700 dark:text-amber-300 hover:opacity-75 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Scheduled Tests List */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Scheduled Tests
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              ({filteredTests.length})
            </span>
          </div>

          <div className="flex items-center gap-1 text-xs">
            {(['all', 'active', 'hidden'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-2.5 py-1 rounded-lg font-semibold capitalize transition-colors cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {filteredTests.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Calendar className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              No scheduled test dates yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click <strong>Schedule Test Date</strong> above to step through adding a test, syncing
              Google Calendar, and choosing your push timing.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTests.map((item) => {
              const pushOn = item.pushEnabled !== false;
              const leadMins =
                typeof item.pushLeadMinutes === 'number'
                  ? item.pushLeadMinutes
                  : item.reminderMinutes;
              return (
                <div
                  key={item.id}
                  className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span className="font-bold text-amber-700 dark:text-[#FACC15]">
                        {EXAM_CATEGORY_LABELS[resolveScheduledTestCategory(item, upscNodes)]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={item.isActive ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                        {item.isActive ? 'Live' : 'Hidden'}
                      </span>
                      <span aria-hidden="true">·</span>
                      {pushOn ? (
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                          <BellRing className="w-3 h-3 text-amber-600 dark:text-[#FACC15]" />
                          Push: {formatLeadMinutesLabel(leadMins)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <BellOff className="w-3 h-3" />
                          Push Off
                        </span>
                      )}
                      {item.googleCalendarEventId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-700 dark:text-sky-400 font-semibold">
                            Google Calendar Linked
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {item.testTitle}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {formatCalendarDateTime(item.scheduledStartIso)} · {item.durationMinutes} mins
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {item.googleCalendarLink && (
                      <a
                        href={item.googleCalendarLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Calendar
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditWizard(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-amber-400 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void toggleScheduledTestActive(item.id, !item.isActive)
                          .then(() =>
                            onNotify(
                              item.isActive ? 'Hidden from students.' : 'Visible to students.',
                              'success'
                            )
                          )
                          .catch((err) =>
                            onNotify(
                              err instanceof Error
                                ? err.message
                                : 'Could not update test visibility.',
                              'error'
                            )
                          )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {item.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {item.isActive ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAlsoDeleteGoogleEvent(Boolean(item.googleCalendarEventId));
                        setDeleteTarget(item);
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-300 hover:text-red-600 text-slate-500 cursor-pointer"
                      title="Delete scheduled test"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ==================================================================== */}
      {/* 4-STEP PROGRESSIVE TREE WIZARD MODAL (Step -> Next -> Confirm)        */}
      {/* ==================================================================== */}
      {wizardOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Top Stepper */}
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono font-bold text-amber-700 dark:text-[#FACC15]">
                  Step {step} of 4 ·{' '}
                  {step === 1
                    ? 'Choose Test'
                    : step === 2
                    ? 'Date & Google Calendar'
                    : step === 3
                    ? 'Push Notification Timing'
                    : 'Confirm & Publish'}
                </p>
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  {editingSchedule ? 'Update Scheduled Test' : 'Schedule New Test Date'}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeWizard}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close wizard"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Progress Bar */}
            <div className="h-1 bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full bg-[#FACC15] transition-all duration-200"
                style={{ width: `${(step / 4) * 100}%` }}
              />
            </div>

            {/* Step Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 font-medium">
                  {errorMsg}
                </div>
              )}

              {/* STEP 1: TEST & CATEGORY */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Link an Existing Mock Test (optional)
                    </label>
                    <select
                      value={selectedTestId}
                      onChange={(e) => handleSelectTest(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    >
                      <option value="">— Custom test date or announcement —</option>
                      {publishedTests.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.durationMinutes || 60} mins)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Test Name *
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={testTitle}
                      onChange={(e) => setTestTitle(e.target.value)}
                      placeholder="e.g. Sunday All-India UPSC Prelims Mock #4"
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Paid Exam Category *
                      </label>
                      <select
                        value={examCategory}
                        onChange={(e) => {
                          const nextCat = e.target.value as ExamCategory;
                          setExamCategory(nextCat);
                          if (
                            !examLabel.trim() ||
                            Object.values(EXAM_CATEGORY_LABELS).includes(examLabel.trim())
                          ) {
                            setExamLabel(EXAM_CATEGORY_LABELS[nextCat]);
                          }
                        }}
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-semibold"
                      >
                        {ALL_EXAM_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {EXAM_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Short Label
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={examLabel}
                        onChange={(e) => setExamLabel(e.target.value)}
                        placeholder="e.g. UPSC Prelims"
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Syllabus / Short Note (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={320}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="e.g. Polity + Current Affairs. Join 10 mins early."
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              )}

              {/* STEP 2: DATE, TIME & GOOGLE CALENDAR */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Test Date *
                      </label>
                      <input
                        type="date"
                        value={dateVal}
                        onChange={(e) => setDateVal(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Start Time *
                      </label>
                      <input
                        type="time"
                        value={timeVal}
                        onChange={(e) => setTimeVal(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Duration (mins)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={360}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                        className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Google Calendar Sync Choice */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          Sync to Admin Google Calendar
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Creates an official Google Calendar event (students can also save to their
                          own calendar with one click).
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={syncToGoogleCalendar}
                        onClick={() => setSyncToGoogleCalendar((v) => !v)}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                          syncToGoogleCalendar ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            syncToGoogleCalendar ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {syncToGoogleCalendar && !calendarAuth.connected && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Sign in with Google to enable Calendar sync:
                        </p>
                        <GoogleSignInCalendarButton
                          loading={connecting}
                          label="Connect Google"
                          onClick={() => void handleConnect()}
                        />
                      </div>
                    )}

                    {syncToGoogleCalendar && calendarAuth.connected && !editingSchedule && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          Google Calendar Email Invites
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            {
                              id: 'pass_holders' as const,
                              label: 'Pass Holders',
                              count: passHolderEmails.length,
                            },
                            {
                              id: 'all' as const,
                              label: 'All Students',
                              count: allStudentEmails.length,
                            },
                            {
                              id: 'selected' as const,
                              label: 'Custom Emails',
                              count: null,
                            },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setAudience(opt.id)}
                              className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer transition-colors ${
                                audience === opt.id
                                  ? 'border-[#0F172A] dark:border-[#FACC15] bg-amber-50/70 dark:bg-amber-500/10 font-bold text-slate-900 dark:text-white'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <span className="block truncate">{opt.label}</span>
                              {opt.count !== null && (
                                <span className="block text-[10px] font-mono text-slate-500 mt-0.5">
                                  {opt.count} email{opt.count === 1 ? '' : 's'}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>

                        {audience === 'selected' && (
                          <textarea
                            rows={2}
                            value={customEmailsInput}
                            onChange={(e) => setCustomEmailsInput(e.target.value)}
                            placeholder="student1@gmail.com, student2@gmail.com"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* STEP 3: PUSH NOTIFICATION CONTROL */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                        <BellRing className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
                        Send Push Notification?
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Automatically notifies paid{' '}
                        <strong>{EXAM_CATEGORY_LABELS[examCategory]}</strong> students on their
                        phone &amp; website bell.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={pushEnabled}
                      onClick={() => setPushEnabled((v) => !v)}
                      className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                        pushEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          pushEnabled ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {pushEnabled ? (
                    <div className="space-y-3">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        When should the push notification go out?
                      </p>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {PUSH_TIMING_OPTIONS.map((opt) => {
                          const active = pushLeadMinutes === opt.minutes;
                          return (
                            <button
                              key={opt.minutes}
                              type="button"
                              onClick={() => setPushLeadMinutes(opt.minutes)}
                              className={`px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                                active
                                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-transparent'
                                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                              }`}
                            >
                              <span>{opt.shortLabel}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>

                      {pushLeadMinutes > 0 && computedPushSendIso && (
                        <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 space-y-2 text-xs">
                          <p className="font-semibold text-amber-950 dark:text-amber-200">
                            Scheduled delivery:{' '}
                            <span className="font-mono">
                              {formatCalendarDateTime(computedPushSendIso)}
                            </span>
                          </p>
                          <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={alsoSendNow}
                              onChange={(e) => setAlsoSendNow(e.target.checked)}
                              className="h-4 w-4 accent-[#0F172A] rounded"
                            />
                            <span>Also send an instant announcement right now</span>
                          </label>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
                      Push notifications are turned <strong>OFF</strong>. The test date will still
                      appear silently on students&apos; Test Calendar.
                    </p>
                  )}
                </div>
              )}

              {/* STEP 4: CONFIRM & PUBLISH */}
              {step === 4 && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Review every detail below before publishing:
                  </p>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 p-4 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                    <p className="text-sm font-extrabold text-slate-950 dark:text-white">
                      {testTitle}
                    </p>
                    <p>
                      <strong>Push &amp; Portal Audience:</strong> {EXAM_CATEGORY_LABELS[examCategory]} paid
                      pass holders
                    </p>
                    <p>
                      <strong>Test Time:</strong>{' '}
                      <span className="font-mono">{formatCalendarDateTime(computedStartIso)}</span>{' '}
                      ({durationMinutes} mins)
                    </p>
                    <p>
                      <strong>Google Calendar:</strong>{' '}
                      {syncToGoogleCalendar && calendarAuth.connected
                        ? `Sync to ${calendarAuth.email}${
                            !editingSchedule
                              ? ` · Invite Audience: ${
                                  audience === 'all'
                                    ? 'All Students'
                                    : audience === 'pass_holders'
                                    ? `${EXAM_CATEGORY_LABELS[examCategory]} Pass Holders`
                                    : 'Custom Emails'
                                } (${selectedEmails.length} email${
                                  selectedEmails.length === 1 ? '' : 's'
                                })`
                              : ''
                          }`
                        : 'Website calendar only (students can still save to their Google Calendar)'}
                    </p>
                    <p>
                      <strong>Push Notification:</strong>{' '}
                      {pushEnabled
                        ? pushLeadMinutes === 0
                          ? 'Sends immediately on publish'
                          : `Auto-sends ${formatLeadMinutesLabel(pushLeadMinutes)} (${formatCalendarDateTime(
                              computedPushSendIso
                            )})${alsoSendNow ? ' + instant announcement now' : ''}`
                        : 'OFF (no push sent)'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Wizard Footer Navigation */}
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/40">
              {step > 1 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setErrorMsg(null);
                    setStep((s) => (s - 1) as WizardStep);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              ) : (
                <button
                  type="button"
                  onClick={closeWizard}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              )}

              {step < 4 ? (
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                >
                  Next
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmPublish()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Publishing...
                    </>
                  ) : (
                    <>
                      <CalendarCheck className="w-3.5 h-3.5" />
                      {editingSchedule ? 'Confirm & Update' : 'Confirm & Publish'}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal: Delete Calendar Entry */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Delete Scheduled Test?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Remove <strong>{deleteTarget.testTitle}</strong> (
              {formatCalendarDateTime(deleteTarget.scheduledStartIso)}) from the official schedule?
            </p>
            {deleteTarget.googleCalendarEventId && calendarAuth.connected && (
              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoDeleteGoogleEvent}
                  onChange={(e) => setAlsoDeleteGoogleEvent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-red-600"
                />
                <span>
                  Also delete this event from Google Calendar
                  {deleteTarget.invitedCount > 0 ? ' and notify invited students' : ''}.
                </span>
              </label>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

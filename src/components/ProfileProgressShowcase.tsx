import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  Flame,
  ShieldCheck,
  Target,
} from 'lucide-react';
import {
  computeCourseTestProgress,
  computeStudyStreakSummary,
  countTestsThisWeek,
  getDaysUntilDate,
  getDaysUntilSunday,
  getTodayIsoDate,
  loadAccountabilityPrefs,
  saveAccountabilityPrefs,
  type AccountabilityPrefs,
} from '../lib/profileProgress';
import { formatStudyDuration, loadLocalStudySeconds } from '../lib/platformService';
import type { Exam, MockTest, TestAttempt, UpscTreeNode } from '../types/platform';

interface ProfileProgressShowcaseProps {
  uid: string;
  userAttempts: TestAttempt[];
  exams: Exam[];
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
  profileTotalStudySeconds?: number;
  onExploreExams?: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

const WEEKLY_GOAL_OPTIONS = [2, 3, 5, 7, 10] as const;

const COURSE_CARD_STYLES = [
  {
    surface: 'sv-card-indigo',
    title: 'text-indigo-950 dark:text-indigo-100',
    num: 'text-indigo-950 dark:text-white',
    slash: 'text-indigo-500/75 dark:text-indigo-300/70',
    denom: 'text-indigo-700/80 dark:text-indigo-200/75',
    stampOn: 'bg-indigo-600 dark:bg-indigo-400 border-indigo-700/40 dark:border-indigo-300/50',
    stampOff: 'bg-indigo-950/[0.06] dark:bg-white/[0.07] border-indigo-900/15 dark:border-white/15',
    action: 'text-indigo-800 dark:text-indigo-300 hover:text-indigo-950 dark:hover:text-white',
  },
  {
    surface: 'sv-card-teal',
    title: 'text-emerald-950 dark:text-emerald-100',
    num: 'text-emerald-950 dark:text-white',
    slash: 'text-emerald-600/75 dark:text-emerald-300/70',
    denom: 'text-emerald-800/75 dark:text-emerald-200/75',
    stampOn: 'bg-emerald-600 dark:bg-emerald-400 border-emerald-700/40 dark:border-emerald-300/50',
    stampOff: 'bg-emerald-950/[0.06] dark:bg-white/[0.07] border-emerald-900/15 dark:border-white/15',
    action: 'text-emerald-800 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-white',
  },
  {
    surface: 'sv-card-warm',
    title: 'text-amber-950 dark:text-amber-100',
    num: 'text-amber-950 dark:text-white',
    slash: 'text-amber-600/80 dark:text-amber-300/70',
    denom: 'text-amber-800/75 dark:text-amber-200/75',
    stampOn: 'bg-amber-600 dark:bg-amber-400 border-amber-700/40 dark:border-amber-300/50',
    stampOff: 'bg-amber-950/[0.06] dark:bg-white/[0.07] border-amber-900/15 dark:border-white/15',
    action: 'text-amber-900 dark:text-amber-300 hover:text-amber-950 dark:hover:text-white',
  },
  {
    surface: 'sv-card-coral',
    title: 'text-rose-950 dark:text-rose-100',
    num: 'text-rose-950 dark:text-white',
    slash: 'text-rose-500/80 dark:text-rose-300/70',
    denom: 'text-rose-800/75 dark:text-rose-200/75',
    stampOn: 'bg-rose-600 dark:bg-rose-400 border-rose-700/40 dark:border-rose-300/50',
    stampOff: 'bg-rose-950/[0.06] dark:bg-white/[0.07] border-rose-900/15 dark:border-white/15',
    action: 'text-rose-800 dark:text-rose-300 hover:text-rose-950 dark:hover:text-white',
  },
] as const;

const SEAL_NOTCH_COUNT = 24;

export const ProfileProgressShowcase: React.FC<ProfileProgressShowcaseProps> = ({
  uid,
  userAttempts,
  exams,
  tests,
  upscNodes,
  profileTotalStudySeconds = 0,
  onExploreExams,
  onNotify,
}) => {
  const [prefs, setPrefs] = useState<AccountabilityPrefs>(() => loadAccountabilityPrefs(uid));
  const [editingTarget, setEditingTarget] = useState(false);
  const [draftExamName, setDraftExamName] = useState(prefs.targetExamName);
  const [draftExamDate, setDraftExamDate] = useState(prefs.targetExamDate);

  useEffect(() => {
    const loaded = loadAccountabilityPrefs(uid);
    setPrefs(loaded);
    setDraftExamName(loaded.targetExamName);
    setDraftExamDate(loaded.targetExamDate);
  }, [uid]);

  const updatePrefs = (next: AccountabilityPrefs) => {
    setPrefs(next);
    saveAccountabilityPrefs(uid, next);
  };

  const courseProgress = useMemo(
    () => computeCourseTestProgress(userAttempts, exams, tests, upscNodes),
    [userAttempts, exams, tests, upscNodes]
  );

  const streak = useMemo(() => computeStudyStreakSummary(userAttempts), [userAttempts]);
  const thisWeekTests = useMemo(() => countTestsThisWeek(userAttempts), [userAttempts]);
  const daysUntilSunday = getDaysUntilSunday();
  const totalStudySeconds = Math.max(profileTotalStudySeconds, loadLocalStudySeconds(uid));

  // How many notches to light up on the circular streak seal
  const milestoneSpan = Math.max(1, streak.nextMilestoneDays - streak.milestoneStartDays);
  const milestoneFillRatio =
    streak.currentStreakDays <= 0
      ? 0
      : Math.min(1, Math.max(0.08, (streak.currentStreakDays - streak.milestoneStartDays) / milestoneSpan));
  const litNotches =
    streak.currentStreakDays >= streak.nextMilestoneDays
      ? SEAL_NOTCH_COUNT
      : Math.round(milestoneFillRatio * SEAL_NOTCH_COUNT);

  const weeklyRemaining = Math.max(0, prefs.weeklyGoalTests - thisWeekTests);
  const targetDaysLeft = prefs.targetExamDate ? getDaysUntilDate(prefs.targetExamDate) : null;
  const requiredWeeklyPace =
    targetDaysLeft !== null && targetDaysLeft > 0 && courseProgress.overallRemaining > 0
      ? Math.max(1, Math.ceil((courseProgress.overallRemaining / targetDaysLeft) * 7))
      : null;

  const handleSaveTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draftExamName.trim().slice(0, 48);
    updatePrefs({
      ...prefs,
      targetExamName: cleanName,
      targetExamDate: draftExamDate,
    });
    setEditingTarget(false);
    onNotify?.('Exam target saved.', 'success');
  };

  const handleToggleIntegrityPledge = () => {
    if (prefs.pledgeSignedAt) {
      updatePrefs({ ...prefs, pledgeSignedAt: null });
      return;
    }
    const todayIso = getTodayIsoDate();
    updatePrefs({ ...prefs, pledgeSignedAt: todayIso });
    onNotify?.('Integrity promise signed for your study routine.', 'success');
  };

  const visibleCourses = courseProgress.courses;

  return (
    <div className="space-y-5">
      {/* Row 1: Overall + Course Slash Totals alongside Continuous Study Streak Seal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Editorial Slash Progress Deck */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-5 py-1">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Overall Tests Completed
              </p>
              <div className="flex items-baseline gap-1.5 font-mono tabular-nums leading-none">
                <span className="text-4xl sm:text-5xl font-bold text-slate-900 dark:text-white tracking-tight">
                  {courseProgress.totalTaken}
                </span>
                <span
                  aria-hidden="true"
                  className="text-3xl sm:text-4xl font-light text-amber-600 dark:text-[#FACC15] -rotate-6 inline-block px-0.5"
                >
                  /
                </span>
                <span className="text-2xl sm:text-3xl font-semibold text-slate-500 dark:text-slate-400">
                  {courseProgress.totalAvailable}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                {courseProgress.totalAvailable === 0
                  ? 'No published tests available yet.'
                  : courseProgress.overallRemaining === 0
                  ? 'Every published test completed.'
                  : `${courseProgress.overallRemaining} ${courseProgress.overallRemaining === 1 ? 'test' : 'tests'} left across ${visibleCourses.length} ${visibleCourses.length === 1 ? 'course' : 'courses'}`}
                {totalStudySeconds > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums font-medium text-slate-700 dark:text-slate-300">
                      {formatStudyDuration(totalStudySeconds)} studied
                    </span>
                  </>
                )}
              </p>
            </div>

            {onExploreExams && courseProgress.overallRemaining > 0 && (
              <button
                type="button"
                onClick={onExploreExams}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-[#0F172A] text-[#FACC15] hover:bg-slate-800 dark:bg-[#FACC15] dark:text-[#0F172A] dark:hover:bg-[#EAB308] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Open Exams</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Per-Course Slash Tiles */}
          {visibleCourses.length === 0 ? (
            <div className="pt-4 border-t border-[var(--sv-border)]/70 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Start your first exam test to see course-by-course progress here.
              </p>
              {onExploreExams && (
                <button
                  type="button"
                  onClick={onExploreExams}
                  className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Browse exams
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-[var(--sv-border)]/70">
              {visibleCourses.map((course, idx) => {
                const style = COURSE_CARD_STYLES[idx % COURSE_CARD_STYLES.length];
                const showDiscreteStamps = course.totalCount > 0 && course.totalCount <= 12;
                const fillRatio =
                  course.totalCount > 0
                    ? Math.min(100, Math.round((course.takenCount / course.totalCount) * 100))
                    : 0;

                return (
                  <div
                    key={course.key}
                    className={`${style.surface} p-4 flex flex-col justify-between gap-3`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-sm font-bold leading-snug truncate ${style.title}`}>
                        {course.title}
                      </p>
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300/80 whitespace-nowrap shrink-0 tabular-nums">
                        {course.isComplete
                          ? 'Done'
                          : course.takenCount === 0
                          ? 'Not started'
                          : `${course.remainingCount} left`}
                      </span>
                    </div>

                    <div className="flex items-end justify-between gap-3">
                      <div className="flex items-baseline gap-1 font-mono tabular-nums leading-none">
                        <span className={`text-3xl font-bold ${style.num}`}>
                          {course.takenCount}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`text-2xl font-light -rotate-6 inline-block ${style.slash}`}
                        >
                          /
                        </span>
                        <span className={`text-lg font-semibold ${style.denom}`}>
                          {course.totalCount}
                        </span>
                      </div>

                      {onExploreExams && (
                        <button
                          type="button"
                          onClick={onExploreExams}
                          className={`inline-flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${style.action}`}
                        >
                          <span>{course.isComplete ? 'Revisit' : course.takenCount > 0 ? 'Continue' : 'Start'}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Discrete stamp slots (not a graph) — tactile count of completed vs open tests */}
                    {showDiscreteStamps ? (
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        aria-label={`${course.takenCount} of ${course.totalCount} tests completed in ${course.title}`}
                      >
                        {Array.from({ length: course.totalCount }).map((_, slotIdx) => {
                          const done = slotIdx < course.takenCount;
                          return (
                            <span
                              key={slotIdx}
                              className={`h-2.5 flex-1 min-w-[10px] max-w-[26px] rounded-[4px] border transition-colors ${
                                done ? style.stampOn : style.stampOff
                              }`}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        className={`h-2 w-full rounded-full overflow-hidden border ${style.stampOff}`}
                        aria-label={`${course.takenCount} of ${course.totalCount} tests completed in ${course.title}`}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${style.stampOn}`}
                          style={{ width: `${fillRatio}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Unique Continuous Study Days Seal + 7-Day Passport Stamp Ribbon */}
        <div className="lg:col-span-5 sv-card-amber p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex items-center gap-4">
            {/* Tactile radial sunburst compass seal — no graphs */}
            <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
              <svg
                viewBox="0 0 120 120"
                className="w-full h-full"
                aria-hidden="true"
              >
                {Array.from({ length: SEAL_NOTCH_COUNT }).map((_, i) => {
                  const angleDeg = (i / SEAL_NOTCH_COUNT) * 360 - 90;
                  const rad = (angleDeg * Math.PI) / 180;
                  const r1 = 44;
                  const r2 = i % 3 === 0 ? 55 : 51;
                  const x1 = 60 + Math.cos(rad) * r1;
                  const y1 = 60 + Math.sin(rad) * r1;
                  const x2 = 60 + Math.cos(rad) * r2;
                  const y2 = 60 + Math.sin(rad) * r2;
                  const isLit = i < litNotches;
                  return (
                    <line
                      key={i}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      strokeWidth={i % 3 === 0 ? 3.5 : 2.5}
                      strokeLinecap="round"
                      className={
                        isLit
                          ? 'stroke-amber-600 dark:stroke-[#FACC15]'
                          : 'stroke-amber-900/15 dark:stroke-amber-100/15'
                      }
                    />
                  );
                })}
                <circle
                  cx="60"
                  cy="60"
                  r="38"
                  className="fill-amber-50/90 dark:fill-slate-950/70 stroke-amber-700/25 dark:stroke-[#FACC15]/35"
                  strokeWidth="1.5"
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <Flame
                  className={`w-4 h-4 mb-0.5 ${
                    streak.currentStreakDays > 0
                      ? 'text-amber-600 dark:text-[#FACC15]'
                      : 'text-amber-900/35 dark:text-amber-200/35'
                  }`}
                />
                <span className="text-2xl font-mono font-bold leading-none text-amber-950 dark:text-white tabular-nums">
                  {streak.currentStreakDays}
                </span>
                <span className="text-[10px] font-semibold text-amber-900/75 dark:text-amber-200/80 mt-0.5">
                  {streak.currentStreakDays === 1 ? 'day' : 'days'}
                </span>
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <p className="text-sm font-bold text-amber-950 dark:text-amber-50">
                Continuous Study Streak
              </p>
              <p className="text-xs text-amber-900/80 dark:text-amber-100/75 leading-relaxed">
                {streak.currentStreakDays === 0
                  ? 'Take one test today to start Day 1.'
                  : streak.studiedToday
                  ? `Today is stamped. Return tomorrow for Day ${streak.currentStreakDays + 1}.`
                  : `Take a test today to keep your ${streak.currentStreakDays}-day streak alive.`}
              </p>
              <div className="text-xs text-amber-900/75 dark:text-amber-200/75 tabular-nums pt-0.5">
                <span>Best: {streak.longestStreakDays}d</span>
                <span aria-hidden="true"> · </span>
                <span>{streak.totalActiveDays} active days</span>
              </div>
            </div>
          </div>

          {/* 7-Day Attendance Stamp Ribbon */}
          <div className="space-y-2.5 pt-4 border-t border-amber-900/15 dark:border-amber-200/15">
            <div className="flex items-center justify-between text-xs text-amber-900/80 dark:text-amber-200/80">
              <span className="font-semibold">Last 7 Days</span>
              <span className="tabular-nums">
                {streak.daysToNextMilestone === 0
                  ? `${streak.nextMilestoneDays}-day milestone reached`
                  : `${streak.daysToNextMilestone}d to ${streak.nextMilestoneDays}-day seal`}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {streak.last7Days.map((day) => (
                <div
                  key={day.dayKey}
                  className="flex flex-col items-center gap-1"
                >
                  <div
                    title={
                      day.studied
                        ? `Studied on ${day.dayKey}`
                        : day.isToday
                        ? 'Today — not stamped yet'
                        : `No test on ${day.dayKey}`
                    }
                    className={`w-full aspect-square max-w-[40px] rounded-xl flex items-center justify-center transition-transform ${
                      day.studied
                        ? 'bg-amber-600 dark:bg-[#FACC15] text-white dark:text-[#0F172A] shadow-sm -rotate-2'
                        : day.isToday
                        ? 'border-2 border-dashed border-amber-600/70 dark:border-[#FACC15]/70 bg-amber-500/10 text-amber-900 dark:text-[#FACC15]'
                        : 'border border-amber-900/15 dark:border-amber-100/15 bg-amber-950/[0.04] dark:bg-white/[0.04] text-amber-900/40 dark:text-amber-100/35'
                    }`}
                  >
                    {day.studied ? (
                      <Check className="w-4 h-4 stroke-[3]" />
                    ) : (
                      <span className="text-[11px] font-mono font-semibold tabular-nums">
                        {day.dayNum}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[11px] leading-none ${
                      day.isToday
                        ? 'font-bold text-amber-950 dark:text-[#FACC15]'
                        : 'font-medium text-amber-900/70 dark:text-amber-100/65'
                    }`}
                  >
                    {day.isToday ? 'Now' : day.weekdayShort}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Two Accountability Commitments */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
        {/* Weekly Test Pledge */}
        <div className="sv-card-teal p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900/85 dark:text-emerald-200/85">
                <Target className="w-3.5 h-3.5" />
                <span>Weekly Test Pledge</span>
              </div>
              <div className="flex items-baseline gap-1 font-mono tabular-nums leading-none">
                <span className="text-3xl font-bold text-emerald-950 dark:text-white">
                  {thisWeekTests}
                </span>
                <span aria-hidden="true" className="text-2xl font-light text-emerald-600/80 dark:text-emerald-300/70 -rotate-6 inline-block">
                  /
                </span>
                <span className="text-xl font-semibold text-emerald-800/75 dark:text-emerald-200/75">
                  {prefs.weeklyGoalTests}
                </span>
                <span className="text-xs font-sans font-medium text-emerald-900/70 dark:text-emerald-200/70 ml-1">
                  this week
                </span>
              </div>
            </div>

            {/* Interactive target selector */}
            <div
              role="group"
              aria-label="Weekly test target"
              className="flex items-center gap-1 p-1 rounded-lg bg-emerald-950/[0.06] dark:bg-slate-950/50"
            >
              {WEEKLY_GOAL_OPTIONS.map((goal) => {
                const active = prefs.weeklyGoalTests === goal;
                return (
                  <button
                    key={goal}
                    type="button"
                    onClick={() => updatePrefs({ ...prefs, weeklyGoalTests: goal })}
                    className={`min-w-[30px] h-7 px-2 text-xs font-mono font-bold rounded-md transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-emerald-700 text-white dark:bg-emerald-400 dark:text-[#0F172A]'
                        : 'text-emerald-900/75 dark:text-emerald-200/75 hover:text-emerald-950 dark:hover:text-white'
                    }`}
                  >
                    {goal}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pledge stamp slots */}
          <div className="flex flex-wrap items-center gap-2">
            {Array.from({ length: prefs.weeklyGoalTests }).map((_, i) => {
              const stamped = i < thisWeekTests;
              return (
                <div
                  key={i}
                  className={`h-8 flex-1 min-w-[26px] max-w-[44px] rounded-lg flex items-center justify-center border transition-colors ${
                    stamped
                      ? 'bg-emerald-600 dark:bg-emerald-400 border-emerald-700/30 dark:border-emerald-300/40 text-white dark:text-[#0F172A]'
                      : 'bg-emerald-950/[0.05] dark:bg-white/[0.05] border-emerald-900/15 dark:border-emerald-100/15 text-emerald-900/35 dark:text-emerald-100/30'
                  }`}
                >
                  {stamped ? (
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums">{i + 1}</span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-emerald-900/80 dark:text-emerald-100/80">
              {weeklyRemaining === 0
                ? 'Weekly pledge met. Stay consistent next week.'
                : `${weeklyRemaining} ${weeklyRemaining === 1 ? 'test' : 'tests'} left ${
                    daysUntilSunday === 0 ? 'today' : `before Sunday (${daysUntilSunday}d left)`
                  }`}
            </span>
            {onExploreExams && weeklyRemaining > 0 && (
              <button
                type="button"
                onClick={onExploreExams}
                className="font-bold text-emerald-900 dark:text-emerald-300 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>Take a test</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Exam Target Countdown & Integrity Promise */}
        <div className="sv-card-indigo p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900/85 dark:text-indigo-200/85">
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Exam Target &amp; Promise</span>
              </div>
              {!editingTarget && (
                <div className="space-y-0.5">
                  {targetDaysLeft !== null ? (
                    <>
                      <div className="flex items-baseline gap-2 leading-none">
                        <span className="text-3xl font-mono font-bold text-indigo-950 dark:text-white tabular-nums">
                          {targetDaysLeft > 0 ? targetDaysLeft : 0}
                        </span>
                        <span className="text-xs font-semibold text-indigo-900/75 dark:text-indigo-200/80">
                          {targetDaysLeft > 0
                            ? `${targetDaysLeft === 1 ? 'day' : 'days'} left${
                                prefs.targetExamName ? ` · ${prefs.targetExamName}` : ''
                              }`
                            : targetDaysLeft === 0
                            ? `Exam day${prefs.targetExamName ? ` · ${prefs.targetExamName}` : ''}`
                            : `Date passed${prefs.targetExamName ? ` · ${prefs.targetExamName}` : ''}`}
                        </span>
                      </div>
                      {requiredWeeklyPace !== null && (
                        <p className="text-xs text-indigo-900/75 dark:text-indigo-200/75 tabular-nums pt-0.5">
                          Pace needed: about {requiredWeeklyPace} {requiredWeeklyPace === 1 ? 'test' : 'tests'} / week to finish remaining tests.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                      Set your exam date to track your daily countdown
                    </p>
                  )}
                </div>
              )}
            </div>

            {!editingTarget && (
              <button
                type="button"
                onClick={() => {
                  setDraftExamName(prefs.targetExamName);
                  setDraftExamDate(prefs.targetExamDate);
                  setEditingTarget(true);
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-900/20 dark:border-indigo-200/25 text-indigo-900 dark:text-indigo-200 hover:bg-indigo-950/[0.06] dark:hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {prefs.targetExamDate ? 'Edit' : 'Set Date'}
              </button>
            )}
          </div>

          {editingTarget && (
            <form onSubmit={handleSaveTarget} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={draftExamName}
                  onChange={(e) => setDraftExamName(e.target.value)}
                  maxLength={48}
                  placeholder="Exam name (e.g. IBPS PO)"
                  className="h-9 px-3 text-xs rounded-lg bg-white/90 dark:bg-slate-950/70 text-slate-900 dark:text-white border border-indigo-900/20 dark:border-indigo-300/25 focus:outline-none focus:border-indigo-500"
                />
                <input
                  type="date"
                  value={draftExamDate}
                  min={getTodayIsoDate()}
                  onChange={(e) => setDraftExamDate(e.target.value)}
                  className="h-9 px-3 text-xs font-mono rounded-lg bg-white/90 dark:bg-slate-950/70 text-slate-900 dark:text-white border border-indigo-900/20 dark:border-indigo-300/25 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTarget(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-indigo-900/75 dark:text-indigo-200/75 hover:text-indigo-950 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-bold rounded-lg bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-400 dark:hover:bg-indigo-300 text-white dark:text-[#0F172A] transition-colors cursor-pointer"
                >
                  Save Target
                </button>
              </div>
            </form>
          )}

          {/* Self-Check Test Integrity Promise */}
          <div className="pt-3 border-t border-indigo-900/15 dark:border-indigo-200/15 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleToggleIntegrityPledge}
              aria-pressed={Boolean(prefs.pledgeSignedAt)}
              className="flex items-center gap-2.5 text-left cursor-pointer group min-w-0"
            >
              <span
                className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                  prefs.pledgeSignedAt
                    ? 'bg-indigo-700 dark:bg-indigo-400 border-indigo-800/30 dark:border-indigo-300/40 text-white dark:text-[#0F172A]'
                    : 'bg-white/60 dark:bg-slate-950/40 border-indigo-900/25 dark:border-indigo-200/25 text-transparent group-hover:border-indigo-600'
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </span>
              <span className="text-xs text-indigo-950 dark:text-indigo-100 leading-snug">
                I promise to finish every test I start honestly.
              </span>
            </button>

            {prefs.pledgeSignedAt && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800 dark:text-indigo-300 whitespace-nowrap shrink-0 tabular-nums">
                <ShieldCheck className="w-3.5 h-3.5" />
                Signed
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

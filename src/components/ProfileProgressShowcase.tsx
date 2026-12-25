import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Flame,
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

export const ProfileProgressShowcase: React.FC<ProfileProgressShowcaseProps> = ({
  uid,
  userAttempts,
  exams,
  tests,
  upscNodes,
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
  const weeklyRemaining = Math.max(0, prefs.weeklyGoalTests - thisWeekTests);
  const targetDaysLeft = prefs.targetExamDate ? getDaysUntilDate(prefs.targetExamDate) : null;

  const handleSaveTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draftExamName.trim().slice(0, 48);
    updatePrefs({
      ...prefs,
      targetExamName: cleanName,
      targetExamDate: draftExamDate,
    });
    setEditingTarget(false);
    onNotify?.('Exam date saved.', 'success');
  };

  const visibleCourses = courseProgress.courses;

  return (
    <div className="space-y-4">
      {/* Study Streak */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                streak.currentStreakDays > 0
                  ? 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-[#FACC15]'
                  : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
              }`}
            >
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {streak.currentStreakDays === 0
                  ? 'No streak yet'
                  : `${streak.currentStreakDays}-day streak`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {streak.currentStreakDays === 0
                  ? 'Finish a test today to start your streak.'
                  : streak.studiedToday
                  ? 'Done for today. Come back tomorrow!'
                  : 'Take a test today to keep going.'}
              </p>
            </div>
          </div>

          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            Best: {streak.longestStreakDays} {streak.longestStreakDays === 1 ? 'day' : 'days'}
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          {streak.last7Days.map((day) => (
            <div key={day.dayKey} className="flex flex-col items-center gap-1.5">
              <div
                title={
                  day.studied
                    ? `Studied on ${day.dayKey}`
                    : day.isToday
                    ? 'Today'
                    : `No test on ${day.dayKey}`
                }
                className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                  day.studied
                    ? 'bg-emerald-600 text-white dark:bg-emerald-500'
                    : day.isToday
                    ? 'border-2 border-dashed border-amber-500 text-amber-700 dark:text-[#FACC15]'
                    : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                }`}
              >
                {day.studied ? <Check className="w-4 h-4 stroke-[2.5]" /> : day.dayNum}
              </div>
              <span
                className={`text-[11px] leading-none ${
                  day.isToday
                    ? 'font-semibold text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {day.isToday ? 'Today' : day.weekdayShort}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Course Progress */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Your Progress</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {courseProgress.totalAvailable === 0
                ? 'No tests available yet.'
                : `${courseProgress.totalTaken} of ${courseProgress.totalAvailable} tests done`}
            </p>
          </div>

          {onExploreExams && courseProgress.overallRemaining > 0 && (
            <button
              type="button"
              onClick={onExploreExams}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-[#FACC15] hover:underline cursor-pointer whitespace-nowrap"
            >
              <span>Go to Exams</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {visibleCourses.length === 0 ? (
          <div className="px-5 py-6 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Take your first test to track progress here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleCourses.map((course) => {
              const percent =
                course.totalCount > 0
                  ? Math.min(100, Math.round((course.takenCount / course.totalCount) * 100))
                  : 0;

              return (
                <div key={course.key} className="px-5 py-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {course.title}
                    </span>
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {course.takenCount} / {course.totalCount}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        course.isComplete
                          ? 'bg-emerald-600 dark:bg-emerald-400'
                          : 'bg-[#0F172A] dark:bg-[#FACC15]'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {course.isComplete
                        ? 'All done'
                        : course.takenCount === 0
                        ? 'Not started yet'
                        : `${course.remainingCount} left`}
                    </span>
                    {onExploreExams && (
                      <button
                        type="button"
                        onClick={onExploreExams}
                        className="font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
                      >
                        {course.isComplete ? 'Practice again' : course.takenCount > 0 ? 'Continue' : 'Start'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Simple Study Goals */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {/* Weekly Goal */}
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Target className="w-4 h-4 text-slate-500 dark:text-slate-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Weekly Goal: {thisWeekTests} of {prefs.weeklyGoalTests} tests
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {weeklyRemaining === 0
                  ? 'Goal reached for this week!'
                  : `${weeklyRemaining} more ${
                      daysUntilSunday === 0 ? 'today' : `in ${daysUntilSunday} days`
                    }`}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Tests per week"
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-start sm:self-center"
          >
            {WEEKLY_GOAL_OPTIONS.map((goal) => {
              const active = prefs.weeklyGoalTests === goal;
              return (
                <button
                  key={goal}
                  type="button"
                  onClick={() => updatePrefs({ ...prefs, weeklyGoalTests: goal })}
                  className={`min-w-[32px] h-7 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {goal}
                </button>
              );
            })}
          </div>
        </div>

        {/* Exam Date Countdown */}
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {targetDaysLeft !== null
                    ? prefs.targetExamName || 'Exam Countdown'
                    : 'Exam Date'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {targetDaysLeft !== null
                    ? targetDaysLeft > 0
                      ? `${targetDaysLeft} ${targetDaysLeft === 1 ? 'day' : 'days'} left`
                      : targetDaysLeft === 0
                      ? 'Today is exam day'
                      : 'Date has passed'
                    : 'Add your exam date to see days left.'}
                </p>
              </div>
            </div>

            {!editingTarget && (
              <button
                type="button"
                onClick={() => {
                  setDraftExamName(prefs.targetExamName);
                  setDraftExamDate(prefs.targetExamDate);
                  setEditingTarget(true);
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                {prefs.targetExamDate ? 'Change' : 'Set Date'}
              </button>
            )}
          </div>

          {editingTarget && (
            <form onSubmit={handleSaveTarget} className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={draftExamName}
                  onChange={(e) => setDraftExamName(e.target.value)}
                  maxLength={48}
                  placeholder="Exam name (e.g. SBI Clerk)"
                  className="h-9 px-3 text-xs rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#EAB308]"
                />
                <input
                  type="date"
                  value={draftExamDate}
                  min={getTodayIsoDate()}
                  onChange={(e) => setDraftExamDate(e.target.value)}
                  className="h-9 px-3 text-xs rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#EAB308]"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTarget(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] transition-colors cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
};

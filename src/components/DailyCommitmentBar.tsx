import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  Flame,
  SlidersHorizontal,
  Target,
  X,
} from 'lucide-react';
import {
  STUDY_SLOT_OPTIONS,
  computeDailyCommitmentSnapshot,
  computeRecallReviewQueue,
  loadDailyCommitmentSettings,
  pickNextPendingTestNode,
  saveDailyCommitmentSettings,
  type DailyCommitmentSettings,
} from '../lib/dailyCommitment';
import { loadActiveRecallHistory } from '../lib/activeRecallService';
import type {
  ActiveRecallGame,
  TestAttempt,
  UpscTreeNode,
  UserProfile,
} from '../types/platform';

interface DailyCommitmentBarProps {
  userId?: string | null;
  profile?: UserProfile | null;
  isAdmin?: boolean;
  attempts: TestAttempt[];
  upscNodes: UpscTreeNode[];
  activeRecallGames: ActiveRecallGame[];
  onStartTest: (testNode: UpscTreeNode) => void;
  onOpenTestSeries: () => void;
  onOpenActiveRecall: () => void;
}

export const DailyCommitmentBar: React.FC<DailyCommitmentBarProps> = ({
  userId,
  profile,
  isAdmin = false,
  attempts,
  upscNodes,
  activeRecallGames,
  onStartTest,
  onOpenTestSeries,
  onOpenActiveRecall,
}) => {
  const [settings, setSettings] = useState<DailyCommitmentSettings>(() =>
    loadDailyCommitmentSettings(userId)
  );
  const [editing, setEditing] = useState(false);
  const [draftTestTarget, setDraftTestTarget] = useState(settings.dailyTestTarget);
  const [draftRecallTarget, setDraftRecallTarget] = useState(settings.dailyRecallTarget);
  const [draftSlot, setDraftSlot] = useState(settings.studySlotLabel);

  const recallHistory = useMemo(() => loadActiveRecallHistory(userId), [userId]);

  const snapshot = useMemo(
    () => computeDailyCommitmentSnapshot(attempts, recallHistory, userId, profile, settings),
    [attempts, recallHistory, userId, profile, settings]
  );

  const recallQueue = useMemo(
    () => computeRecallReviewQueue(activeRecallGames, recallHistory),
    [activeRecallGames, recallHistory]
  );

  const nextTestNode = useMemo(
    () =>
      pickNextPendingTestNode(upscNodes, attempts, {
        pledgedTestId: settings.pledgedTestId,
        pledgedForDate: settings.pledgedForDate,
        isAdmin,
      }),
    [upscNodes, attempts, settings.pledgedTestId, settings.pledgedForDate, isAdmin]
  );

  const hasActivePledgeToday = Boolean(
    settings.pledgedTestId &&
      settings.pledgedTestTitle &&
      settings.pledgedForDate &&
      settings.pledgedForDate <= snapshot.todayKey &&
      nextTestNode?.id === settings.pledgedTestId
  );

  const handleOpenEdit = () => {
    setDraftTestTarget(settings.dailyTestTarget);
    setDraftRecallTarget(settings.dailyRecallTarget);
    setDraftSlot(settings.studySlotLabel);
    setEditing(true);
  };

  const handleSaveTarget = () => {
    const saved = saveDailyCommitmentSettings(userId, {
      ...settings,
      dailyTestTarget: draftTestTarget,
      dailyRecallTarget: draftRecallTarget,
      studySlotLabel: draftSlot,
    });
    setSettings(saved);
    setEditing(false);
  };

  const handleTakeDailyTest = () => {
    if (nextTestNode) {
      onStartTest(nextTestNode);
    } else {
      onOpenTestSeries();
    }
  };

  const dueCount = recallQueue.dueToday.length;

  return (
    <section
      aria-label="Daily Study Commitment"
      className="max-w-4xl mx-auto w-full rounded-3xl border border-[#E6E2D8] dark:border-[#35393D] bg-white dark:bg-[#272A2D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-6 sm:p-7 space-y-5"
    >
      {/* Top Row: Streak & 7-Day Discipline Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#E6E2D8]/80 dark:border-[#35393D]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#646A73] dark:text-[#A5A198]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
              <Flame
                className={`w-4 h-4 ${
                  snapshot.streakDays > 0
                    ? 'text-[#D98A6C]'
                    : 'text-[#9B978E]'
                }`}
              />
              <span className="font-mono tabular-nums">
                {snapshot.streakDays > 0
                  ? `${snapshot.streakDays}-Day Streak`
                  : 'Day 0 · Start Your Streak'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              Daily Slot {settings.studySlotLabel}
            </span>
            {snapshot.longestStreakDays > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Best {snapshot.longestStreakDays}d
                </span>
              </>
            )}
          </div>

          {snapshot.allTodayDone ? (
            <p className="text-sm font-semibold text-[#4A7C59] dark:text-[#87B596]">
              Today&apos;s routine is locked in. See you tomorrow at {settings.studySlotLabel}.
            </p>
          ) : snapshot.streakAtRisk ? (
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#B86A4D] dark:text-[#E29B7F]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Streak at risk — finish 1 test or recall drill before midnight to protect your{' '}
                {snapshot.streakDays}-day run.
              </span>
            </p>
          ) : (
            <p className="text-sm text-[#646A73] dark:text-[#A5A198]">
              Show up daily: {settings.dailyTestTarget} mock{' '}
              {settings.dailyTestTarget === 1 ? 'test' : 'tests'} + {settings.dailyRecallTarget}{' '}
              active recall {settings.dailyRecallTarget === 1 ? 'drill' : 'drills'}.
            </p>
          )}
        </div>

        {/* 7-Day Consistency Squares + Target Edit */}
        <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
          <div className="flex items-center gap-1.5" aria-label="Last 7 days consistency">
            {snapshot.last7Days.map((day) => {
              const cellStyle =
                day.status === 'both'
                  ? 'bg-[#4A7C59] text-white border-[#4A7C59]'
                  : day.status === 'test_only' || day.status === 'recall_only'
                  ? 'bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] border-[#4A7C59]/35'
                  : day.isToday
                  ? 'bg-[#FAF9F6] dark:bg-[#1E2022] text-[#2A2D34] dark:text-[#E8E6E1] border-dashed border-[#4A7C59]'
                  : 'bg-[#F3F1EC] dark:bg-[#1E2022] text-[#8E949D] border-[#E6E2D8] dark:border-[#35393D]';

              const statusText =
                day.status === 'both'
                  ? 'Test & Recall done'
                  : day.status === 'test_only'
                  ? `${day.testsCount} test done`
                  : day.status === 'recall_only'
                  ? `${day.recallsCount} recall done`
                  : day.isToday
                  ? 'Today pending'
                  : 'Missed';

              return (
                <div
                  key={day.dateKey}
                  title={`${day.weekdayShort} (${day.dateKey}): ${statusText}`}
                  className="flex flex-col items-center gap-1"
                >
                  <div
                    className={`w-7 h-7 rounded-full border flex items-center justify-center text-[11px] font-mono font-semibold tabular-nums ${cellStyle}`}
                  >
                    {day.status === 'both' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      day.weekdayShort.slice(0, 1)
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => (editing ? setEditing(false) : handleOpenEdit())}
            className="inline-flex items-center gap-1 rounded-full bg-[#F3F1EC] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] px-3 py-1.5 text-xs font-semibold text-[#646A73] hover:text-[#2A2D34] dark:text-[#A5A198] dark:hover:text-[#E8E6E1] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {editing ? <X className="w-3.5 h-3.5" /> : <SlidersHorizontal className="w-3.5 h-3.5" />}
            <span>{editing ? 'Close' : 'Target'}</span>
          </button>
        </div>
      </div>

      {/* Inline Daily Target Editor */}
      {editing && (
        <div className="pb-5 border-b border-[#E6E2D8]/80 dark:border-[#35393D] grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#646A73] dark:text-[#B8B4AC]">
              Daily Mock Tests
            </label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDraftTestTarget(n)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-mono font-semibold cursor-pointer transition-colors ${
                    draftTestTarget === n
                      ? 'bg-[#4A7C59] text-white'
                      : 'bg-[#F3F1EC] dark:bg-[#1E2022] text-[#646A73] dark:text-[#B8B4AC]'
                  }`}
                >
                  {n}/day
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#646A73] dark:text-[#B8B4AC]">
              Daily Active Recall Drills
            </label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDraftRecallTarget(n)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-mono font-semibold cursor-pointer transition-colors ${
                    draftRecallTarget === n
                      ? 'bg-[#4A7C59] text-white'
                      : 'bg-[#F3F1EC] dark:bg-[#1E2022] text-[#646A73] dark:text-[#B8B4AC]'
                  }`}
                >
                  {n}/day
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <label className="block text-xs font-semibold text-[#646A73] dark:text-[#B8B4AC]">
                Daily Study Slot
              </label>
              <select
                value={draftSlot}
                onChange={(e) => setDraftSlot(e.target.value)}
                className="w-full px-3.5 py-1.5 rounded-full border border-[#E6E2D8] dark:border-[#35393D] bg-[#FAF9F6] dark:bg-[#1E2022] text-xs font-semibold text-[#2A2D34] dark:text-[#E8E6E1]"
              >
                {STUDY_SLOT_OPTIONS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleSaveTarget}
              className="px-4 py-2 rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Bottom Row: Today's Two Concrete Actions (Mock Test + Active Recall) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:divide-x md:divide-[#E6E2D8]/80 dark:md:divide-[#35393D]">
        {/* Step 1: Daily Test Series Commitment */}
        <div className="flex items-center justify-between gap-3 md:pr-5">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                snapshot.testGoalDone
                  ? 'bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596]'
                  : 'bg-[#EDF2F6] dark:bg-[#27313A] text-[#526D82] dark:text-[#A6BDD0]'
              }`}
            >
              {snapshot.testGoalDone ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Target className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-mono tabular-nums text-[#646A73] dark:text-[#9B978E]">
                Daily Test · {snapshot.todayTestsDone}/{snapshot.dailyTestTarget}{' '}
                {snapshot.testGoalDone ? 'Done' : 'Pending'}
              </p>
              <p className="text-sm font-semibold text-[#2A2D34] dark:text-[#E8E6E1] truncate">
                {hasActivePledgeToday
                  ? `Pledged: ${settings.pledgedTestTitle}`
                  : nextTestNode
                  ? nextTestNode.title
                  : 'Browse Test Series'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTakeDailyTest}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
              snapshot.testGoalDone
                ? 'border border-[#E6E2D8] dark:border-[#35393D] text-[#2A2D34] dark:text-[#E8E6E1] hover:border-[#4A7C59]'
                : 'bg-[#4A7C59] hover:bg-[#3D684A] text-white'
            }`}
          >
            <span>{snapshot.testGoalDone ? 'Take Extra' : 'Take Test'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Step 2: Daily Active Recall Commitment */}
        <div className="flex items-center justify-between gap-3 md:pl-5 pt-4 md:pt-0 border-t md:border-t-0 border-[#E6E2D8]/80 dark:border-[#35393D]">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                snapshot.recallGoalDone
                  ? 'bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596]'
                  : 'bg-[#FDF2EE] dark:bg-[#332925] text-[#D98A6C]'
              }`}
            >
              {snapshot.recallGoalDone ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Brain className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-mono tabular-nums text-[#646A73] dark:text-[#9B978E]">
                Active Recall · {snapshot.todayRecallsDone}/{snapshot.dailyRecallTarget}{' '}
                {snapshot.recallGoalDone ? 'Done' : 'Pending'}
              </p>
              <p className="text-sm font-semibold text-[#2A2D34] dark:text-[#E8E6E1] truncate">
                {dueCount > 0
                  ? `${dueCount} ${dueCount === 1 ? 'drill' : 'drills'} due for review today`
                  : recallQueue.nextRecommendedGame
                  ? recallQueue.nextRecommendedGame.title
                  : 'Practice Game Notes'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenActiveRecall}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
              snapshot.recallGoalDone
                ? 'border border-[#E6E2D8] dark:border-[#35393D] text-[#2A2D34] dark:text-[#E8E6E1] hover:border-[#4A7C59]'
                : 'bg-[#526D82] hover:bg-[#435B6E] text-white'
            }`}
          >
            <span>{dueCount > 0 ? 'Review Due' : snapshot.recallGoalDone ? 'Drill More' : 'Start Recall'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};

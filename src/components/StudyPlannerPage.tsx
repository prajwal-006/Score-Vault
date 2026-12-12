import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Calculator,
  CalendarCheck,
  CheckCircle2,
  Circle,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Ticket,
  Timer,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  generateAiStudyCoachPlan,
  type AiStudyCoachPlan,
} from '../lib/platformService';
import { loadStudyGoal } from '../lib/studyVault';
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
import { GoogleCalendarHubSection } from './GoogleCalendarHubSection';

interface StudyPlannerPageProps {
  user: User | null;
  profile: UserProfile | null;
  userPasses: PassPurchase[];
  userAttempts: TestAttempt[];
  isAdmin: boolean;
  scheduledTests: ScheduledTestEvent[];
  testNodes: UpscTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  onStartTestById: (testId: string) => void;
  onEditCalendar?: () => void;
  onNotify: (msg: string) => void;
  onOpenFormulaSheet: () => void;
  onNavigatePasses: () => void;
  onSignIn: () => void;
}

interface PlannerTask {
  id: string;
  text: string;
  subject: string;
  done: boolean;
}

const TIMER_PRESETS = [
  { id: 'focus25', label: '25m Focus', seconds: 25 * 60 },
  { id: 'deep50', label: '50m Deep Prep', seconds: 50 * 60 },
  { id: 'break5', label: '5m Break', seconds: 5 * 60 },
] as const;

function playSoftChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore audio context block
  }
}

export function StudyPlannerPage({
  user,
  profile,
  userPasses,
  userAttempts,
  isAdmin,
  scheduledTests,
  testNodes,
  legacyTests = [],
  legacyExams = [],
  onStartTestById,
  onEditCalendar,
  onNotify,
  onOpenFormulaSheet,
  onNavigatePasses,
  onSignIn,
}: StudyPlannerPageProps) {
  const userId = user?.uid;
  const storageKey = `scorevault_planner_tasks_${userId || 'guest'}`;
  const aiPlanKey = `scorevault_ai_coach_plan_${userId || 'guest'}`;

  const passScopes = useMemo(
    () => getActivePassScopes(profile, userPasses),
    [profile, userPasses]
  );
  const hasCourseAccess = isAdmin || passScopes.hasAnyActive;
  const hasBankingAccess =
    isAdmin || passScopes.hasAllAccess || passScopes.categories.includes('banking');
  const hasUpscOnly =
    !isAdmin &&
    !passScopes.hasAllAccess &&
    passScopes.categories.length === 1 &&
    passScopes.categories[0] === 'upsc_psc';

  const subjectTags = useMemo(() => {
    if (hasUpscOnly) {
      return ['Polity', 'Economy', 'History & Geo', 'Environment', 'CSAT', 'Mock Review'];
    }
    return ['Quant', 'Reasoning', 'English', 'General Awareness', 'Mock Review'];
  }, [hasUpscOnly]);

  const defaultTasks = useMemo<PlannerTask[]>(() => {
    if (hasUpscOnly) {
      return [
        { id: 'u1', text: 'Solve 25 UPSC Prelims Polity & Economy MCQs', subject: 'Polity', done: false },
        { id: 'u2', text: 'Revise Current Affairs & Environment notes', subject: 'Environment', done: false },
        { id: 'u3', text: 'Review wrong answers in Revision Notebook', subject: 'Mock Review', done: false },
      ];
    }
    return [
      { id: 't1', text: 'Solve 1 SBI Clerk Quant Topic-Wise Mock', subject: 'Quant', done: false },
      { id: 't2', text: 'Practice 2 Seating Arrangement & Puzzle sets', subject: 'Reasoning', done: false },
      { id: 't3', text: 'Review wrong questions in Revision Notebook', subject: 'Mock Review', done: false },
    ];
  }, [hasUpscOnly]);

  const [tasks, setTasks] = useState<PlannerTask[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as PlannerTask[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fallback
    }
    return defaultTasks;
  });

  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskSubject, setNewTaskSubject] = useState<string>(subjectTags[0]);

  // AI Study Coach State
  const studyGoal = useMemo(() => loadStudyGoal(userId), [userId]);
  const [dailyHours, setDailyHours] = useState<number>(4);
  const [preferredSlot, setPreferredSlot] = useState<'morning' | 'balanced' | 'evening'>('balanced');
  const [aiPlan, setAiPlan] = useState<AiStudyCoachPlan | null>(() => {
    try {
      const raw = localStorage.getItem(aiPlanKey);
      if (raw) return JSON.parse(raw) as AiStudyCoachPlan;
    } catch {
      // ignore
    }
    return null;
  });
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [addedDayNotice, setAddedDayNotice] = useState<string | null>(null);

  // Aggregate real learner attempt performance across all mock tests
  const performanceDigest = useMemo(() => {
    const topicMap = new Map<string, { correct: number; total: number }>();
    let totalAcc = 0;

    for (const att of userAttempts) {
      totalAcc += Number(att.accuracyPct) || 0;
      const label = (att.testTitle || att.examName || 'Mock Test').trim();
      const totalQ =
        (Number(att.correctCount) || 0) +
        (Number(att.incorrectCount) || 0) +
        (Number(att.skippedCount) || 0);
      if (totalQ > 0) {
        const cur = topicMap.get(label) || { correct: 0, total: 0 };
        cur.correct += Number(att.correctCount) || 0;
        cur.total += totalQ;
        topicMap.set(label, cur);
      }
    }

    const topicStats = Array.from(topicMap.entries())
      .map(([topic, data]) => ({
        topic,
        correct: data.correct,
        total: data.total,
        accuracyPct: data.total > 0 ? Math.round((data.correct / data.total) * 100) : 0,
      }))
      .sort((a, b) => a.accuracyPct - b.accuracyPct);

    const recentTests = userAttempts.slice(0, 8).map((a) => ({
      title: a.testTitle,
      score: a.score,
      maxScore: a.maxScore,
      accuracyPct: a.accuracyPct,
      durationSeconds: a.durationSeconds,
    }));

    return {
      totalAttempts: userAttempts.length,
      avgAccuracyPct:
        userAttempts.length > 0 ? Math.round(totalAcc / userAttempts.length) : 0,
      recentTests,
      topicStats,
    };
  }, [userAttempts]);

  // Pomodoro Timer State
  const [presetId, setPresetId] = useState<(typeof TIMER_PRESETS)[number]['id']>('focus25');
  const [secondsLeft, setSecondsLeft] = useState<number>(25 * 60);
  const [running, setRunning] = useState(false);
  const [completedSessions, setCompletedSessions] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(tasks));
    } catch {
      // Ignore quota errors
    }
  }, [storageKey, tasks]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          setCompletedSessions((s) => s + 1);
          playSoftChime();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const handleGenerateAiPlan = async () => {
    if (!user) {
      onSignIn();
      return;
    }
    setGeneratingPlan(true);
    setPlanError(null);

    try {
      const enrolledNames = passScopes.categories.map((c) => EXAM_CATEGORY_LABELS[c]).join(' & ');
      const resp = await generateAiStudyCoachPlan({
        mode: 'full_plan',
        dailyStudyHours: dailyHours,
        targetExamName: studyGoal.targetExamName || enrolledNames || 'Banking Exam',
        targetExamDate: studyGoal.targetExamDateIso || 'Upcoming Exam',
        preferredSlot,
        attemptSummary: performanceDigest,
      });
      setAiPlan(resp.plan);
      setSelectedDayIdx(0);
      try {
        localStorage.setItem(aiPlanKey, JSON.stringify(resp.plan));
      } catch {
        // ignore quota
      }
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Could not build AI study timetable.');
    } finally {
      setGeneratingPlan(false);
    }
  };

  const handleSyncDayToChecklist = (dayIdx: number) => {
    if (!aiPlan || !aiPlan.weeklyTimetable[dayIdx]) return;
    const dayObj = aiPlan.weeklyTimetable[dayIdx];
    const newItems: PlannerTask[] = dayObj.blocks.map((b, idx) => ({
      id: `ai_${Date.now()}_${idx}`,
      text: `[${b.timeSlot}] ${b.task}`,
      subject: b.subject.slice(0, 24),
      done: false,
    }));
    setTasks((prev) => [...newItems, ...prev]);
    setAddedDayNotice(`Added ${newItems.length} blocks from ${dayObj.day} to Today's Checklist!`);
    window.setTimeout(() => setAddedDayNotice(null), 3000);
  };

  const currentPreset = TIMER_PRESETS.find((p) => p.id === presetId) ?? TIMER_PRESETS[0];
  const timerProgressPct = Math.round(
    ((currentPreset.seconds - secondsLeft) / currentPreset.seconds) * 100
  );

  const selectPreset = (id: (typeof TIMER_PRESETS)[number]['id']) => {
    const preset = TIMER_PRESETS.find((p) => p.id === id) ?? TIMER_PRESETS[0];
    setPresetId(preset.id);
    setSecondsLeft(preset.seconds);
    setRunning(false);
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTaskText.trim();
    if (!clean) return;
    setTasks((prev) => [
      { id: `task_${Date.now()}`, text: clean, subject: newTaskSubject, done: false },
      ...prev,
    ]);
    setNewTaskText('');
  };

  const toggleTask = (id: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  };

  const removeTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const doneCount = tasks.filter((t) => t.done).length;
  const taskPct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const activeTimetableDay = aiPlan?.weeklyTimetable?.[selectedDayIdx] ?? null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] mb-1">
            <Sparkles className="w-4 h-4" />
            Gemini AI Study Intelligence &amp; Focus Studio
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            AI Study Coach &amp; Personalized Timetable
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Gemini analyzes your mock test strengths and weaknesses to craft a realistic 7-day
            timetable strictly tailored to your enrolled course.
          </p>
        </div>
      </div>

      {/* SECTION 0: OFFICIAL TEST CALENDAR (STRICTLY FILTERED TO PAID EXAMS) */}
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
        onNotify={onNotify}
      />

      {/* SECTION 1: PERSONALIZED AI WEAKNESS/STRENGTH COACH & 7-DAY TIMETABLE */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-300" />
              AI Weakness &amp; Strength Timetable Builder
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Reads your {performanceDigest.totalAttempts} completed mock attempt
              {performanceDigest.totalAttempts === 1 ? '' : 's'} (Avg Accuracy:{' '}
              {performanceDigest.avgAccuracyPct}%) and adapts your weekly schedule automatically.
            </p>
          </div>
          {hasCourseAccess && (
            <button
              type="button"
              disabled={generatingPlan}
              onClick={() => void handleGenerateAiPlan()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#2563EB] disabled:opacity-60 rounded-lg transition-colors cursor-pointer shrink-0"
            >
              {generatingPlan ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Analyzing Performance...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiPlan ? 'Regenerate AI Timetable' : 'Generate My AI Timetable'}
                </>
              )}
            </button>
          )}
        </div>

        <div className="p-6 space-y-6">
          {!user || !hasCourseAccess ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#1D4ED8] flex items-center justify-center mx-auto">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="text-base font-bold text-slate-900">
                  Enroll in a Course Pass to Unlock AI Study Coach
                </h3>
                <p className="text-xs text-slate-600">
                  Get AI-diagnosed strengths, weak-topic root causes, and a custom 7-day timetable
                  built from your real mock test attempts.
                </p>
              </div>
              <button
                type="button"
                onClick={user ? onNavigatePasses : onSignIn}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5" />
                {user ? 'View Course Passes' : 'Register / Login'}
              </button>
            </div>
          ) : (
            <>
              {/* Controls Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
                    <span>Daily Study Hours</span>
                    <span className="font-mono text-[#1D4ED8]">{dailyHours} hrs / day</span>
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    value={dailyHours}
                    onChange={(e) => setDailyHours(Number(e.target.value))}
                    className="w-full accent-[#1D4ED8]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700">Study Rhythm</label>
                  <select
                    value={preferredSlot}
                    onChange={(e) =>
                      setPreferredSlot(e.target.value as 'morning' | 'balanced' | 'evening')
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  >
                    <option value="morning">Early Morning Focus</option>
                    <option value="balanced">Balanced Full-Day</option>
                    <option value="evening">Evening / Working Aspirant</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-700">Live Data Signal</span>
                  <p className="text-xs text-slate-600">
                    {performanceDigest.topicStats.length > 0
                      ? `Tracking ${performanceDigest.topicStats.length} topics from your tests`
                      : 'Ready for Week-1 diagnostic blueprint'}
                  </p>
                </div>
              </div>

              {planError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] font-medium">
                  {planError}
                </div>
              )}

              {aiPlan ? (
                <div className="space-y-6">
                  {/* Readiness Summary */}
                  <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-sm text-slate-800 leading-relaxed">
                    <span className="font-bold text-[#1D4ED8] mr-1.5">AI Assessment:</span>
                    {aiPlan.readinessSummary}
                  </div>

                  {/* Strengths vs Weaknesses Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-4 space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#059669] inline-flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4" />
                        Your Core Strengths
                      </h3>
                      {aiPlan.strengths.length === 0 ? (
                        <p className="text-xs text-slate-600">
                          Take your first mock test to highlight high-scoring topics!
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {aiPlan.strengths.map((s, idx) => (
                            <div
                              key={idx}
                              className="bg-white border border-emerald-100 rounded-lg p-3 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                                <span>{s.topic}</span>
                                <span className="font-mono text-[#059669]">{s.accuracyPct}%</span>
                              </div>
                              <p className="text-[11px] text-slate-600">{s.insight}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="border border-amber-200 bg-amber-50/40 rounded-xl p-4 space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#B45309] inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" />
                        Priority Weaknesses to Fix
                      </h3>
                      <div className="space-y-2.5">
                        {aiPlan.weaknesses.map((w, idx) => (
                          <div
                            key={idx}
                            className="bg-white border border-amber-100 rounded-lg p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                              <span>{w.topic}</span>
                              <span className="font-mono text-[#DC2626]">{w.accuracyPct}%</span>
                            </div>
                            <p className="text-[11px] text-slate-600">
                              <strong className="text-slate-800">Why:</strong> {w.rootCause}
                            </p>
                            <p className="text-[11px] text-slate-700">
                              <strong className="text-[#1D4ED8]">Fix:</strong> {w.actionStep}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Interactive 7-Day Personalized Timetable */}
                  {aiPlan.weeklyTimetable.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          Your 7-Day Personalized Study Timetable
                        </h3>
                        <button
                          type="button"
                          onClick={() => handleSyncDayToChecklist(selectedDayIdx)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Sync {activeTimetableDay?.day} to Today&apos;s Checklist
                        </button>
                      </div>

                      {addedDayNotice && (
                        <p className="text-xs font-semibold text-[#059669]">{addedDayNotice}</p>
                      )}

                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {aiPlan.weeklyTimetable.map((d, idx) => (
                          <button
                            key={d.day}
                            type="button"
                            onClick={() => setSelectedDayIdx(idx)}
                            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              selectedDayIdx === idx
                                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {d.day}
                          </button>
                        ))}
                      </div>

                      {activeTimetableDay && (
                        <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              {activeTimetableDay.day} — {activeTimetableDay.focusTheme}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">
                              {activeTimetableDay.blocks.length} Study Blocks
                            </span>
                          </div>

                          <div className="space-y-2">
                            {activeTimetableDay.blocks.map((block, bIdx) => (
                              <div
                                key={bIdx}
                                className="bg-white border border-slate-200 rounded-lg px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className="font-mono font-bold text-[#1D4ED8]">
                                      {block.timeSlot}
                                    </span>
                                    <span className="text-slate-300">·</span>
                                    <span className="font-semibold text-slate-800">
                                      {block.subject}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-700">{block.task}</p>
                                </div>
                                <span
                                  className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded border self-start sm:self-auto shrink-0 ${
                                    block.priority === 'high'
                                      ? 'bg-red-50 text-[#DC2626] border-red-200'
                                      : block.priority === 'revision'
                                      ? 'bg-amber-50 text-[#B45309] border-amber-200'
                                      : 'bg-emerald-50 text-[#059669] border-emerald-200'
                                  }`}
                                >
                                  {block.priority}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Smart Exam Strategy Tips */}
                  {aiPlan.smartTips.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Smart AI Efficiency Tips
                      </h4>
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {aiPlan.smartTips.map((tip, i) => (
                          <li
                            key={i}
                            className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3"
                          >
                            {tip}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-slate-500">
                  Click <strong>&ldquo;Generate My AI Timetable&rdquo;</strong> above to analyze your
                  weaknesses, strengths, and get a custom 7-day study schedule!
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* SECTION 2: POMODORO FOCUS TIMER & TODAY'S CHECKLIST */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Pomodoro Focus Timer Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
              <Timer className="w-4 h-4 text-[#1D4ED8]" />
              Focus Timer
            </span>
            <span className="text-xs font-mono text-slate-500">
              {completedSessions} {completedSessions === 1 ? 'session' : 'sessions'} today
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-lg">
            {TIMER_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPreset(p.id)}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  presetId === p.id
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="py-6 text-center space-y-3">
            <p className="font-mono text-5xl sm:text-6xl font-bold tracking-tight text-slate-900 tabular-nums">
              {mins}:{secs}
            </p>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1D4ED8] transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, timerProgressPct))}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              {running ? 'Pause' : secondsLeft === 0 ? 'Restart' : 'Start Focus'}
            </button>
            <button
              type="button"
              onClick={() => selectPreset(presetId)}
              title="Reset timer"
              className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>

          {hasBankingAccess && (
            <div className="pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={onOpenFormulaSheet}
                className="w-full p-2.5 text-center bg-slate-50 hover:bg-blue-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:text-[#1D4ED8] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Calculator className="w-4 h-4" />
                Open Quant &amp; Reasoning Formula Sheet
              </button>
            </div>
          )}
        </div>

        {/* Daily Study Checklist */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                <CalendarCheck className="w-4 h-4 text-[#1D4ED8]" />
                Today&apos;s Study Checklist
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {doneCount} of {tasks.length} targets completed ({taskPct}%)
              </p>
            </div>
            <div className="w-28 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#059669] transition-all duration-300"
                style={{ width: `${taskPct}%` }}
              />
            </div>
          </div>

          <form onSubmit={handleAddTask} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              placeholder="Add a study target..."
              className="flex-1 px-3.5 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
            />
            <select
              value={newTaskSubject}
              onChange={(e) => setNewTaskSubject(e.target.value)}
              className="px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            >
              {subjectTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!newTaskText.trim()}
              className="inline-flex items-center justify-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {tasks.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                No study tasks yet. Sync a day from your AI Timetable or add a goal above!
              </p>
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className={`px-4 py-3 flex items-center justify-between gap-3 ${
                    task.done ? 'bg-slate-50/70' : 'bg-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleTask(task.id)}
                    className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    {task.done ? (
                      <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                    )}
                    <span
                      className={`text-xs sm:text-sm truncate ${
                        task.done ? 'line-through text-slate-400' : 'text-slate-800 font-medium'
                      }`}
                    >
                      {task.text}
                    </span>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-md">
                      {task.subject}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeTask(task.id)}
                      aria-label="Delete task"
                      className="p-1 text-slate-400 hover:text-[#DC2626] rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

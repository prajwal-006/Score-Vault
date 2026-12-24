import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Clock,
  Globe,
  Infinity as InfinityIcon,
  Lock,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { getAllowedExamLanguages } from '../lib/examLanguages';
import { formatShortTestTitle } from '../lib/testDisplayState';
import type { ExamCategory, ExamHallStyle, ExamMode, MockTest } from '../types/platform';

interface PreTestModalProps {
  test: MockTest | null;
  examName: string;
  examCategory?: ExamCategory | string;
  defaultHallStyle?: ExamHallStyle;
  previousAttemptsCount?: number;
  maxAttemptsPerTest?: number;
  latestAttemptScore?: {
    score: number;
    maxScore: number;
    accuracyPct: number;
  } | null;
  onViewLatestResult?: () => void;
  onClose: () => void;
  onBegin: (
    test: MockTest,
    mode: ExamMode,
    hallStyle: ExamHallStyle,
    examLanguage: string
  ) => void;
}

export function PreTestModal({
  test,
  examName,
  examCategory,
  previousAttemptsCount = 0,
  maxAttemptsPerTest = 3,
  latestAttemptScore = null,
  onViewLatestResult,
  onClose,
  onBegin,
}: PreTestModalProps) {
  const languagePolicy = useMemo(
    () =>
      getAllowedExamLanguages(
        examName,
        test?.title || '',
        examCategory || test?.category
      ),
    [examName, test?.title, examCategory, test?.category]
  );

  const [examLanguage, setExamLanguage] = useState<string>('en');
  const [choseRetake, setChoseRetake] = useState(false);

  const safeMaxAttempts = Math.max(1, Math.min(20, Math.floor(maxAttemptsPerTest || 3)));
  const hasPreviousAttempt = previousAttemptsCount > 0;
  const attemptsLimitReached = hasPreviousAttempt && previousAttemptsCount >= safeMaxAttempts;
  const showRepeatChoice = hasPreviousAttempt && !choseRetake;

  useEffect(() => {
    const allowedCodes = languagePolicy.languages.map((l) => l.code);
    setExamLanguage((prev) => (allowedCodes.includes(prev) ? prev : allowedCodes[0] || 'en'));
  }, [languagePolicy, test?.id]);

  useEffect(() => {
    setChoseRetake(false);
  }, [test?.id]);

  useEffect(() => {
    if (!test) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [test, onClose]);

  if (!test) return null;

  const durationMins = Math.max(1, test.durationMinutes || 60);
  const positiveMarks = test.positiveMarks ?? 1;
  const negativeMarks = test.negativeMarks ?? 0;
  const maxScore = Number((test.questionCount * positiveMarks).toFixed(2));
  const launchHallStyle: ExamHallStyle =
    test.testStage === 'mains_qcab' ? 'paper_mains' : 'cbt';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pretest-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-xl w-full max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl"
      >
        {/* Clean CBT Launcher Header */}
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-slate-900 text-white flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-medium text-slate-300 truncate">
              {examName}
              {test.sectionLabel ? ` · ${test.sectionLabel}` : ''}
            </p>
            <h2
              id="pretest-title"
              className="text-xl font-bold text-white leading-snug"
            >
              {formatShortTestTitle(test.title)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close test launcher"
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Core Exam Summary */}
          <div className="grid grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Questions</p>
              <p className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {test.questionCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Duration</p>
              <p className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {durationMins} min
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Marking</p>
              <p className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                +{positiveMarks} / {negativeMarks > 0 ? `-${negativeMarks}` : '0'}
              </p>
            </div>
          </div>

          {showRepeatChoice ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Attempts:{' '}
                  <strong className="font-mono tabular-nums">
                    {previousAttemptsCount} / {safeMaxAttempts}
                  </strong>
                </span>
                {latestAttemptScore && (
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Last: {latestAttemptScore.score}/{latestAttemptScore.maxScore} ·{' '}
                    {latestAttemptScore.accuracyPct}%
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onViewLatestResult?.()}
                  className="group text-left p-4 rounded-xl border-2 border-slate-900 dark:border-[#FACC15] bg-slate-900 dark:bg-[#FACC15]/10 text-white hover:bg-slate-800 dark:hover:bg-[#FACC15]/20 transition-colors cursor-pointer flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-white dark:text-[#FACC15]">
                      <BarChart3 className="w-4 h-4 text-[#FACC15] shrink-0" />
                      Result Analysis
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <span className="text-xs font-semibold text-slate-300 dark:text-slate-200">
                    View last attempt
                  </span>
                </button>

                <button
                  type="button"
                  disabled={attemptsLimitReached}
                  onClick={() => setChoseRetake(true)}
                  className={`group text-left p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                    attemptsLimitReached
                      ? 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 text-red-700 dark:text-red-300 cursor-not-allowed'
                      : 'border-slate-300 dark:border-slate-700 hover:border-slate-900 dark:hover:border-emerald-400 bg-white dark:bg-slate-950 text-slate-900 dark:text-white cursor-pointer'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-bold">
                      {attemptsLimitReached ? (
                        <Lock className="w-4 h-4 shrink-0" />
                      ) : (
                        <RotateCcw className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                      {attemptsLimitReached ? 'Limit Reached' : 'Retake Test'}
                    </span>
                    {!attemptsLimitReached && (
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                    )}
                  </div>
                  <span className="text-xs font-medium opacity-80">
                    {attemptsLimitReached
                      ? `Max ${safeMaxAttempts} attempts used`
                      : `${safeMaxAttempts - previousAttemptsCount} left`}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {hasPreviousAttempt && (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setChoseRetake(false)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    Attempt {previousAttemptsCount + 1} / {safeMaxAttempts}
                  </span>
                </div>
              )}

              {/* Language Selection */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                <label
                  htmlFor="pretest-exam-language"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Language</span>
                </label>

                {languagePolicy.languages.length === 1 ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200">
                    <span>{languagePolicy.languages[0].name}</span>
                    <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                  </div>
                ) : (
                  <select
                    id="pretest-exam-language"
                    value={examLanguage}
                    onChange={(e) => setExamLanguage(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-100 cursor-pointer"
                  >
                    {languagePolicy.languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.name}
                        {lang.code !== 'en' ? ` (${lang.nativeName})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* 2 Start Modes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={attemptsLimitReached}
                  onClick={() => onBegin(test, 'timed', launchHallStyle, examLanguage)}
                  className="group text-left p-4 rounded-xl border-2 border-slate-900 dark:border-emerald-500 bg-slate-900 dark:bg-emerald-950/50 text-white hover:bg-slate-800 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                        <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
                        Timed
                      </span>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                    <ul className="space-y-0.5 text-[11px] text-slate-300 list-disc pl-4">
                      <li><strong className="text-white">{durationMins} min</strong> countdown</li>
                      <li><strong className="text-white">Auto-submit</strong> at 00:00</li>
                    </ul>
                  </div>
                  <span className="text-xs font-bold text-emerald-400">
                    {attemptsLimitReached ? 'Limit Reached' : 'Start Test'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={attemptsLimitReached}
                  onClick={() => onBegin(test, 'practice', launchHallStyle, examLanguage)}
                  className="group text-left p-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-slate-900 dark:hover:border-slate-400 bg-white dark:bg-slate-950 text-slate-900 dark:text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                        <InfinityIcon className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                        Untimed
                      </span>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                    <ul className="space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400 list-disc pl-4">
                      <li><strong className="text-slate-900 dark:text-white">No timer</strong></li>
                      <li><strong className="text-slate-900 dark:text-white">Instant</strong> solutions</li>
                    </ul>
                  </div>
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {attemptsLimitReached ? 'Limit Reached' : 'Start Practice'}
                  </span>
                </button>
              </div>
            </>
          )}

          {/* Crisp Scoring Meta */}
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              Auto-saved · Max <strong className="text-slate-800 dark:text-slate-200">{maxScore}</strong>
              {negativeMarks > 0 ? ` · -${negativeMarks} wrong` : ' · No penalty'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}


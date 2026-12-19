import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Globe,
  Infinity as InfinityIcon,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { getAllowedExamLanguages } from '../lib/examLanguages';
import type { ExamCategory, ExamHallStyle, ExamMode, MockTest } from '../types/platform';

interface PreTestModalProps {
  test: MockTest | null;
  examName: string;
  examCategory?: ExamCategory | string;
  defaultHallStyle?: ExamHallStyle;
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

  useEffect(() => {
    const allowedCodes = languagePolicy.languages.map((l) => l.code);
    setExamLanguage((prev) => (allowedCodes.includes(prev) ? prev : allowedCodes[0] || 'en'));
  }, [languagePolicy, test?.id]);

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
              {test.title}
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

          {/* Language Selection */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="pretest-exam-language"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>Exam Language</span>
              </label>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {languagePolicy.policyLabel}
              </span>
            </div>

            {languagePolicy.languages.length === 1 ? (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200">
                <span>
                  {languagePolicy.languages[0].name} (Only permitted language for this exam)
                </span>
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <select
                  id="pretest-exam-language"
                  value={examLanguage}
                  onChange={(e) => setExamLanguage(e.target.value)}
                  className="flex-1 h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-100 cursor-pointer"
                >
                  {languagePolicy.languages.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name}
                      {lang.code !== 'en' ? ` (${lang.nativeName})` : ''}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Switchable inside the test
                </span>
              </div>
            )}
          </div>

          {/* ONLY 2 START OPTIONS: Timed Mode & Untimed Mode */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Choose how you want to take this test
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => onBegin(test, 'timed', launchHallStyle, examLanguage)}
                className="group text-left p-5 rounded-xl border-2 border-slate-900 dark:border-emerald-500 bg-slate-900 dark:bg-emerald-950/50 text-white hover:bg-slate-800 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-slate-900 dark:focus-visible:ring-emerald-400"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-base font-bold text-white">
                      <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
                      Timed Mode
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Runs a live <span className="font-mono tabular-nums font-semibold text-white">{durationMins}-minute</span> countdown clock with a 5-minute alert and automatic submit at 00:00.
                  </p>
                </div>
                <span className="text-xs font-semibold text-emerald-400 whitespace-nowrap">
                  Start Timed Test
                </span>
              </button>

              <button
                type="button"
                onClick={() => onBegin(test, 'practice', launchHallStyle, examLanguage)}
                className="group text-left p-5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-slate-900 dark:hover:border-slate-400 bg-white dark:bg-slate-950 text-slate-900 dark:text-white transition-colors cursor-pointer flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                      <InfinityIcon className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                      Untimed Mode
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Practice at your own pace with no countdown timer and instant explanations after answering.
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  Start Untimed Practice
                </span>
              </button>
            </div>
          </div>

          {/* Quiet Auto-Save & Scoring Note */}
          <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 pt-1">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Your answers and question statuses auto-save locally so refreshes never lose progress.
              {` Max score: ${maxScore} marks`}
              {negativeMarks > 0 ? ` (-${negativeMarks} per wrong answer).` : ' (no negative marking).'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

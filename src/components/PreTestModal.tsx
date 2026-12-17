import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  FileText,
  Globe,
  Lock,
  NotebookPen,
  Play,
  ShieldAlert,
  X,
} from 'lucide-react';
import { getAllowedExamLanguages } from '../lib/examLanguages';
import { CircuitButton, CircuitSolderPad } from './CircuitPrimitives';
import { useCircuitSignal } from '../lib/circuitGraph';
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
  defaultHallStyle = 'cbt',
  onClose,
  onBegin,
}: PreTestModalProps) {
  const [hallStyle, setHallStyle] = useState<ExamHallStyle>(defaultHallStyle);
  const { energizeHover, triggerPulse } = useCircuitSignal();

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
    setHallStyle(defaultHallStyle);
  }, [defaultHallStyle, test?.id]);

  useEffect(() => {
    const allowedCodes = languagePolicy.languages.map((l) => l.code);
    setExamLanguage((prev) => (allowedCodes.includes(prev) ? prev : allowedCodes[0] || 'en'));
  }, [languagePolicy, test?.id]);

  if (!test) return null;

  const maxScore = Number((test.questionCount * test.positiveMarks).toFixed(2));
  const isPaperHall = hallStyle !== 'cbt';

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
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-[#0F172A] text-white flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-extrabold text-[#FACC15]">
              Are you ready for war? · {examName}
              {test.sectionLabel ? ` · ${test.sectionLabel}` : ''}
            </p>
            <h2
              id="pretest-title"
              className="text-xl font-extrabold text-white leading-snug"
            >
              {test.title}
            </h2>
            <p className="text-xs text-slate-300">
              Lock in your focus — every mark and every second counts on exam day.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Core Exam Facts */}
          <div className="grid grid-cols-3 gap-3 bg-[#FAF8F5] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Questions</p>
              <p className="font-mono text-lg font-bold text-[#0F172A] dark:text-white tabular-nums mt-0.5">
                {test.questionCount} Qs
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Duration</p>
              <p className="font-mono text-lg font-bold text-[#0F172A] dark:text-white tabular-nums mt-0.5">
                {test.durationMinutes} min
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Marking</p>
              <p className="font-mono text-lg font-bold text-[#0F172A] dark:text-white tabular-nums mt-0.5">
                +{test.positiveMarks} / -{test.negativeMarks}
              </p>
            </div>
          </div>

          {/* Official Real-World Exam Language Prompt */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="pretest-exam-language"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A] dark:text-white"
              >
                <Globe className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                <span>Choose Exam Paper Language</span>
              </label>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {languagePolicy.policyLabel}
              </span>
            </div>

            {languagePolicy.languages.length === 1 ? (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200">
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
                  className="flex-1 h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-[#0F172A] dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15] cursor-pointer"
                >
                  {languagePolicy.languages.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name}
                      {lang.code !== 'en' ? ` (${lang.nativeName})` : ''}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Switchable anytime inside the test
                </span>
              </div>
            )}
          </div>

          {/* Paper Hall Mode Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Choose Exam Interface
              </p>
              <span className="text-[11px] font-semibold text-amber-700 dark:text-[#FACC15]">
                {isPaperHall ? 'Actual Paper Feel Active' : 'Standard Digital CBT'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: 'cbt' as ExamHallStyle,
                  label: 'Digital CBT',
                  sub: 'Clean split screen',
                  icon: BookOpen,
                },
                {
                  id: 'paper_prelims' as ExamHallStyle,
                  label: 'Prelims Paper Hall',
                  sub: 'Booklet + Digital OMR',
                  icon: FileText,
                },
                {
                  id: 'paper_mains' as ExamHallStyle,
                  label: 'Mains QCAB',
                  sub: 'Ruled margin booklet',
                  icon: NotebookPen,
                },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = hallStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setHallStyle(opt.id)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#FEFCE8] dark:bg-amber-500/15 ring-1 ring-[#0F172A] dark:ring-[#FACC15]'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/60'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 mb-1.5 ${
                        active
                          ? 'text-[#0F172A] dark:text-[#FACC15]'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">{opt.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {opt.sub}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full-Screen Lock & Auto-Save Integrity Rule */}
          <div className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-xl p-3.5 leading-relaxed">
            <ShieldAlert className="w-4 h-4 text-[#D97706] dark:text-[#FACC15] shrink-0 mt-0.5" />
            <span>
              <strong>Locked Full-Screen Exam Mode:</strong> Once started, the exam locks to full
              screen until you submit. If the window or device closes unexpectedly, your answers
              auto-save and the timer continues running in real time.
              {test.negativeMarks > 0 && hallStyle !== 'paper_mains'
                ? ` Max score: ${maxScore} (-${test.negativeMarks} per wrong answer).`
                : ''}
            </span>
          </div>

          {/* Mode Launch Actions */}
          {hallStyle === 'paper_mains' ? (
            <CircuitButton
              variant="primary"
              size="lg"
              fullWidth
              circuitFrom="pretest_modal"
              circuitTo="runner"
              onClick={() => onBegin(test, 'timed', 'paper_mains', examLanguage)}
            >
              <NotebookPen className="w-4 h-4" />
              <span>Start Mains Booklet (QCAB)</span>
            </CircuitButton>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onMouseEnter={() => energizeHover('runner', 'pretest_modal')}
                onMouseLeave={() => energizeHover(null)}
                onClick={() => {
                  triggerPulse('runner', 'pretest_modal');
                  onBegin(test, 'timed', hallStyle, examLanguage);
                }}
                className="sv-circuit-node-btn relative text-left p-4 rounded-xl border-2 border-[#0F172A] dark:border-[#FACC15] bg-[#0F172A] text-white hover:bg-slate-800 transition-colors cursor-pointer space-y-2"
              >
                <CircuitSolderPad side="left" tone="gold" />
                <CircuitSolderPad side="right" tone="gold" />
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#FACC15]">
                    <Clock className="w-4 h-4" />
                    Timed Exam Mode
                  </span>
                  <Play className="w-3.5 h-3.5 text-[#FACC15] fill-current" />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Strict {test.durationMinutes}-min countdown with Performance Analysis &amp; All-India Rank.
                </p>
              </button>

              <button
                type="button"
                onMouseEnter={() => energizeHover('runner', 'pretest_modal')}
                onMouseLeave={() => energizeHover(null)}
                onClick={() => {
                  triggerPulse('runner', 'pretest_modal');
                  onBegin(test, 'practice', hallStyle, examLanguage);
                }}
                className="sv-circuit-node-btn relative text-left p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-950 transition-colors cursor-pointer space-y-2"
              >
                <CircuitSolderPad side="left" tone="slate" />
                <CircuitSolderPad side="right" tone="slate" />
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0F172A] dark:text-white">
                    <BookOpen className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
                    Practice Mode
                  </span>
                  <Play className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  View explanations and practice at your own pace with confidence tags.
                </p>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

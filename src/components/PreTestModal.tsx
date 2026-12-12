import { useEffect, useState } from 'react';
import { BookOpen, Clock, FileText, NotebookPen, Play, ShieldAlert, X } from 'lucide-react';
import type { ExamHallStyle, ExamMode, MockTest } from '../types/platform';

interface PreTestModalProps {
  test: MockTest | null;
  examName: string;
  defaultHallStyle?: ExamHallStyle;
  onClose: () => void;
  onBegin: (test: MockTest, mode: ExamMode, hallStyle: ExamHallStyle) => void;
}

export function PreTestModal({
  test,
  examName,
  defaultHallStyle = 'cbt',
  onClose,
  onBegin,
}: PreTestModalProps) {
  const [hallStyle, setHallStyle] = useState<ExamHallStyle>(defaultHallStyle);

  useEffect(() => {
    setHallStyle(defaultHallStyle);
  }, [defaultHallStyle, test?.id]);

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
        className="max-w-xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
              {examName}
              {test.sectionLabel ? ` · ${test.sectionLabel}` : ''}
            </p>
            <h2
              id="pretest-title"
              className="text-xl font-bold text-[#0F172A] dark:text-white mt-1"
            >
              {test.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Core Marking Facts */}
          <div className="grid grid-cols-3 gap-3 bg-[#FAF8F5] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Questions</p>
              <p className="font-mono text-lg font-bold text-[#0F172A] dark:text-white tabular-nums mt-0.5">
                {test.questionCount}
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

          {/* Paper Hall Mode Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Examination Hall Layout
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

          {test.negativeMarks > 0 && hallStyle !== 'paper_mains' && (
            <div className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-xl p-3.5 leading-relaxed">
              <ShieldAlert className="w-4 h-4 text-[#D97706] dark:text-[#FACC15] shrink-0 mt-0.5" />
              <span>
                Maximum score is <strong className="font-mono">{maxScore}</strong>. Each incorrect
                answer deducts <strong className="font-mono">-{test.negativeMarks}</strong> marks
                (1/3rd UPSC penalty). Tag confidence inside the test to measure negative-mark
                leakage.
              </span>
            </div>
          )}

          {/* Mode Launch Actions */}
          {hallStyle === 'paper_mains' ? (
            <button
              type="button"
              onClick={() => onBegin(test, 'timed', 'paper_mains')}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold transition-colors cursor-pointer"
            >
              <NotebookPen className="w-4 h-4" />
              Open UPSC Mains QCAB Booklet
            </button>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => onBegin(test, 'timed', hallStyle)}
                className="text-left p-4 rounded-xl border-2 border-[#0F172A] dark:border-[#FACC15] bg-[#0F172A] text-white hover:bg-slate-800 transition-colors cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#FACC15]">
                    <Clock className="w-4 h-4" />
                    Timed Exam Mode
                  </span>
                  <Play className="w-3.5 h-3.5 text-[#FACC15] fill-current" />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Strict {test.durationMinutes}-min countdown with Performance Autopsy &amp; Test Leaderboard.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onBegin(test, 'practice', hallStyle)}
                className="text-left p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-950 transition-colors cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0F172A] dark:text-white">
                    <BookOpen className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
                    Practice Mode
                  </span>
                  <Play className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Pause anytime, drill elimination &amp; confidence tags without time pressure.
                </p>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

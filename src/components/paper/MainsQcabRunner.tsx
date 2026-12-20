import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  FileDown,
  FileText,
  Lightbulb,
  Moon,
  NotebookPen,
  Sun,
} from 'lucide-react';
import type { MainsPromptItem } from '../../types/platform';

const PrintablePaperModal = lazy(() => import('./PrintablePaperModal'));

export const CURATED_UPSC_MAINS_PROMPTS: MainsPromptItem[] = [
  {
    id: 'mains_gs2_1',
    number: 1,
    paper: 'GS Paper II · Polity & Governance',
    marks: 10,
    suggestedWords: 150,
    suggestedMinutes: 7,
    directiveKeyword: 'Critically examine',
    prompt:
      'Critically examine the role of the Governor in Indian federalism in the context of recent constitutional debates regarding assent to State Bills under Article 200.',
    modelApproach: [
      'Define Article 200 options (assent, withhold, return, reserve for President) and constitutional intent.',
      'Highlight friction points: indefinite delay ("pocket veto"), Sarkaria & Punchhi Commission recommendations, and Supreme Court guidance.',
      'Conclude with balanced reforms: fixed timelines and cooperative federalism.',
    ],
  },
  {
    id: 'mains_gs3_2',
    number: 2,
    paper: 'GS Paper III · Economy & Environment',
    marks: 15,
    suggestedWords: 250,
    suggestedMinutes: 11,
    directiveKeyword: 'Discuss',
    prompt:
      'Discuss how India can balance rapid manufacturing expansion with its Net-Zero 2070 commitment. Highlight the fiscal and technological bottlenecks in greening hard-to-abate sectors.',
    modelApproach: [
      'Context: Manufacturing share target vs. Panchamrit / Net-Zero 2070 goals.',
      'Key levers: National Green Hydrogen Mission, Carbon Credit Trading Scheme (CCTS), PLI for clean tech, grid storage.',
      'Bottlenecks: Green steel/cement cost premium, CBAM exposure, climate finance gap, MSME transition.',
    ],
  },
  {
    id: 'mains_gs1_3',
    number: 3,
    paper: 'GS Paper I · Modern History & Society',
    marks: 10,
    suggestedWords: 150,
    suggestedMinutes: 8,
    directiveKeyword: 'Elucidate',
    prompt:
      'Elucidate how the socio-religious reform movements of the nineteenth century laid the ideological foundations for India’s constitutional values of equality and fraternity.',
    modelApproach: [
      'Link Brahmo Samaj, Satyashodhak Samaj, Arya Samaj, and Narayana Guru movement to rationalism and social dignity.',
      'Trace direct continuity to Fundamental Rights (Articles 14, 15, 17) and Directive Principles.',
      'Note regional spread and limitations briefly for analytical depth.',
    ],
  },
  {
    id: 'mains_gs4_4',
    number: 4,
    paper: 'GS Paper IV · Ethics & Integrity',
    marks: 15,
    suggestedWords: 250,
    suggestedMinutes: 11,
    directiveKeyword: 'Evaluate',
    prompt:
      'Evaluate the tension between administrative efficiency and compassionate empathy in public service delivery. Illustrate with suitable examples how an ethical civil servant reconciles both.',
    modelApproach: [
      'Contrast rule-bound Weberian efficiency with citizen-centric Antyodaya / empathy.',
      'Use concrete governance examples (e.g., last-mile PDS / Aadhaar authentication fallback, disaster relief).',
      'Provide a decision framework: constitutional morality + Nolan principles + institutional grievance redressal.',
    ],
  },
  {
    id: 'mains_essay_5',
    number: 5,
    paper: 'Essay Paper · Section A',
    marks: 125,
    suggestedWords: 1000,
    suggestedMinutes: 90,
    directiveKeyword: 'Reflect',
    prompt:
      'Reflect on the statement: "A society grows resilient not by eliminating uncertainty, but by building institutions that learn from it."',
    modelApproach: [
      'Open with a vivid historical or contemporary anecdote showing adaptive institutions.',
      'Explore dimensions: Polity, Economy, Science & Public Health, Ecology, and Individual Character.',
      'Address counter-perspective (excessive rigidity vs. unchecked instability) and synthesize a forward-looking conclusion.',
    ],
  },
];

interface MainsQcabRunnerProps {
  paperTitle: string;
  prompts?: MainsPromptItem[];
  initialPaperSurface?: 'paper' | 'charcoal';
  onSwitchToPrelims?: () => void;
  onExit: () => void;
}

function renderHighlightedPrompt(prompt: string, directive: string) {
  if (!directive) return prompt;
  const idx = prompt.toLowerCase().indexOf(directive.toLowerCase());
  if (idx === -1) return prompt;
  const before = prompt.slice(0, idx);
  const match = prompt.slice(idx, idx + directive.length);
  const after = prompt.slice(idx + directive.length);
  return (
    <>
      {before}
      <mark className="px-1.5 py-0.5 rounded-md bg-[#FEF08A] text-[#0F172A] font-extrabold underline decoration-[#EAB308] decoration-2 underline-offset-2">
        {match}
      </mark>
      {after}
    </>
  );
}

export default function MainsQcabRunner({
  paperTitle,
  prompts,
  initialPaperSurface = 'paper',
  onSwitchToPrelims,
  onExit,
}: MainsQcabRunnerProps) {
  const activePrompts = useMemo(
    () => (Array.isArray(prompts) && prompts.length > 0 ? prompts : CURATED_UPSC_MAINS_PROMPTS),
    [prompts]
  );
  const [surface, setSurface] = useState<'paper' | 'charcoal'>(initialPaperSurface);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [scratchNotes, setScratchNotes] = useState<Record<string, string>>({});
  const [scratchOpen, setScratchOpen] = useState(false);
  const [showApproach, setShowApproach] = useState(false);
  const [printableOpen, setPrintableOpen] = useState(false);
  const [secondsByQuestion, setSecondsByQuestion] = useState<Record<string, number>>({});

  const safeIdx = Math.min(currentIdx, Math.max(0, activePrompts.length - 1));
  const currentPrompt = activePrompts[safeIdx];
  const currentDraft = responses[currentPrompt.id] || '';
  const currentSeconds = secondsByQuestion[currentPrompt.id] || 0;

  useEffect(() => {
    const id = window.setInterval(() => {
      setSecondsByQuestion((prev) => ({
        ...prev,
        [currentPrompt.id]: (prev[currentPrompt.id] || 0) + 1,
      }));
    }, 1000);
    return () => window.clearInterval(id);
  }, [currentPrompt.id]);

  const wordCount = useMemo(() => {
    const trimmed = currentDraft.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [currentDraft]);

  const charCount = currentDraft.length;
  const targetRatio = Math.min(130, Math.round((wordCount / currentPrompt.suggestedWords) * 100));
  const overWordLimit = wordCount > Math.round(currentPrompt.suggestedWords * 1.12);
  const isCharcoal = surface === 'charcoal';

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className={`min-h-[100dvh] pb-safe transition-colors ${
        isCharcoal ? 'bg-[#0B1120] text-slate-100' : 'bg-[#FAF8F5] text-[#0F172A]'
      }`}
    >
      {/* Clean Distraction-Free Mains QCAB Header */}
      <header
        className={`sticky top-0 z-30 border-b px-4 sm:px-6 h-14 flex items-center justify-between gap-3 ${
          isCharcoal
            ? 'bg-[#0F172A]/95 border-slate-800 text-slate-100'
            : 'bg-white/95 border-slate-200 text-[#0F172A]'
        } backdrop-blur-xs`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 text-xs font-semibold hover:text-amber-600 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Exit Hall</span>
          </button>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold truncate">
              UPSC Mains QCAB · {paperTitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onSwitchToPrelims && (
            <button
              type="button"
              onClick={onSwitchToPrelims}
              className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-amber-300 bg-[#FEF9C3] text-[#0F172A] hover:bg-[#FACC15] cursor-pointer"
            >
              Switch to Prelims Paper
            </button>
          )}
          <button
            type="button"
            onClick={() => setSurface((s) => (s === 'paper' ? 'charcoal' : 'paper'))}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
              isCharcoal
                ? 'border-slate-700 bg-slate-800 text-[#FACC15]'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            {isCharcoal ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isCharcoal ? 'Paper Sheet' : 'Charcoal'}</span>
          </button>
          <button
            type="button"
            onClick={() => setPrintableOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Download Printable QCAB</span>
            <span className="sm:hidden">QCAB</span>
          </button>
        </div>
      </header>

      {/* Mains QCAB Workspace */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        {/* Question Strip Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {activePrompts.map((item, idx) => {
              const hasText = (responses[item.id] || '').trim().length > 0;
              const active = idx === safeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCurrentIdx(idx);
                    setShowApproach(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                      : hasText
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : isCharcoal
                      ? 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  Q{item.number} ({item.marks}M)
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-bold ${
                currentSeconds > currentPrompt.suggestedMinutes * 60
                  ? 'border-red-400 bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                  : isCharcoal
                  ? 'border-slate-700 bg-slate-900 text-[#FACC15]'
                  : 'border-amber-300 bg-[#FEFCE8] text-[#0F172A]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {formatTimer(currentSeconds)} / {currentPrompt.suggestedMinutes}:00 target
            </span>
          </div>
        </div>

        {/* Official QCAB Question-cum-Answer Booklet Sheet */}
        <article
          className={`rounded-2xl border-2 overflow-hidden shadow-md ${
            isCharcoal
              ? 'bg-[#0F172A] border-slate-700'
              : 'bg-white border-[#0F172A]'
          }`}
        >
          {/* QCAB Official Header Bar */}
          <div
            className={`px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
              isCharcoal
                ? 'bg-slate-950 border-slate-800 text-slate-300'
                : 'bg-[#0F172A] border-[#0F172A] text-white'
            }`}
          >
            <div className="flex items-center gap-2 font-mono">
              <FileText className="w-3.5 h-3.5 text-[#FACC15]" />
              <span className="font-bold text-[#FACC15]">QUESTION {currentPrompt.number}</span>
              <span className="opacity-60">·</span>
              <span>{currentPrompt.paper}</span>
            </div>
            <div className="flex items-center gap-2.5 font-mono tabular-nums">
              <span className="px-2 py-0.5 rounded bg-[#FACC15] text-[#0F172A] font-extrabold">
                {currentPrompt.marks} MARKS
              </span>
              <span>~{currentPrompt.suggestedWords} Words</span>
              <span>·</span>
              <span>~{currentPrompt.suggestedMinutes} Mins</span>
            </div>
          </div>

          {/* Prompt Framing with Highlighted Directive Keyword */}
          <div
            className={`px-5 sm:px-7 py-5 border-b ${
              isCharcoal
                ? 'bg-slate-900/70 border-slate-800'
                : 'bg-[#FAF8F5] border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
                Directive Keyword: {currentPrompt.directiveKeyword}
              </p>
              {currentPrompt.sourceReference && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Source: {currentPrompt.sourceReference}
                </p>
              )}
            </div>
            <h1 className="font-serif text-base sm:text-lg font-bold leading-relaxed">
              {renderHighlightedPrompt(currentPrompt.prompt, currentPrompt.directiveKeyword)}
            </h1>
          </div>

          {/* Bounded QCAB Answer Space with Left & Right UPSC Margins */}
          <div className="grid grid-cols-[28px_1fr_28px] sm:grid-cols-[40px_1fr_40px] min-h-[380px]">
            <div
              className={`border-r flex items-center justify-center select-none px-1 ${
                isCharcoal
                  ? 'border-slate-800 bg-slate-950/60 text-slate-600'
                  : 'border-slate-300 bg-slate-50/70 text-slate-400'
              }`}
            >
              <span className="text-[9px] font-mono uppercase tracking-[0.14em] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap">
                Candidates must not write on this margin
              </span>
            </div>

            <div className="relative flex flex-col">
              <textarea
                value={currentDraft}
                onChange={(e) =>
                  setResponses((prev) => ({
                    ...prev,
                    [currentPrompt.id]: e.target.value,
                  }))
                }
                placeholder={`Structure your ${currentPrompt.marks}-mark answer (Introduction -> Core Arguments with Articles/Data/Examples -> Way Forward)...`}
                className={`flex-1 w-full min-h-[380px] p-5 sm:p-6 text-sm sm:text-[15px] leading-8 resize-y focus:outline-none font-serif ${
                  isCharcoal
                    ? 'bg-[#0F172A] text-slate-100 placeholder:text-slate-600'
                    : 'bg-white text-[#0F172A] placeholder:text-slate-400'
                }`}
              />
            </div>

            <div
              className={`border-l flex items-center justify-center select-none px-1 ${
                isCharcoal
                  ? 'border-slate-800 bg-slate-950/60 text-slate-600'
                  : 'border-slate-300 bg-slate-50/70 text-slate-400'
              }`}
            >
              <span className="text-[9px] font-mono uppercase tracking-[0.14em] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap">
                Candidates must not write on this margin
              </span>
            </div>
          </div>

          {/* Live Word/Character Counter & Tools Bar */}
          <div
            className={`px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-3 text-xs ${
              isCharcoal
                ? 'bg-slate-950 border-slate-800 text-slate-300'
                : 'bg-[#FAF8F5] border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span
                className={`font-bold ${
                  overWordLimit
                    ? 'text-red-600 dark:text-red-400'
                    : wordCount >= currentPrompt.suggestedWords * 0.85
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : ''
                }`}
              >
                {wordCount} / {currentPrompt.suggestedWords} words
              </span>
              <span className="opacity-50">·</span>
              <span>{charCount} chars</span>
              <div className="w-24 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden hidden sm:block">
                <div
                  className={`h-full transition-all ${
                    overWordLimit ? 'bg-red-500' : 'bg-[#EAB308]'
                  }`}
                  style={{ width: `${Math.min(100, targetRatio)}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setScratchOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  scratchOpen
                    ? 'border-[#0F172A] bg-[#FACC15] text-[#0F172A]'
                    : isCharcoal
                    ? 'border-slate-700 bg-slate-900 text-slate-200'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <NotebookPen className="w-3.5 h-3.5" />
                Rough Work
              </button>
              <button
                type="button"
                onClick={() => setShowApproach((s) => !s)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  showApproach
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : isCharcoal
                    ? 'border-slate-700 bg-slate-900 text-slate-200'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                {showApproach ? 'Hide Value-Add Structure' : 'Model Structure'}
              </button>
            </div>
          </div>
        </article>

        {/* Optional Rough-Work Scratchpad */}
        {scratchOpen && (
          <div
            className={`rounded-2xl border p-4 space-y-2 ${
              isCharcoal
                ? 'bg-slate-900 border-slate-700'
                : 'bg-[#FEFCE8] border-amber-300'
            }`}
          >
            <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-[#FACC15]">
              Rough Work / Brainstorming Outline (Not printed on QCAB)
            </p>
            <textarea
              rows={3}
              value={scratchNotes[currentPrompt.id] || ''}
              onChange={(e) =>
                setScratchNotes((prev) => ({
                  ...prev,
                  [currentPrompt.id]: e.target.value,
                }))
              }
              placeholder="Jot down Constitutional Articles, Committee names, Supreme Court judgments, diagrams..."
              className={`w-full rounded-xl border p-3 text-xs leading-relaxed focus:outline-none ${
                isCharcoal
                  ? 'bg-slate-950 border-slate-700 text-slate-200'
                  : 'bg-white border-amber-200 text-[#0F172A]'
              }`}
            />
          </div>
        )}

        {/* Optional Model Structure Reference */}
        {showApproach && (
          <div
            className={`rounded-2xl border p-5 space-y-2.5 ${
              isCharcoal
                ? 'bg-slate-900 border-emerald-800/70'
                : 'bg-emerald-50/70 border-emerald-200'
            }`}
          >
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              UPSC Examiner Approach Checklist
            </p>
            <ul className="space-y-1.5 text-xs leading-relaxed">
              {currentPrompt.modelApproach.map((point, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Bottom Prev / Next Controls */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => {
              setCurrentIdx((i) => Math.max(0, i - 1));
              setShowApproach(false);
            }}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold disabled:opacity-40 cursor-pointer ${
              isCharcoal
                ? 'border-slate-700 bg-slate-900 text-slate-200'
                : 'border-slate-300 bg-white text-[#0F172A]'
            }`}
          >
            <ArrowLeft className="w-4 h-4" />
            Previous Question
          </button>

          <button
            type="button"
            disabled={safeIdx >= activePrompts.length - 1}
            onClick={() => {
              setCurrentIdx((i) => Math.min(activePrompts.length - 1, i + 1));
              setShowApproach(false);
            }}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
          >
            Next Question
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Lazy-Loaded Printable QCAB Booklet Modal */}
      {printableOpen && (
        <Suspense fallback={null}>
          <PrintablePaperModal
            open={printableOpen}
            variant="qcab"
            paperTitle={paperTitle}
            mainsPrompts={activePrompts}
            mainsResponses={responses}
            onClose={() => setPrintableOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

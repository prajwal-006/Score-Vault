import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { formatExamText } from '../../lib/cbtContentFormatter';
import {
  deleteErrorNotebookEntry,
  upsertPostTestQuestionToErrorNotebook,
} from '../../lib/errorNotebookService';
import {
  deriveSmartRevisionTag,
  loadStudyVault,
  removeVaultQuestion,
  REVISION_TAG_META,
  saveSolutionNoteToVault,
  setSolutionRevisionTagInVault,
  toggleBookmarkSolutionInVault,
  type SavedVaultQuestion,
} from '../../lib/studyVault';
import type {
  GradedResult,
  MockTest,
  RevisionTag,
  UserProfile,
} from '../../types/platform';

interface AutopsySolutionsTwinsTabProps {
  test?: MockTest;
  result: GradedResult;
  examName: string;
  testTitle?: string;
  userId?: string | null;
  profile?: UserProfile | null;
  isUnlimited?: boolean;
  isGuest: boolean;
  onSignInToSave: () => void;
  onUpgradePass?: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;

const TAG_ORDER: RevisionTag[] = [
  'wild_guess',
  'lack_of_knowledge',
  'silly_mistake',
  'time_trap',
  'important',
];

export default function AutopsySolutionsTwinsTab({
  test,
  result,
  examName,
  testTitle,
  userId,
}: AutopsySolutionsTwinsTabProps) {
  const [filter, setFilter] = useState<'all' | 'incorrect' | 'time_trap' | 'guess' | 'skipped' | 'correct'>('all');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;
  const [vaultItems, setVaultItems] = useState<SavedVaultQuestion[]>(() => loadStudyVault(userId));
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    setVaultItems(loadStudyVault(userId));
  }, [userId]);

  const vaultById = useMemo(
    () => new Map<string, SavedVaultQuestion>(vaultItems.map((item) => [item.id, item])),
    [vaultItems]
  );

  const resolvedTest: MockTest = useMemo(
    () =>
      test ?? {
        id: result.attemptId || `test_${Date.now()}`,
        examId: 'exam_general',
        subjectId: '',
        title: testTitle || 'Mock Test',
        description: '',
        testType: 'full',
        sectionLabel: examName || 'Mock Test',
        durationMinutes: 60,
        positiveMarks: 2,
        negativeMarks: result.negativeMarks ?? 0.66,
        questionCount: result.solutions.length,
        expectedCutoff: result.expectedCutoff ?? 90,
        benchmarkAvgScore: result.averageScore ?? 0,
        benchmarkTopperScore: result.topperScore ?? 0,
        isPublished: true,
        isFreeSample: true,
      },
    [
      test,
      result.attemptId,
      result.negativeMarks,
      result.expectedCutoff,
      result.solutions.length,
      result.averageScore,
      result.topperScore,
      testTitle,
      examName,
    ]
  );

  const idealTimeSec = useMemo(() => {
    const durationSec = Math.max(60, (resolvedTest.durationMinutes || 60) * 60);
    return Math.max(25, Math.min(180, Math.round(durationSec / Math.max(1, result.solutions.length))));
  }, [resolvedTest.durationMinutes, result.solutions.length]);

  const timeTrapThreshold = Math.round(idealTimeSec * 1.8);
  const fastRightCeiling = Math.round(idealTimeSec * 1.2);

  const timeTrapCount = useMemo(
    () =>
      result.solutions.filter(
        (s) => s.outcome !== 'correct' && (s.timeSpentSeconds || 0) > timeTrapThreshold
      ).length,
    [result.solutions, timeTrapThreshold]
  );

  const filteredSolutions = useMemo(() => {
    return result.solutions.filter((s) => {
      if (filter === 'incorrect') return s.outcome === 'incorrect';
      if (filter === 'time_trap')
        return s.outcome !== 'correct' && (s.timeSpentSeconds || 0) > timeTrapThreshold;
      if (filter === 'guess') return s.confidenceTag === 'guess';
      if (filter === 'skipped') return s.outcome === 'skipped';
      if (filter === 'correct') return s.outcome === 'correct';
      return true;
    });
  }, [result.solutions, filter, timeTrapThreshold]);
  const totalPages = Math.max(1, Math.ceil(filteredSolutions.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageSolutions = filteredSolutions.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleToggleBookmark = (sol: GradedResult['solutions'][number]) => {
    const existing = vaultById.get(sol.id);
    const activeTag =
      existing?.revisionTag ??
      deriveSmartRevisionTag({
        outcome: sol.outcome,
        confidenceTag: sol.confidenceTag,
        timeSpentSeconds: sol.timeSpentSeconds,
      });
    const nextVault = toggleBookmarkSolutionInVault({
      uid: userId,
      test: resolvedTest,
      examName,
      solution: sol,
      revisionTag: activeTag,
    });
    setVaultItems(nextVault);

    if (userId) {
      const savedAfter = nextVault.find((v) => v.id === sol.id);
      if (savedAfter) {
        void upsertPostTestQuestionToErrorNotebook({
          uid: userId,
          examName,
          testTitle: resolvedTest.title,
          examId: resolvedTest.examId,
          testId: resolvedTest.id,
          solution: sol,
          revisionTag: savedAfter.revisionTag ?? activeTag,
          isBookmarked: savedAfter.isBookmarked,
          note: savedAfter.note,
        }).catch(() => undefined);
      } else {
        void deleteErrorNotebookEntry(userId, sol.id).catch(() => undefined);
      }
    }
  };

  const handleSelectRevisionTag = (
    sol: GradedResult['solutions'][number],
    revisionTag: RevisionTag
  ) => {
    const nextVault = setSolutionRevisionTagInVault({
      uid: userId,
      test: resolvedTest,
      examName,
      solution: sol,
      revisionTag,
    });
    setVaultItems(nextVault);

    if (userId) {
      const savedAfter = nextVault.find((v) => v.id === sol.id);
      void upsertPostTestQuestionToErrorNotebook({
        uid: userId,
        examName,
        testTitle: resolvedTest.title,
        examId: resolvedTest.examId,
        testId: resolvedTest.id,
        solution: sol,
        revisionTag,
        isBookmarked: savedAfter?.isBookmarked,
        note: savedAfter?.note,
      }).catch(() => undefined);
    }
  };

  const handleSaveNote = (sol: GradedResult['solutions'][number]) => {
    const nextVault = saveSolutionNoteToVault({
      uid: userId,
      test: resolvedTest,
      examName,
      solution: sol,
      note: noteDraft,
    });
    setVaultItems(nextVault);
    setEditingNoteId(null);

    if (userId) {
      const savedAfter = nextVault.find((v) => v.id === sol.id);
      if (savedAfter) {
        const tag =
          savedAfter.revisionTag ??
          deriveSmartRevisionTag({
            outcome: sol.outcome,
            confidenceTag: sol.confidenceTag,
            timeSpentSeconds: sol.timeSpentSeconds,
          });
        void upsertPostTestQuestionToErrorNotebook({
          uid: userId,
          examName,
          testTitle: resolvedTest.title,
          examId: resolvedTest.examId,
          testId: resolvedTest.id,
          solution: sol,
          revisionTag: tag,
          isBookmarked: savedAfter.isBookmarked,
          note: savedAfter.note ?? '',
        }).catch(() => undefined);
      }
    }
  };

  const handleRemoveFromRevision = (solId: string) => {
    setVaultItems(removeVaultQuestion(userId, solId));
    if (userId) {
      void deleteErrorNotebookEntry(userId, solId).catch(() => undefined);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900">
          {(
            [
              { id: 'all', label: `All (${result.solutions.length})` },
              { id: 'incorrect', label: `Wrong (${result.incorrectCount})` },
              { id: 'time_trap', label: `Time-Traps (${timeTrapCount})` },
              {
                id: 'guess',
                label: `Guesses (${result.solutions.filter((s) => s.confidenceTag === 'guess').length})`,
              },
              { id: 'skipped', label: `Skipped (${result.skippedCount})` },
              { id: 'correct', label: `Correct (${result.correctCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Bookmark or classify any question below to organize it inside Revision by Exam &amp; Test.
        </p>
      </div>

      {/* Solution Cards */}
      <div className="space-y-3.5">
        {pageSolutions.map((sol, idx) => {
          const displayNum = (safePage - 1) * PAGE_SIZE + idx + 1;
          const savedItem = vaultById.get(sol.id);
          const isSaved = Boolean(savedItem);
          const isBookmarked = Boolean(savedItem?.isBookmarked);
          const activeTag = savedItem?.revisionTag;

          return (
            <article
              key={sol.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3"
            >
              {/* Meta Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-extrabold text-[#0F172A] dark:text-white">
                    Q{displayNum}
                  </span>
                  <span className="font-semibold text-amber-700 dark:text-[#FACC15]">
                    {sol.topic}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded font-bold ${
                      sol.outcome === 'correct'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : sol.outcome === 'incorrect'
                        ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {sol.outcome === 'correct'
                      ? 'Correct'
                      : sol.outcome === 'incorrect'
                      ? 'Incorrect'
                      : 'Skipped'}
                  </span>
                  {sol.confidenceTag && (
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      ·{' '}
                      {sol.confidenceTag === 'sure'
                        ? '100% Sure'
                        : sol.confidenceTag === 'fifty_fifty'
                        ? '50:50 Logic'
                        : 'Guess'}
                    </span>
                  )}
                  {(() => {
                    const spent = Math.max(0, Math.round(sol.timeSpentSeconds || 0));
                    const isTimeTrap = sol.outcome !== 'correct' && spent > timeTrapThreshold;
                    const isSlowRight = sol.outcome === 'correct' && spent > fastRightCeiling;
                    const isFastRight = sol.outcome === 'correct' && spent <= fastRightCeiling;
                    const paceLabel = isTimeTrap
                      ? 'Time-Trap'
                      : isFastRight
                      ? 'Fast & Right'
                      : isSlowRight
                      ? 'Slow & Right'
                      : 'Fast Guess';
                    return (
                      <span
                        className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                          isTimeTrap
                            ? 'text-red-600 dark:text-red-400 font-bold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isTimeTrap ? (
                          <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 shrink-0" />
                        )}
                        {spent}s vs {idealTimeSec}s target · {paceLabel}
                      </span>
                    );
                  })()}
                </div>

                {/* Bookmark, Remove & Mistake-Twin Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleBookmark(sol)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isBookmarked
                        ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-[#FACC15]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                    {isBookmarked ? 'Bookmarked' : 'Save to Revision'}
                  </button>

                  {isSaved && (
                    <button
                      type="button"
                      onClick={() => handleRemoveFromRevision(sol.id)}
                      title="Delete from Revision Vault"
                      aria-label="Delete from Revision Vault"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 hover:border-red-300 dark:hover:border-red-500/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <h3 className="text-sm sm:text-base font-bold text-[#0F172A] dark:text-white leading-relaxed whitespace-pre-line">
                {formatExamText(sol.prompt)}
              </h3>

              {sol.statements && sol.statements.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {sol.statements.map((st, sIdx) => (
                    <p key={sIdx}>
                      <strong className="font-mono text-amber-700 dark:text-[#FACC15] mr-1.5">
                        {sIdx + 1}.
                      </strong>
                      {formatExamText(st)}
                    </p>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {sol.options.map((opt, optIdx) => {
                  const isCorrectOpt = optIdx === sol.correctIndex;
                  const isPickedWrong = optIdx === sol.selectedOption && !isCorrectOpt;
                  return (
                    <div
                      key={optIdx}
                      className={`px-3.5 py-2.5 rounded-xl border ${
                        isCorrectOpt
                          ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 font-semibold'
                          : isPickedWrong
                          ? 'border-red-300 dark:border-red-700 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300 font-semibold'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span className="font-mono font-bold mr-2">{LETTERS[optIdx]}.</span>
                      {formatExamText(opt)}
                    </div>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-xl bg-[#FAF8F5] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed space-y-1.5">
                <p>
                  <strong className="text-[#0F172A] dark:text-white">Explanation:</strong>{' '}
                  {formatExamText(sol.explanation)}
                </p>
                {sol.shortcutTip && (
                  <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                    Shortcut: {formatExamText(sol.shortcutTip)}
                  </p>
                )}
              </div>

              {/* Post-Test Revision Classification & Note Strip */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                      Classify for Revision:
                    </span>
                    {TAG_ORDER.map((tagKey) => {
                      const isSelected = activeTag === tagKey;
                      const meta = REVISION_TAG_META[tagKey];
                      return (
                        <button
                          key={tagKey}
                          type="button"
                          onClick={() => handleSelectRevisionTag(sol, tagKey)}
                          title={meta.description}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            isSelected
                              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                              : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-amber-400'
                          }`}
                        >
                          {meta.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  {editingNoteId !== sol.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(sol.id);
                        setNoteDraft(savedItem?.note || '');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-[#FACC15] cursor-pointer whitespace-nowrap"
                    >
                      <StickyNote className="w-3.5 h-3.5" />
                      {savedItem?.note ? 'Edit Note' : 'Add Note'}
                    </button>
                  )}
                </div>

                {editingNoteId === sol.id ? (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Write a personal shortcut, concept reminder, or trap note..."
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308] resize-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(null)}
                        className="px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveNote(sol)}
                        className="px-3.5 py-1 text-xs font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg cursor-pointer"
                      >
                        Save to Revision
                      </button>
                    </div>
                  </div>
                ) : (
                  savedItem?.note && (
                    <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-950 dark:text-amber-200">
                      <strong>My Note:</strong> {savedItem.note}
                    </div>
                  )
                )}
              </div>
            </article>
          );
        })}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs">
          <span className="font-mono text-slate-500 tabular-nums">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredSolutions.length)} of {filteredSolutions.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 font-semibold cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <span className="font-mono px-2 text-slate-500 tabular-nums">
              {safePage}/{totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 font-semibold cursor-pointer"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

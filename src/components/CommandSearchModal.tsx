import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Layers, Lock, Search, Unlock, X } from 'lucide-react';
import { getFullExamPathLabel } from '../lib/examTree';
import type { Exam, MockTest, Subject } from '../types/platform';

interface CommandSearchModalProps {
  isOpen: boolean;
  exams: Exam[];
  subjects: Subject[];
  tests: MockTest[];
  hasPass: boolean;
  onClose: () => void;
  onOpenExam: (examId: string) => void;
  onStartTest: (test: MockTest) => void;
}

type SearchResultItem =
  | { kind: 'exam'; id: string; title: string; subtitle: string; exam: Exam }
  | { kind: 'test'; id: string; title: string; subtitle: string; test: MockTest; free: boolean }
  | { kind: 'subject'; id: string; title: string; subtitle: string; examId: string };

export function CommandSearchModal({
  isOpen,
  exams,
  subjects,
  tests,
  hasPass,
  onClose,
  onOpenExam,
  onStartTest,
}: CommandSearchModalProps) {
  const [queryText, setQueryText] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQueryText('');
    setActiveIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [isOpen]);

  const examsById = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = queryText.trim().toLowerCase();
    const activeExams = exams.filter((e) => e.isActive);
    const publishedTests = tests.filter((t) => t.isPublished);

    const examHits: SearchResultItem[] = activeExams
      .filter((e) => {
        if (!q) return true;
        const fullPath = getFullExamPathLabel(exams, e.id).toLowerCase();
        return (
          e.name.toLowerCase().includes(q) ||
          e.shortCode.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q) ||
          fullPath.includes(q)
        );
      })
      .slice(0, 6)
      .map((e) => {
        const fullPath = getFullExamPathLabel(exams, e.id);
        return {
          kind: 'exam',
          id: `exam_${e.id}`,
          title: e.name,
          subtitle: fullPath !== e.name ? fullPath : `${e.shortCode} · Exam Category`,
          exam: e,
        };
      });

    const testHits: SearchResultItem[] = publishedTests
      .filter((t) => {
        if (!q) return true;
        const fullPath = getFullExamPathLabel(exams, t.examId).toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          t.sectionLabel.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          fullPath.includes(q)
        );
      })
      .slice(0, 6)
      .map((t) => ({
        kind: 'test',
        id: `test_${t.id}`,
        title: t.title,
        subtitle: `${getFullExamPathLabel(exams, t.examId) || examsById.get(t.examId)?.shortCode || 'EXAM'} · ${t.questionCount} Qs · ${t.durationMinutes}m`,
        test: t,
        free: t.isFreeSample,
      }));

    const subjectHits: SearchResultItem[] = q
      ? subjects
          .filter(
            (s) =>
              s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
          )
          .slice(0, 3)
          .map((s) => ({
            kind: 'subject',
            id: `sub_${s.id}`,
            title: s.name,
            subtitle: `${
              s.examId === 'global'
                ? 'All Exams'
                : examsById.get(s.examId)?.name || 'Exam Subject'
            } · Subject`,
            examId: s.examId === 'global' ? activeExams[0]?.id || '' : s.examId,
          }))
      : [];

    return [...testHits, ...examHits, ...subjectHits];
  }, [queryText, exams, tests, subjects, examsById]);

  useEffect(() => {
    setActiveIndex(0);
  }, [queryText]);

  const handleSelect = (item: SearchResultItem) => {
    onClose();
    if (item.kind === 'exam') {
      onOpenExam(item.exam.id);
    } else if (item.kind === 'test') {
      onStartTest(item.test);
    } else if (item.kind === 'subject' && item.examId) {
      onOpenExam(item.examId);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          results.length > 0 ? (prev - 1 + results.length) % results.length : 0
        );
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        handleSelect(results[activeIndex]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, results, activeIndex]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/50 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick search exams and mock tests"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Jump to any exam, subject, or mock test..."
            className="flex-1 text-sm bg-transparent text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded cursor-pointer"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {results.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No exams, subjects, or tests matched "{queryText}".
            </p>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(item)}
                  className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-slate-800'
                      : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.kind === 'exam' ? (
                      <Layers className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400 shrink-0" />
                    ) : item.kind === 'subject' ? (
                      <BookOpen className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    ) : item.free || hasPass ? (
                      <Unlock className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Use ↑ ↓ arrows to navigate · Enter to open</span>
          <span className="font-mono">Esc to close</span>
        </div>
      </div>
    </div>
  );
}

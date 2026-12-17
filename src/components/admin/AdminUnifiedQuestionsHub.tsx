import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  Copy,
  Download,
  Edit3,
  GitBranch,
  Layers,
  Lock,
  PenLine,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { deduplicateUpscQuestions } from '../../lib/questionParsers';
import { getUpscAncestorChain, saveUpscTestNode } from '../../lib/upscTreeService';
import type {
  HubButtonConfig,
  QuestionType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../../types/platform';
import { AdminAutoBatchGeneratorTab } from './AdminAutoBatchGeneratorTab';
import { AdminQuestionStudioTab } from './AdminQuestionStudioTab';
import { AdminUpscTreeTab } from './AdminUpscTreeTab';
import {
  appendOperationStep,
  createStartOperation,
  IDLE_OPERATION,
  QuestionProgressMonitor,
  type LiveOperationState,
} from './QuestionProgressMonitor';
import { CircuitButton, CircuitSolderPad } from '../CircuitPrimitives';

export type UnifiedHubSection = 'create' | 'manage' | 'tree' | 'batch';

interface AdminUnifiedQuestionsHubProps {
  upscNodes: UpscTreeNode[];
  hubButtons?: HubButtonConfig[];
  seeding: boolean;
  initialSection?: UnifiedHubSection;
  onSeedUpscTree: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function escapeCsvCell(val: string): string {
  const safe = String(val ?? '').replace(/\r?\n/g, ' | ');
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AdminUnifiedQuestionsHub({
  upscNodes,
  hubButtons = [],
  seeding,
  initialSection = 'create',
  onSeedUpscTree,
  onNotify,
}: AdminUnifiedQuestionsHubProps) {
  const [section, setSection] = useState<UnifiedHubSection>(initialSection);
  const [createTargetTestId, setCreateTargetTestId] = useState<string>('');

  // Manager state (Adjust, Edit, Reorder, Bulk Delete questions in ONE clean view)
  const nodeMap = useMemo(() => {
    const map = new Map<string, UpscTreeNode>();
    upscNodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [upscNodes]);

  const testEntries = useMemo(() => {
    return upscNodes
      .filter((n) => n.nodeType === 'test')
      .map((node) => {
        const ancestors = getUpscAncestorChain(node.id, nodeMap);
        const cat = nodeMap.get(node.parentId);
        const branchTitles = ancestors
          .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
          .map((n) => n.title);
        return {
          node,
          examTitle: branchTitles.join(' › ') || 'Exam',
          categoryTitle: cat?.title || 'Tests',
          questionCount: Array.isArray(node.questions) ? node.questions.length : 0,
        };
      })
      .sort(
        (a, b) =>
          a.examTitle.localeCompare(b.examTitle) ||
          a.categoryTitle.localeCompare(b.categoryTitle) ||
          a.node.title.localeCompare(b.node.title)
      );
  }, [upscNodes, nodeMap]);

  const draftCount = useMemo(
    () => testEntries.filter((t) => t.node.isPublished === false).length,
    [testEntries]
  );

  const totalQuestionCount = useMemo(
    () => testEntries.reduce((sum, t) => sum + t.questionCount, 0),
    [testEntries]
  );

  const [selectedManageTestId, setSelectedManageTestId] = useState<string>(
    () => testEntries[0]?.node.id || ''
  );

  const resolvedManageTestId = useMemo(() => {
    if (selectedManageTestId && testEntries.some((t) => t.node.id === selectedManageTestId)) {
      return selectedManageTestId;
    }
    return testEntries[0]?.node.id || '';
  }, [selectedManageTestId, testEntries]);

  const selectedTestNode = useMemo(
    () => testEntries.find((t) => t.node.id === resolvedManageTestId)?.node ?? null,
    [testEntries, resolvedManageTestId]
  );

  // Local editable buffer for the selected test so admin can edit/reorder/delete many items then save once
  const [workingQuestions, setWorkingQuestions] = useState<UpscTreeQuestion[]>([]);
  const [workingPublished, setWorkingPublished] = useState<boolean>(true);
  const [workingIsFree, setWorkingIsFree] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [topicFilter, setTopicFilter] = useState<string>('ALL');
  const [answerFilter, setAnswerFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [jumpTargetIdx, setJumpTargetIdx] = useState<number | null>(null);
  const [jumpValue, setJumpValue] = useState<string>('');
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);
  const [manageOp, setManageOp] = useState<LiveOperationState>(IDLE_OPERATION);
  const [savingManage, setSavingManage] = useState<boolean>(false);

  // Sync working buffer when switching selected test (or when server doc refreshes while clean)
  useEffect(() => {
    if (!selectedTestNode) {
      setWorkingQuestions([]);
      setWorkingPublished(true);
      setWorkingIsFree(false);
      setHasUnsavedChanges(false);
      setSelectedIds(new Set());
      setEditingIndex(null);
      return;
    }
    setWorkingQuestions(
      Array.isArray(selectedTestNode.questions)
        ? selectedTestNode.questions.map((q) => ({
            ...q,
            options: [...q.options] as [string, string, string, string],
            statements: Array.isArray(q.statements) ? [...q.statements] : undefined,
          }))
        : []
    );
    setWorkingPublished(selectedTestNode.isPublished !== false);
    setWorkingIsFree(selectedTestNode.isFree === true);
    setHasUnsavedChanges(false);
    setSelectedIds(new Set());
    setEditingIndex(null);
    setConfirmClearAll(false);
  }, [selectedTestNode]);

  const availableTopics = useMemo(() => {
    const set = new Set<string>();
    workingQuestions.forEach((q) => {
      if (q.topic?.trim()) set.add(q.topic.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [workingQuestions]);

  const filteredIndexedQuestions = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return workingQuestions
      .map((q, index) => ({ q, index }))
      .filter(({ q }) => {
        if (topicFilter !== 'ALL' && (q.topic || '').trim() !== topicFilter) return false;
        if (answerFilter !== 'ALL' && String(q.correctIndex) !== answerFilter) return false;
        if (!needle) return true;
        return (
          q.prompt.toLowerCase().includes(needle) ||
          (q.topic || '').toLowerCase().includes(needle) ||
          q.options.some((o) => o.toLowerCase().includes(needle)) ||
          (q.explanation || '').toLowerCase().includes(needle)
        );
      });
  }, [workingQuestions, searchQuery, topicFilter, answerFilter]);

  const markDirty = (next: UpscTreeQuestion[]) => {
    setWorkingQuestions(next);
    setHasUnsavedChanges(true);
  };

  const handleMoveQuestion = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= workingQuestions.length || fromIdx === toIdx) return;
    const copy = [...workingQuestions];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    if (editingIndex === fromIdx) setEditingIndex(toIdx);
    markDirty(copy);
  };

  const handleDuplicateQuestion = (idx: number) => {
    const target = workingQuestions[idx];
    if (!target) return;
    const clone: UpscTreeQuestion = {
      ...target,
      id: `q_dup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      options: [...target.options] as [string, string, string, string],
      statements: Array.isArray(target.statements) ? [...target.statements] : undefined,
    };
    const copy = [...workingQuestions];
    copy.splice(idx + 1, 0, clone);
    markDirty(copy);
    setEditingIndex(idx + 1);
    onNotify(`Duplicated Q${idx + 1} as Q${idx + 2}. Click Save Changes when ready.`);
  };

  const handleDeleteSingle = (idx: number) => {
    const target = workingQuestions[idx];
    const copy = workingQuestions.filter((_, i) => i !== idx);
    if (target) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }
    if (editingIndex === idx) setEditingIndex(null);
    else if (editingIndex !== null && editingIndex > idx) setEditingIndex(editingIndex - 1);
    markDirty(copy);
  };

  const handleBulkDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const copy = workingQuestions.filter((q) => !selectedIds.has(q.id));
    setSelectedIds(new Set());
    setEditingIndex(null);
    markDirty(copy);
    onNotify(`Removed ${count} selected question${count === 1 ? '' : 's'}. Click Save Changes to commit.`);
  };

  const handleDeduplicate = () => {
    const { unique, duplicateCount } = deduplicateUpscQuestions(workingQuestions, []);
    if (duplicateCount === 0) {
      onNotify('No duplicate questions found in this test.');
      return;
    }
    setSelectedIds(new Set());
    setEditingIndex(null);
    markDirty(unique);
    onNotify(`Removed ${duplicateCount} duplicate question${duplicateCount === 1 ? '' : 's'}. Click Save Changes to commit.`);
  };

  const handleUpdateQuestionField = (
    idx: number,
    updater: (q: UpscTreeQuestion) => UpscTreeQuestion
  ) => {
    const copy = workingQuestions.map((item, i) => (i === idx ? updater(item) : item));
    markDirty(copy);
  };

  const handleRevertChanges = () => {
    if (!selectedTestNode) return;
    setWorkingQuestions(
      Array.isArray(selectedTestNode.questions)
        ? selectedTestNode.questions.map((q) => ({
            ...q,
            options: [...q.options] as [string, string, string, string],
            statements: Array.isArray(q.statements) ? [...q.statements] : undefined,
          }))
        : []
    );
    setWorkingPublished(selectedTestNode.isPublished !== false);
    setWorkingIsFree(selectedTestNode.isFree === true);
    setHasUnsavedChanges(false);
    setSelectedIds(new Set());
    setEditingIndex(null);
    setConfirmClearAll(false);
    onNotify('Reverted unsaved changes.');
  };

  const handleSaveManagedTest = async () => {
    if (!selectedTestNode || savingManage) return;
    setSavingManage(true);
    setManageOp(
      createStartOperation(
        `Saving "${selectedTestNode.title}" (${workingQuestions.length} Qs)`,
        'Validating question stems, options, and answer keys'
      )
    );
    try {
      setManageOp((prev) =>
        appendOperationStep(
          prev,
          45,
          `Writing ${workingQuestions.length} question${workingQuestions.length === 1 ? '' : 's'} to Firestore`,
          workingPublished ? 'Status: Live for students' : 'Status: Saved as Draft'
        )
      );
      await saveUpscTestNode({
        id: selectedTestNode.id,
        parentId: selectedTestNode.parentId,
        title: selectedTestNode.title,
        description: selectedTestNode.description || '',
        sectionTag: selectedTestNode.sectionTag || 'General Studies',
        testStage: selectedTestNode.testStage,
        isLiveWindow: selectedTestNode.isLiveWindow,
        liveWindow: selectedTestNode.liveWindow,
        durationMinutes: selectedTestNode.durationMinutes ?? 60,
        marksPerCorrect: selectedTestNode.marksPerCorrect ?? 1,
        negativeMarks: selectedTestNode.negativeMarks ?? 0.25,
        isFree: workingIsFree,
        singlePriceINR: workingIsFree ? undefined : selectedTestNode.singlePriceINR,
        isPublished: workingPublished,
        sortOrder: selectedTestNode.sortOrder ?? 0,
        questions: workingQuestions,
        mainsPrompts: selectedTestNode.mainsPrompts,
        existingCreatedAt: selectedTestNode.createdAt,
      });

      setHasUnsavedChanges(false);
      setManageOp((prev) =>
        appendOperationStep(
          prev,
          100,
          `Saved ${workingQuestions.length} question${workingQuestions.length === 1 ? '' : 's'} successfully`,
          workingPublished ? 'Live immediately for students' : 'Saved safely as Draft',
          'success'
        )
      );
      onNotify(`Saved changes to "${selectedTestNode.title}" (${workingQuestions.length} Qs).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save changes.';
      setManageOp((prev) => appendOperationStep(prev, prev.percent, 'Save failed', msg, 'error'));
      onNotify(msg, 'error');
    } finally {
      setSavingManage(false);
    }
  };

  const handleExportCsv = () => {
    if (!selectedTestNode || workingQuestions.length === 0) return;
    const header =
      'topic,prompt,optionA,optionB,optionC,optionD,correctAnswer,difficulty,explanation,shortcutTip';
    const rows = workingQuestions.map((q) =>
      [
        escapeCsvCell(q.topic || selectedTestNode.sectionTag || 'General'),
        escapeCsvCell(q.prompt),
        escapeCsvCell(q.options[0] || ''),
        escapeCsvCell(q.options[1] || ''),
        escapeCsvCell(q.options[2] || ''),
        escapeCsvCell(q.options[3] || ''),
        escapeCsvCell(OPTION_LETTERS[q.correctIndex] || 'A'),
        escapeCsvCell(q.difficulty || 'moderate'),
        escapeCsvCell(q.explanation || ''),
        escapeCsvCell(q.shortcutTip || ''),
      ].join(',')
    );
    const slug = selectedTestNode.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48);
    downloadFile(`${slug || 'test'}_questions.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    onNotify(`Exported ${workingQuestions.length} questions as CSV.`);
  };

  const handleExportJson = () => {
    if (!selectedTestNode || workingQuestions.length === 0) return;
    const payload = workingQuestions.map((q) => ({
      topic: q.topic || selectedTestNode.sectionTag || 'General',
      prompt: q.prompt,
      ...(Array.isArray(q.statements) && q.statements.length > 0 ? { statements: q.statements } : {}),
      optionA: q.options[0] || '',
      optionB: q.options[1] || '',
      optionC: q.options[2] || '',
      optionD: q.options[3] || '',
      correctIndex: q.correctIndex,
      difficulty: q.difficulty || 'moderate',
      explanation: q.explanation || '',
      shortcutTip: q.shortcutTip || '',
    }));
    const slug = selectedTestNode.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48);
    downloadFile(
      `${slug || 'test'}_questions.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify(`Exported ${workingQuestions.length} questions as JSON.`);
  };

  const allFilteredSelected =
    filteredIndexedQuestions.length > 0 &&
    filteredIndexedQuestions.every(({ q }) => selectedIds.has(q.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredIndexedQuestions.forEach(({ q }) => next.delete(q.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredIndexedQuestions.forEach(({ q }) => next.add(q.id));
        return next;
      });
    }
  };

  const HUB_MODES: Array<{
    id: UnifiedHubSection;
    label: string;
    subtitle: string;
    badge?: string;
    icon: typeof PenLine;
  }> = [
    {
      id: 'create',
      label: 'Create & Import',
      subtitle: 'Any AI Website, CSV, JSON, Paste, Manual, Built-in AI',
      icon: Plus,
    },
    {
      id: 'manage',
      label: 'Adjust & Delete',
      subtitle: 'Edit, reorder, deduplicate & bulk delete questions',
      badge: `${totalQuestionCount} Qs`,
      icon: Edit3,
    },
    {
      id: 'tree',
      label: 'Exam & Test Tree',
      subtitle: 'Organize exams, categories & tests',
      badge: `${testEntries.length} tests`,
      icon: GitBranch,
    },
    {
      id: 'batch',
      label: 'Auto Draft Queue',
      subtitle: 'Bulk draft test queue & publish review',
      badge: draftCount > 0 ? `${draftCount} drafts` : undefined,
      icon: Sparkles,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Unified One-Stop Header & Mode Switcher */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#CA8A04] dark:text-[#FACC15]" />
              Questions &amp; Tests — Unified Control Hub
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Create, import from any AI website (ChatGPT, Gemini, Claude, DeepSeek), adjust/edit, reorder, and delete questions — all in one place.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold">
              {testEntries.length} Tests
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold">
              {totalQuestionCount} Questions
            </span>
          </div>
        </div>

        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2"
          role="tablist"
          aria-label="Unified question management modes"
        >
          {HUB_MODES.map((m) => {
            const Icon = m.icon;
            const active = section === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(m.id)}
                className={`text-left px-3.5 py-3 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F172A] dark:bg-[#FACC15] border-[#0F172A] dark:border-[#FACC15] text-white dark:text-[#0F172A]'
                    : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-extrabold">
                    <CircuitSolderPad side="inline" energized={active} tone={active ? 'gold' : 'slate'} />
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#FACC15] dark:text-[#0F172A]' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    {m.label}
                  </span>
                  {m.badge && (
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                        active
                          ? 'bg-white/15 dark:bg-black/15 text-[#FACC15] dark:text-[#0F172A]'
                          : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {m.badge}
                    </span>
                  )}
                </div>
                <p
                  className={`text-[11px] mt-1 leading-snug ${
                    active ? 'text-slate-300 dark:text-slate-800' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: CREATE & IMPORT QUESTIONS */}
      {section === 'create' && (
        <AdminQuestionStudioTab
          upscNodes={upscNodes}
          initialSelectedTestId={createTargetTestId || resolvedManageTestId}
          onNotify={onNotify}
        />
      )}

      {/* SECTION 2: ADJUST, EDIT, REORDER & DELETE QUESTIONS */}
      {section === 'manage' && (
        <div className="space-y-4">
          {/* Test Picker + Action Bar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-6 space-y-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Select Test to Adjust or Delete Questions
                </label>
                <select
                  value={resolvedManageTestId}
                  onChange={(e) => {
                    if (hasUnsavedChanges) {
                      onNotify('Please click Save Changes or Revert before switching to another test.', 'error');
                      return;
                    }
                    setSelectedManageTestId(e.target.value);
                  }}
                  className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {testEntries.length === 0 && <option value="">No tests created yet</option>}
                  {testEntries.map((item) => (
                    <option key={item.node.id} value={item.node.id}>
                      {item.examTitle} / {item.categoryTitle} — {item.node.title} ({item.questionCount} Qs ·{' '}
                      {item.node.isPublished === false ? 'Draft' : 'Live'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-6 flex flex-wrap items-center justify-end gap-2">
                {selectedTestNode && (
                  <>
                    <CircuitButton
                      variant="secondary"
                      size="sm"
                      circuitFrom="admin"
                      onClick={() => {
                        setCreateTargetTestId(selectedTestNode.id);
                        setSection('create');
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add More Qs</span>
                    </CircuitButton>
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={workingPublished}
                        onChange={(e) => {
                          setWorkingPublished(e.target.checked);
                          setHasUnsavedChanges(true);
                        }}
                      />
                      {workingPublished ? 'Live to students' : 'Draft only'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setWorkingIsFree((prev) => !prev);
                        setHasUnsavedChanges(true);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                        workingIsFree
                          ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-[#FACC15]'
                      }`}
                    >
                      {workingIsFree ? (
                        <Unlock className="w-3.5 h-3.5" />
                      ) : (
                        <Lock className="w-3.5 h-3.5" />
                      )}
                      <span>{workingIsFree ? 'Free Attempt' : 'Locked (Pass)'}</span>
                    </button>
                    {hasUnsavedChanges && (
                      <CircuitButton
                        variant="secondary"
                        size="sm"
                        circuitFrom="admin"
                        onClick={handleRevertChanges}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Revert</span>
                      </CircuitButton>
                    )}
                    <CircuitButton
                      variant={hasUnsavedChanges ? 'primary' : 'secondary'}
                      size="sm"
                      circuitFrom="admin"
                      disabled={savingManage || !hasUnsavedChanges}
                      onClick={() => void handleSaveManagedTest()}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {savingManage
                          ? 'Saving...'
                          : hasUnsavedChanges
                          ? `Save Changes (${workingQuestions.length} Qs)`
                          : 'All Changes Saved'}
                      </span>
                    </CircuitButton>
                  </>
                )}
              </div>
            </div>

            {manageOp.status !== 'idle' && (
              <QuestionProgressMonitor
                operation={manageOp}
                onDismiss={() => setManageOp(IDLE_OPERATION)}
              />
            )}

            {/* Filter & Bulk Controls */}
            {selectedTestNode && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search question text, option, topic..."
                      className="w-full h-9 pl-8 pr-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <select
                    value={topicFilter}
                    onChange={(e) => setTopicFilter(e.target.value)}
                    className="h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    <option value="ALL">All Topics ({availableTopics.length})</option>
                    {availableTopics.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={answerFilter}
                    onChange={(e) => setAnswerFilter(e.target.value)}
                    className="h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    <option value="ALL">All Keys</option>
                    <option value="0">Key: A</option>
                    <option value="1">Key: B</option>
                    <option value="2">Key: C</option>
                    <option value="3">Key: D</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    {allFilteredSelected ? (
                      <CheckSquare className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    {allFilteredSelected ? 'Unselect Shown' : 'Select Shown'}
                  </button>

                  {selectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={handleBulkDeleteSelected}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Selected ({selectedIds.size})
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleDeduplicate}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    Remove Duplicates
                  </button>

                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={workingQuestions.length === 0}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>

                  <button
                    type="button"
                    onClick={handleExportJson}
                    disabled={workingQuestions.length === 0}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    JSON
                  </button>

                  {workingQuestions.length > 0 &&
                    (!confirmClearAll ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear All
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-xs">
                        <span className="font-bold text-red-700 dark:text-red-300">Clear all?</span>
                        <button
                          type="button"
                          onClick={() => {
                            markDirty([]);
                            setSelectedIds(new Set());
                            setEditingIndex(null);
                            setConfirmClearAll(false);
                          }}
                          className="px-2 py-0.5 rounded bg-red-600 text-white font-bold cursor-pointer"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                        >
                          No
                        </button>
                      </span>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Question List with Inline Editor, Order Adjuster & Delete */}
          {!selectedTestNode ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-3">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                No tests available yet.
              </p>
              <button
                type="button"
                onClick={() => setSection('create')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FACC15] text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create Your First Test &amp; Questions
              </button>
            </div>
          ) : filteredIndexedQuestions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {workingQuestions.length === 0
                  ? 'This test has 0 questions right now.'
                  : 'No questions match your current search/filter.'}
              </p>
              {workingQuestions.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCreateTargetTestId(selectedTestNode.id);
                    setSection('create');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] text-[#0F172A] text-xs font-extrabold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Create or Import Questions Into This Test
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredIndexedQuestions.map(({ q, index }) => {
                const isSelected = selectedIds.has(q.id);
                const isEditing = editingIndex === index;
                const isJumping = jumpTargetIdx === index;

                return (
                  <div
                    key={`${q.id}_${index}`}
                    className={`rounded-2xl border transition-colors ${
                      isEditing
                        ? 'border-[#0F172A] dark:border-[#FACC15] bg-white dark:bg-slate-900 shadow-sm'
                        : isSelected
                        ? 'border-amber-400 dark:border-[#FACC15]/60 bg-amber-50/40 dark:bg-[#FACC15]/5'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    {/* Compact Header Row */}
                    <div className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 flex-1 min-w-[240px]">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          aria-label={`Select question ${index + 1}`}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (checked) next.add(q.id);
                              else next.delete(q.id);
                              return next;
                            });
                          }}
                          className="mt-1 cursor-pointer"
                        />
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="font-mono font-extrabold text-[#0F172A] dark:text-[#FACC15]">
                              Q{index + 1}
                            </span>
                            {q.topic && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                                {q.topic}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-mono font-bold">
                              Ans: {OPTION_LETTERS[q.correctIndex] || 'A'}
                            </span>
                            {q.difficulty && (
                              <span className="text-slate-500 dark:text-slate-400 capitalize">
                                {q.difficulty}
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                            {q.prompt}
                          </p>
                          {!isEditing && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1 text-[11px] text-slate-600 dark:text-slate-400">
                              {q.options.map((opt, oIdx) => (
                                <span
                                  key={oIdx}
                                  className={
                                    oIdx === q.correctIndex
                                      ? 'font-bold text-emerald-700 dark:text-emerald-400'
                                      : ''
                                  }
                                >
                                  {OPTION_LETTERS[oIdx]}. {opt}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Quick Row Controls: Reorder, Jump, Edit, Duplicate, Delete */}
                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="Move Up"
                          disabled={index === 0}
                          onClick={() => handleMoveQuestion(index, index - 1)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Move Down"
                          disabled={index === workingQuestions.length - 1}
                          onClick={() => handleMoveQuestion(index, index + 1)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>

                        {isJumping ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                            <input
                              type="number"
                              min={1}
                              max={workingQuestions.length}
                              value={jumpValue}
                              onChange={(e) => setJumpValue(e.target.value)}
                              className="w-12 h-6 px-1 text-[11px] font-mono bg-transparent text-slate-900 dark:text-white outline-none"
                              placeholder="#"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const targetPos = Math.max(
                                  1,
                                  Math.min(workingQuestions.length, Math.floor(Number(jumpValue) || index + 1))
                                );
                                handleMoveQuestion(index, targetPos - 1);
                                setJumpTargetIdx(null);
                              }}
                              className="p-0.5 text-emerald-600 cursor-pointer"
                              title="Confirm move"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setJumpTargetIdx(null)}
                              className="p-0.5 text-slate-400 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setJumpTargetIdx(index);
                              setJumpValue(String(index + 1));
                            }}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Move to specific question number"
                          >
                            #{index + 1}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setEditingIndex(isEditing ? null : index)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                            isEditing
                              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] border-transparent'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <PenLine className="w-3.5 h-3.5" />
                          {isEditing ? 'Done' : 'Edit'}
                        </button>

                        <button
                          type="button"
                          title="Duplicate Question"
                          onClick={() => handleDuplicateQuestion(index)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          title="Delete Question"
                          onClick={() => handleDeleteSingle(index)}
                          className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Inline Editor */}
                    {isEditing && (
                      <div className="px-4 pb-4 pt-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-3 rounded-b-2xl">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              Topic / Subject
                            </label>
                            <input
                              type="text"
                              value={q.topic || ''}
                              onChange={(e) =>
                                handleUpdateQuestionField(index, (item) => ({
                                  ...item,
                                  topic: e.target.value,
                                }))
                              }
                              className="w-full h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              Question Type
                            </label>
                            <select
                              value={q.questionType || 'single_mcq'}
                              onChange={(e) =>
                                handleUpdateQuestionField(index, (item) => ({
                                  ...item,
                                  questionType: e.target.value as QuestionType,
                                }))
                              }
                              className="w-full h-9 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            >
                              <option value="single_mcq">Single MCQ</option>
                              <option value="multi_statement">Multi-Statement</option>
                              <option value="pair_matching">Pair Matching</option>
                              <option value="assertion_reason">Assertion-Reason</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              Difficulty &amp; Correct Key
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={q.difficulty || 'moderate'}
                                onChange={(e) =>
                                  handleUpdateQuestionField(index, (item) => ({
                                    ...item,
                                    difficulty: e.target.value as 'easy' | 'moderate' | 'hard',
                                  }))
                                }
                                className="h-9 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                              >
                                <option value="easy">Easy</option>
                                <option value="moderate">Moderate</option>
                                <option value="hard">Hard</option>
                              </select>
                              <select
                                value={q.correctIndex}
                                onChange={(e) =>
                                  handleUpdateQuestionField(index, (item) => ({
                                    ...item,
                                    correctIndex: Number(e.target.value) || 0,
                                  }))
                                }
                                className="h-9 px-2 text-xs font-bold rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300"
                              >
                                <option value={0}>Key: A</option>
                                <option value={1}>Key: B</option>
                                <option value={2}>Key: C</option>
                                <option value={3}>Key: D</option>
                              </select>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                            Question Prompt
                          </label>
                          <textarea
                            rows={3}
                            value={q.prompt}
                            onChange={(e) =>
                              handleUpdateQuestionField(index, (item) => ({
                                ...item,
                                prompt: e.target.value,
                              }))
                            }
                            className="w-full p-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {OPTION_LETTERS.map((letter, optIdx) => (
                            <div key={letter} className="space-y-1">
                              <label className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-400">
                                <span>Option {letter}</span>
                                {q.correctIndex === optIdx && (
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    Correct Answer
                                  </span>
                                )}
                              </label>
                              <input
                                type="text"
                                value={q.options[optIdx] || ''}
                                onChange={(e) =>
                                  handleUpdateQuestionField(index, (item) => {
                                    const opts = [...item.options] as [
                                      string,
                                      string,
                                      string,
                                      string
                                    ];
                                    opts[optIdx] = e.target.value;
                                    return { ...item, options: opts };
                                  })
                                }
                                className={`w-full h-9 px-3 text-xs rounded-lg border bg-white dark:bg-slate-900 text-slate-900 dark:text-white ${
                                  q.correctIndex === optIdx
                                    ? 'border-emerald-400 dark:border-emerald-600'
                                    : 'border-slate-200 dark:border-slate-700'
                                }`}
                              />
                            </div>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              Explanation / Solution
                            </label>
                            <textarea
                              rows={2}
                              value={q.explanation || ''}
                              onChange={(e) =>
                                handleUpdateQuestionField(index, (item) => ({
                                  ...item,
                                  explanation: e.target.value,
                                }))
                              }
                              className="w-full p-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              Shortcut Tip (Optional)
                            </label>
                            <textarea
                              rows={2}
                              value={q.shortcutTip || ''}
                              onChange={(e) =>
                                handleUpdateQuestionField(index, (item) => ({
                                  ...item,
                                  shortcutTip: e.target.value,
                                }))
                              }
                              className="w-full p-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: EXAM & TEST TREE */}
      {section === 'tree' && (
        <AdminUpscTreeTab
          nodes={upscNodes}
          hubButtons={hubButtons}
          seeding={seeding}
          onSeedUpscTree={onSeedUpscTree}
          onNotify={onNotify}
        />
      )}

      {/* SECTION 4: AUTO BATCH DRAFT QUEUE */}
      {section === 'batch' && (
        <AdminAutoBatchGeneratorTab upscNodes={upscNodes} onNotify={onNotify} />
      )}
    </div>
  );
}

import { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Code2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  GitBranch,
  Landmark,
  Layers,
  Loader2,
  Plus,
  Shield,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { auth } from '../../lib/firebase';
import {
  parseDelimitedQuestionsAsync,
  parseJsonQuestionsAsync,
  parseSmartTextQuestionsAsync,
  SAMPLE_QUESTIONS_JSON,
  SAMPLE_SMART_TEXT,
  SAMPLE_SPREADSHEET_TSV,
} from '../../lib/questionParsers';
import {
  UPSC_BOARD_ID,
  deleteUpscTreeNodeCascade,
  moveUpscTreeNodeToPosition,
  reorderUpscTreeSiblings,
  saveUpscCategoryNode,
  saveUpscExamNode,
  saveUpscTestNode,
} from '../../lib/upscTreeService';
import type {
  HubButtonConfig,
  QuestionType,
  UpscCategoryType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../../types/platform';
import {
  appendOperationStep,
  createStartOperation,
  IDLE_OPERATION,
  QuestionProgressMonitor,
  type LiveOperationState,
} from './QuestionProgressMonitor';
import {
  VisualDataTree,
  type VisualTreeAction,
  type VisualTreeNode,
} from './VisualDataTree';

interface AdminUpscTreeTabProps {
  nodes: UpscTreeNode[];
  hubButtons?: HubButtonConfig[];
  seeding: boolean;
  onSeedUpscTree: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type ModalScreen =
  | null
  | { type: 'exam'; parentId: string; isSubExam: boolean; editing?: UpscTreeNode }
  | { type: 'category'; parentExamId: string; editing?: UpscTreeNode }
  | { type: 'test'; parentCategoryId: string; editing?: UpscTreeNode };

type QuestionCreatorMode = 'ai' | 'csv' | 'json' | 'smart_text' | 'sheets' | 'manual';

const SAMPLE_QUESTIONS_CSV = [
  'topic,prompt,optionA,optionB,optionC,optionD,correctIndex,explanation,shortcutTip',
  '"Indian Polity","Which Article of the Constitution of India deals with the Right to Constitutional Remedies?","Article 14","Article 19","Article 21","Article 32","D","Article 32 empowers citizens to move the Supreme Court directly for enforcement of Fundamental Rights.","Dr. B.R. Ambedkar called Article 32 the heart and soul of the Constitution."',
  '"Indian Economy","Which institution regulates the Repo Rate in India?","SEBI","Reserve Bank of India (RBI)","NITI Aayog","Ministry of Finance","B","The Monetary Policy Committee (MPC) of the RBI determines the policy repo rate.","Repo = RBI lends to banks against government securities."',
  '"Modern History","The Dandi March (Salt Satyagraha) was launched in which year?","1920","1928","1930","1942","C","Mahatma Gandhi began the 24-day Dandi March from Sabarmati Ashram on 12 March 1930.","1930 marks the launch of the Civil Disobedience Movement."',
].join('\n');

export function AdminUpscTreeTab({
  nodes,
  hubButtons = [],
  seeding,
  onSeedUpscTree,
  onNotify,
}: AdminUpscTreeTabProps) {
  const customTreeRoots = useMemo(
    () =>
      hubButtons
        .filter(
          (b) =>
            b.targetType === 'custom_tree' &&
            b.treeMode !== 'active_recall' &&
            Boolean(b.rootNodeId)
        )
        .map((b) => ({ id: b.rootNodeId!, label: `${b.title} (Page 2 Button)` })),
    [hubButtons]
  );

  const [activeRootBoardId, setActiveRootBoardId] = useState<string>(UPSC_BOARD_ID);
  const activeRootLabel =
    activeRootBoardId === UPSC_BOARD_ID
      ? 'Test Series'
      : customTreeRoots.find((r) => r.id === activeRootBoardId)?.label || 'Custom Tree';

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [modal, setModal] = useState<ModalScreen>(null);
  const [saving, setSaving] = useState(false);
  const [questionMode, setQuestionMode] = useState<QuestionCreatorMode>('ai');
  const [csvImportSummary, setCsvImportSummary] = useState<string | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);
  const [jsonPasteText, setJsonPasteText] = useState('');
  const [smartPasteText, setSmartPasteText] = useState('');
  const [sheetsPasteText, setSheetsPasteText] = useState('');
  const [creatorOps, setCreatorOps] = useState<Record<QuestionCreatorMode, LiveOperationState>>({
    ai: IDLE_OPERATION,
    csv: IDLE_OPERATION,
    json: IDLE_OPERATION,
    smart_text: IDLE_OPERATION,
    sheets: IDLE_OPERATION,
    manual: IDLE_OPERATION,
  });
  const aiAbortRef = useRef<AbortController | null>(null);

  const updateCreatorOp = (
    modeKey: QuestionCreatorMode,
    updater: (prev: LiveOperationState) => LiveOperationState
  ) => {
    setCreatorOps((prev) => ({ ...prev, [modeKey]: updater(prev[modeKey]) }));
  };

  // Screen 1 — Exam / Sub-Exam Node form state
  const [examParentId, setExamParentId] = useState(UPSC_BOARD_ID);
  const [examTitle, setExamTitle] = useState('');
  const [examShortCode, setExamShortCode] = useState('');
  const [examDesc, setExamDesc] = useState('');
  const [examPos, setExamPos] = useState('2');
  const [examNeg, setExamNeg] = useState('0.66');
  const [examPosition, setExamPosition] = useState('1');
  const [examPublished, setExamPublished] = useState(true);

  // Screen 2 — Section / Test Series Tab form state
  const [catParentExamId, setCatParentExamId] = useState('');
  const [catTitle, setCatTitle] = useState('');
  const [catType, setCatType] = useState<UpscCategoryType>('full');
  const [catDesc, setCatDesc] = useState('');
  const [catPosition, setCatPosition] = useState('1');
  const [catPublished, setCatPublished] = useState(true);

  // Screen 3 — Actual Test Node + AI Generator + Questions state
  const [testParentCatId, setTestParentCatId] = useState('');
  const [testTitle, setTestTitle] = useState('');
  const [testDesc, setTestDesc] = useState('');
  const [testSectionTag, setTestSectionTag] = useState('GS Paper I');
  const [testDuration, setTestDuration] = useState('120');
  const [testPos, setTestPos] = useState('2');
  const [testNeg, setTestNeg] = useState('0.66');
  const [testPosition, setTestPosition] = useState('1');
  const [testIsFree, setTestIsFree] = useState(true);
  const [testSinglePriceINR, setTestSinglePriceINR] = useState('');
  const [testLiveEnabled, setTestLiveEnabled] = useState(false);
  const [testLiveStartsAt, setTestLiveStartsAt] = useState('');
  const [testLiveEndsAt, setTestLiveEndsAt] = useState('');
  const [testLiveResultsReleaseAt, setTestLiveResultsReleaseAt] = useState('');
  const [testPublished, setTestPublished] = useState(true);
  const [testQuestions, setTestQuestions] = useState<UpscTreeQuestion[]>([]);

  // AI Question Generator controls inside Screen 3
  const [aiTopic, setAiTopic] = useState('Indian Polity & Constitution');
  const [aiCount, setAiCount] = useState('5');
  const [aiDifficulty, setAiDifficulty] = useState<'moderate' | 'upsc_prelims' | 'hard'>(
    'upsc_prelims'
  );
  const [aiGenerating, setAiGenerating] = useState(false);

  // Quick Manual MCQ composer inside Screen 3
  const [manualType, setManualType] = useState<QuestionType>('single_mcq');
  const [manualTopic, setManualTopic] = useState('Indian Polity');
  const [manualStatements, setManualStatements] = useState('');
  const [manualPrompt, setManualPrompt] = useState('');
  const [manualOptA, setManualOptA] = useState('');
  const [manualOptB, setManualOptB] = useState('');
  const [manualOptC, setManualOptC] = useState('');
  const [manualOptD, setManualOptD] = useState('');
  const [manualCorrect, setManualCorrect] = useState(0);
  const [manualExplanation, setManualExplanation] = useState('');
  const [manualTip, setManualTip] = useState('');

  const nodesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const sortNodes = (list: UpscTreeNode[]) =>
    [...list].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
    );

  const topExamNodes = useMemo(() => {
    if (activeRootBoardId === UPSC_BOARD_ID) {
      return sortNodes(
        nodes.filter(
          (n) =>
            n.nodeType === 'exam' &&
            (n.parentId === UPSC_BOARD_ID ||
              !n.parentId ||
              (!n.parentId.startsWith('custom_root_') && !nodesById.has(n.parentId)))
        )
      );
    }
    return sortNodes(
      nodes.filter((n) => n.nodeType === 'exam' && n.parentId === activeRootBoardId)
    );
  }, [nodes, nodesById, activeRootBoardId]);

  const subExamNodes = useMemo(
    () =>
      sortNodes(
        nodes.filter(
          (n) =>
            n.nodeType === 'sub_exam' ||
            (n.nodeType === 'exam' &&
              n.parentId !== activeRootBoardId &&
              !n.parentId.startsWith('custom_root_') &&
              nodesById.has(n.parentId))
        )
      ),
    [nodes, nodesById, activeRootBoardId]
  );

  const allExamBranchNodes = useMemo(
    () => sortNodes(nodes.filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')),
    [nodes]
  );

  const categoryNodes = useMemo(
    () => sortNodes(nodes.filter((n) => n.nodeType === 'category')),
    [nodes]
  );

  const testNodes = useMemo(
    () => sortNodes(nodes.filter((n) => n.nodeType === 'test')),
    [nodes]
  );

  // Build readable ancestor path label e.g. "UPSC → CSE → Prelims"
  const getNodeBreadcrumb = (nodeId: string): string => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let cursor = nodesById.get(nodeId);
    while (cursor && !seen.has(cursor.id) && cursor.nodeType !== 'board') {
      seen.add(cursor.id);
      chain.unshift(cursor.shortCode || cursor.title);
      cursor = cursor.parentId ? nodesById.get(cursor.parentId) : undefined;
    }
    return chain.join(' → ');
  };

  // Find nearest exam/sub_exam ancestor for marking defaults & AI generation context
  const findNearestExamAncestor = (startId: string): UpscTreeNode | undefined => {
    const seen = new Set<string>();
    let cursor = nodesById.get(startId);
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      if (cursor.nodeType === 'exam' || cursor.nodeType === 'sub_exam') {
        return cursor;
      }
      cursor = cursor.parentId ? nodesById.get(cursor.parentId) : undefined;
    }
    return undefined;
  };

  // Collect self + all descendant IDs (to prevent selecting self/child as parent when editing)
  const getDescendantIdSet = (rootId?: string): Set<string> => {
    const out = new Set<string>();
    if (!rootId) return out;
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (out.has(current)) continue;
      out.add(current);
      nodes.forEach((n) => {
        if (n.parentId === current && !out.has(n.id)) queue.push(n.id);
      });
    }
    return out;
  };

  // Open Screen 1: Exam or Sub-Exam Node
  const openExamScreen = (parentId = activeRootBoardId, editing?: UpscTreeNode) => {
    const resolvedParent = editing?.parentId || parentId || activeRootBoardId;
    const isSubExam =
      editing
        ? editing.nodeType === 'sub_exam' || resolvedParent !== activeRootBoardId
        : resolvedParent !== activeRootBoardId;
    const parentNode = nodesById.get(resolvedParent);
    const siblings = sortNodes(
      nodes.filter(
        (n) =>
          (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
          (n.parentId || activeRootBoardId) === resolvedParent
      )
    );
    const currentPos = editing
      ? Math.max(1, siblings.findIndex((s) => s.id === editing.id) + 1)
      : siblings.length + 1;

    setExamParentId(resolvedParent);
    setExamTitle(editing?.title || '');
    setExamShortCode(editing?.shortCode || '');
    setExamDesc(editing?.description || '');
    setExamPos(String(editing?.defaultMarking?.positive ?? parentNode?.defaultMarking?.positive ?? 2));
    setExamNeg(
      String(editing?.defaultMarking?.negative ?? parentNode?.defaultMarking?.negative ?? 0.66)
    );
    setExamPosition(String(currentPos));
    setExamPublished(editing?.isPublished !== false);
    setModal({ type: 'exam', parentId: resolvedParent, isSubExam, editing });
  };

  // Open Screen 2: Horizontal Section (Category) Node
  const openCategoryScreen = (parentExamId: string, editing?: UpscTreeNode) => {
    const resolvedParent = editing?.parentId || parentExamId || allExamBranchNodes[0]?.id || '';
    const siblings = sortNodes(categoryNodes.filter((c) => c.parentId === resolvedParent));
    const currentPos = editing
      ? Math.max(1, siblings.findIndex((s) => s.id === editing.id) + 1)
      : siblings.length + 1;

    setCatParentExamId(resolvedParent);
    setCatTitle(editing?.title || '');
    setCatType(editing?.categoryType || 'full');
    setCatDesc(editing?.description || '');
    setCatPosition(String(currentPos));
    setCatPublished(editing?.isPublished !== false);
    setModal({ type: 'category', parentExamId: resolvedParent, editing });
  };

  // Open Screen 3: Actual Test Node
  const openTestScreen = (parentCategoryId: string, editing?: UpscTreeNode) => {
    const resolvedCatId = editing?.parentId || parentCategoryId || categoryNodes[0]?.id || '';
    const cat = nodesById.get(resolvedCatId);
    const parentExam = cat ? findNearestExamAncestor(cat.parentId) : undefined;
    const siblings = sortNodes(testNodes.filter((t) => t.parentId === resolvedCatId));
    const currentPos = editing
      ? Math.max(1, siblings.findIndex((s) => s.id === editing.id) + 1)
      : siblings.length + 1;

    setTestParentCatId(resolvedCatId);
    setTestTitle(editing?.title || '');
    setTestDesc(editing?.description || '');
    setTestSectionTag(
      editing?.sectionTag || (cat?.categoryType === 'sectional' ? 'Indian Polity' : 'GS Paper I')
    );
    setTestDuration(String(editing?.durationMinutes ?? (cat?.categoryType === 'full' ? 120 : 30)));
    setTestPos(String(editing?.marksPerCorrect ?? parentExam?.defaultMarking?.positive ?? 2));
    setTestNeg(String(editing?.negativeMarks ?? parentExam?.defaultMarking?.negative ?? 0.66));
    setTestPosition(String(currentPos));
    setTestIsFree(editing?.isFree !== false);
    setTestSinglePriceINR(
      editing?.singlePriceINR && editing.singlePriceINR > 0
        ? String(editing.singlePriceINR)
        : ''
    );
    const toLocalInput = (iso?: string) => {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    const hasLive = Boolean(editing?.liveWindow);
    setTestLiveEnabled(hasLive);
    setTestLiveStartsAt(toLocalInput(editing?.liveWindow?.startsAt));
    setTestLiveEndsAt(toLocalInput(editing?.liveWindow?.endsAt));
    setTestLiveResultsReleaseAt(toLocalInput(editing?.liveWindow?.resultsReleaseAt));
    setTestPublished(editing?.isPublished !== false);
    setTestQuestions(Array.isArray(editing?.questions) ? [...editing.questions] : []);
    setQuestionMode('ai');
    setCsvImportSummary(null);
    setJsonPasteText('');
    setSmartPasteText('');
    setSheetsPasteText('');
    setCreatorOps({
      ai: IDLE_OPERATION,
      csv: IDLE_OPERATION,
      json: IDLE_OPERATION,
      smart_text: IDLE_OPERATION,
      sheets: IDLE_OPERATION,
      manual: IDLE_OPERATION,
    });
    setModal({ type: 'test', parentCategoryId: resolvedCatId, editing });
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_QUESTIONS_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'scorevault_sample_questions.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify('Sample CSV downloaded (scorevault_sample_questions.csv).');
  };

  const handleCsvFileUpload = async (file: File | null) => {
    if (!file) return;
    updateCreatorOp('csv', () =>
      createStartOperation(`CSV Upload (${file.name})`, `Reading ${file.name}`, `${(file.size / 1024).toFixed(1)} KB`)
    );
    try {
      const text = await file.text();
      const result = await parseDelimitedQuestionsAsync(text, {
        defaultTopic: testSectionTag || 'General Studies',
        sourceLabel: 'CSV',
        onProgress: (pct, label, detail) => {
          updateCreatorOp('csv', (prev) => appendOperationStep(prev, Math.min(92, pct), label, detail));
        },
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      const summary = `Imported ${result.questions.length} question${result.questions.length === 1 ? '' : 's'} from ${file.name}${result.skippedCount > 0 ? ` (${result.skippedCount} incomplete row${result.skippedCount === 1 ? '' : 's'} skipped)` : ''}.`;
      setCsvImportSummary(summary);
      updateCreatorOp('csv', (prev) =>
        appendOperationStep(prev, 100, `Appended ${result.questions.length} questions to test draft`, summary, 'success')
      );
      onNotify(summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read CSV file.';
      updateCreatorOp('csv', (prev) => appendOperationStep(prev, prev.percent, 'CSV import failed', msg, 'error'));
      onNotify(msg, 'error');
    } finally {
      if (csvFileInputRef.current) {
        csvFileInputRef.current.value = '';
      }
    }
  };

  const handleJsonImportModal = async (raw: string, label = 'JSON Input') => {
    updateCreatorOp('json', () =>
      createStartOperation(`JSON Import (${label})`, 'Reading JSON payload', `${(raw.length / 1024).toFixed(1)} KB`)
    );
    try {
      const result = await parseJsonQuestionsAsync(raw, {
        defaultTopic: testSectionTag || 'General Studies',
        onProgress: (pct, stepLabel, detail) => {
          updateCreatorOp('json', (prev) => appendOperationStep(prev, Math.min(92, pct), stepLabel, detail));
        },
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      updateCreatorOp('json', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Appended ${result.questions.length} JSON question${result.questions.length === 1 ? '' : 's'}`,
          result.skippedCount > 0 ? `${result.skippedCount} skipped` : 'All entries validated',
          'success'
        )
      );
      onNotify(`Imported ${result.questions.length} question(s) from JSON.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JSON import failed.';
      updateCreatorOp('json', (prev) => appendOperationStep(prev, prev.percent, 'JSON import failed', msg, 'error'));
      onNotify(msg, 'error');
    }
  };

  const handleSmartTextImportModal = async () => {
    updateCreatorOp('smart_text', () =>
      createStartOperation('Smart Text Extractor', 'Scanning pasted questions', `${smartPasteText.length} characters`)
    );
    try {
      const result = await parseSmartTextQuestionsAsync(smartPasteText, {
        defaultTopic: testSectionTag || 'General Studies',
        onProgress: (pct, stepLabel, detail) => {
          updateCreatorOp('smart_text', (prev) => appendOperationStep(prev, Math.min(92, pct), stepLabel, detail));
        },
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      updateCreatorOp('smart_text', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Extracted & appended ${result.questions.length} MCQ${result.questions.length === 1 ? '' : 's'}`,
          result.skippedCount > 0 ? `${result.skippedCount} block(s) skipped` : 'All blocks parsed',
          'success'
        )
      );
      onNotify(`Extracted ${result.questions.length} MCQ(s) from text.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Text extraction failed.';
      updateCreatorOp('smart_text', (prev) => appendOperationStep(prev, prev.percent, 'Text extraction failed', msg, 'error'));
      onNotify(msg, 'error');
    }
  };

  const handleSheetsImportModal = async () => {
    updateCreatorOp('sheets', () =>
      createStartOperation('Excel / Sheets Paste', 'Reading pasted spreadsheet rows', `${sheetsPasteText.length} characters`)
    );
    try {
      const result = await parseDelimitedQuestionsAsync(sheetsPasteText, {
        defaultTopic: testSectionTag || 'General Studies',
        sourceLabel: 'Spreadsheet',
        onProgress: (pct, stepLabel, detail) => {
          updateCreatorOp('sheets', (prev) => appendOperationStep(prev, Math.min(92, pct), stepLabel, detail));
        },
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      updateCreatorOp('sheets', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Appended ${result.questions.length} spreadsheet question${result.questions.length === 1 ? '' : 's'}`,
          result.skippedCount > 0 ? `${result.skippedCount} row(s) skipped` : 'All rows parsed cleanly',
          'success'
        )
      );
      onNotify(`Imported ${result.questions.length} question(s) from spreadsheet.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Spreadsheet parse failed.';
      updateCreatorOp('sheets', (prev) => appendOperationStep(prev, prev.percent, 'Spreadsheet parse failed', msg, 'error'));
      onNotify(msg, 'error');
    }
  };

  // Swap a node with its previous or next sibling and sync immediately to Firestore & website
  const handleMoveSibling = async (
    siblingGroup: UpscTreeNode[],
    currentIndex: number,
    delta: -1 | 1
  ) => {
    const targetIndex = currentIndex + delta;
    if (targetIndex < 0 || targetIndex >= siblingGroup.length || reordering) return;

    const reordered = [...siblingGroup];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(targetIndex, 0, moved);

    setReordering(true);
    try {
      await reorderUpscTreeSiblings(reordered.map((n) => n.id));
      onNotify(`Moved "${moved.title}" to position #${targetIndex + 1} on the website.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not change position.', 'error');
    } finally {
      setReordering(false);
    }
  };

  const handleMoveQuestion = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= testQuestions.length) return;
    setTestQuestions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, item);
      return copy;
    });
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examTitle.trim() || !examShortCode.trim()) {
      onNotify('Please enter both the Exam Name and Short Code.', 'error');
      return;
    }
    setSaving(true);
    try {
      const editing = modal?.type === 'exam' ? modal.editing : undefined;
      const targetParent = examParentId || activeRootBoardId;
      const targetNodeType: 'exam' | 'sub_exam' =
        targetParent === activeRootBoardId ? 'exam' : 'sub_exam';
      const siblings = sortNodes(
        nodes.filter(
          (n) =>
            (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
            (n.parentId || activeRootBoardId) === targetParent
        )
      );
      const desiredPosition = Math.max(1, Math.floor(Number(examPosition) || siblings.length + 1));

      const savedId = await saveUpscExamNode({
        id: editing?.id,
        parentId: targetParent,
        nodeType: targetNodeType,
        title: examTitle,
        shortCode: examShortCode,
        description: examDesc || `${examTitle.trim()} preparation track.`,
        positiveMarks: Number(examPos) || 2,
        negativeMarks: Number(examNeg) || 0.66,
        sortOrder: desiredPosition,
        isPublished: examPublished,
        existingCreatedAt: editing?.createdAt,
      });

      const siblingIds = siblings.map((s) => s.id);
      if (!siblingIds.includes(savedId)) siblingIds.push(savedId);
      await moveUpscTreeNodeToPosition(savedId, siblingIds, desiredPosition);

      onNotify(
        editing
          ? `Saved "${examTitle}" at position #${Math.min(desiredPosition, siblingIds.length)}.`
          : `Added ${targetNodeType === 'sub_exam' ? 'Sub-Exam' : 'Exam'} "${examTitle}" at position #${Math.min(desiredPosition, siblingIds.length)}.`
      );
      setModal(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save exam.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catParentExamId || !catTitle.trim()) {
      onNotify('Please choose which Exam this belongs to and enter a Section Name.', 'error');
      return;
    }
    setSaving(true);
    try {
      const editing = modal?.type === 'category' ? modal.editing : undefined;
      const siblings = sortNodes(categoryNodes.filter((c) => c.parentId === catParentExamId));
      const desiredPosition = Math.max(1, Math.floor(Number(catPosition) || siblings.length + 1));

      const savedId = await saveUpscCategoryNode({
        id: editing?.id,
        parentId: catParentExamId,
        title: catTitle,
        categoryType: catType,
        description: catDesc || `${catTitle.trim()} test series.`,
        sortOrder: desiredPosition,
        isPublished: catPublished,
        existingCreatedAt: editing?.createdAt,
      });

      const siblingIds = siblings.map((s) => s.id);
      if (!siblingIds.includes(savedId)) siblingIds.push(savedId);
      await moveUpscTreeNodeToPosition(savedId, siblingIds, desiredPosition);

      onNotify(
        editing
          ? `Saved section "${catTitle}" at position #${Math.min(desiredPosition, siblingIds.length)}.`
          : `Added section "${catTitle}" at position #${Math.min(desiredPosition, siblingIds.length)}.`
      );
      setModal(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save section.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testParentCatId || !testTitle.trim()) {
      onNotify('Please pick a Section and enter a Test Name.', 'error');
      return;
    }
    if (testQuestions.length === 0) {
      onNotify('Add at least 1 question manually or click "Generate with AI" first.', 'error');
      return;
    }
    setSaving(true);
    try {
      const editing = modal?.type === 'test' ? modal.editing : undefined;
      const siblings = sortNodes(testNodes.filter((t) => t.parentId === testParentCatId));
      const desiredPosition = Math.max(1, Math.floor(Number(testPosition) || siblings.length + 1));

      let resolvedLiveWindow:
        | { startsAt: string; endsAt: string; resultsReleaseAt: string }
        | undefined;
      if (testLiveEnabled) {
        if (!testLiveStartsAt || !testLiveEndsAt || !testLiveResultsReleaseAt) {
          onNotify(
            'Fill in Start, End, and Results Release times for the Live Mock window (or turn it off).',
            'error'
          );
          setSaving(false);
          return;
        }
        const sMs = Date.parse(testLiveStartsAt);
        const eMs = Date.parse(testLiveEndsAt);
        const rMs = Date.parse(testLiveResultsReleaseAt);
        if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || !Number.isFinite(rMs) || eMs <= sMs) {
          onNotify('Live Mock End Time must be later than Start Time.', 'error');
          setSaving(false);
          return;
        }
        resolvedLiveWindow = {
          startsAt: new Date(sMs).toISOString(),
          endsAt: new Date(eMs).toISOString(),
          resultsReleaseAt: new Date(Math.max(eMs, rMs)).toISOString(),
        };
      }

      const savedId = await saveUpscTestNode({
        id: editing?.id,
        parentId: testParentCatId,
        title: testTitle,
        description: testDesc || 'Practice test with detailed explanations.',
        sectionTag: testSectionTag,
        isLiveWindow: Boolean(resolvedLiveWindow),
        liveWindow: resolvedLiveWindow,
        durationMinutes: Number(testDuration) || 60,
        marksPerCorrect: Number(testPos) || 2,
        negativeMarks: Number(testNeg) || 0.66,
        isFree: testIsFree,
        singlePriceINR:
          !testIsFree && Number(testSinglePriceINR) > 0
            ? Math.round(Number(testSinglePriceINR))
            : undefined,
        isPublished: testPublished,
        sortOrder: desiredPosition,
        questions: testQuestions,
        existingCreatedAt: editing?.createdAt,
      });

      const siblingIds = siblings.map((s) => s.id);
      if (!siblingIds.includes(savedId)) siblingIds.push(savedId);
      await moveUpscTreeNodeToPosition(savedId, siblingIds, desiredPosition);

      onNotify(
        editing
          ? `Saved "${testTitle}" as Test #${String(Math.min(desiredPosition, siblingIds.length)).padStart(2, '0')} (${testQuestions.length} Qs).`
          : `Published "${testTitle}" as Test #${String(Math.min(desiredPosition, siblingIds.length)).padStart(2, '0')} (${testQuestions.length} Qs).`
      );
      setModal(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save test.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateAiQuestions = async () => {
    const user = auth.currentUser;
    if (!user) {
      onNotify('Please sign in as an Admin to generate questions.', 'error');
      return;
    }
    const requestedCount = Math.max(3, Math.min(20, Number(aiCount) || 5));
    const topicLabel = aiTopic.trim() || testSectionTag || 'Indian Polity';
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiGenerating(true);
    updateCreatorOp('ai', () =>
      createStartOperation(`AI Generator (${requestedCount} MCQs)`, 'Authenticating admin session', `Topic: ${topicLabel}`)
    );

    try {
      const token = await user.getIdToken();
      const cat = nodesById.get(testParentCatId);
      const exam = cat ? findNearestExamAncestor(cat.parentId) : undefined;
      const examBreadcrumb = cat ? getNodeBreadcrumb(cat.parentId) : 'UPSC CSE (Civil Services)';

      updateCreatorOp('ai', (prev) =>
        appendOperationStep(
          prev,
          35,
          `Requesting ${requestedCount} structured MCQs from Gemini`,
          `${examBreadcrumb || exam?.title || 'Exam'} · Difficulty: ${aiDifficulty}`
        )
      );

      const requestPayload = JSON.stringify({
        examTitle: examBreadcrumb || exam?.title || 'UPSC CSE (Civil Services)',
        categoryTitle: cat?.title || 'Full-Length Tests',
        sectionTag: testSectionTag || 'General Studies',
        topic: topicLabel,
        count: requestedCount,
        difficulty: aiDifficulty,
      });

      let res: Response | null = null;
      let data: { questions?: UpscTreeQuestion[]; error?: string } = {};

      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (attempt > 0) {
          updateCreatorOp('ai', (prev) =>
            appendOperationStep(
              prev,
              48,
              'AI model momentarily busy — retrying automatically',
              'Switching to fast backup capacity'
            )
          );
          await new Promise((r) => setTimeout(r, 900));
        }

        res = await fetch('/api/admin/upsc-tree/generate-questions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
          body: requestPayload,
        });

        data = (await res.json().catch(() => ({}))) as {
          questions?: UpscTreeQuestion[];
          error?: string;
        };

        if (res.ok && Array.isArray(data.questions)) {
          break;
        }
        const isTransient = res.status === 502 || res.status === 503 || res.status === 504;
        if (!isTransient || attempt === 1) {
          throw new Error(data.error || `AI question generation failed (HTTP ${res.status}).`);
        }
      }

      updateCreatorOp('ai', (prev) =>
        appendOperationStep(prev, 78, 'Parsing & validating structured JSON response', 'Checking options and solutions')
      );

      if (!res?.ok || !Array.isArray(data.questions)) {
        throw new Error(data.error || 'AI question generation failed.');
      }
      setTestQuestions((prev) => [...prev, ...data.questions!]);
      if (!testTitle.trim()) {
        setTestTitle(`${exam?.shortCode || 'UPSC'} — ${aiTopic.trim() || testSectionTag} Mock`);
      }
      updateCreatorOp('ai', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Appended ${data.questions!.length} AI question${data.questions!.length === 1 ? '' : 's'} to test draft`,
          'Click Save / Publish Test below to commit to Firestore',
          'success'
        )
      );
      onNotify(`Generated ${data.questions.length} authentic MCQs!`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateCreatorOp('ai', (prev) =>
          appendOperationStep(prev, prev.percent, 'Generation stopped by admin', undefined, 'cancelled')
        );
      } else {
        const msg = err instanceof Error ? err.message : 'AI generation failed.';
        updateCreatorOp('ai', (prev) => appendOperationStep(prev, prev.percent, 'AI generation failed', msg, 'error'));
        onNotify(msg, 'error');
      }
    } finally {
      aiAbortRef.current = null;
      setAiGenerating(false);
    }
  };

  const handleAddManualQuestion = () => {
    updateCreatorOp('manual', () =>
      createStartOperation('Manual Question Entry', 'Validating stem and 4 options')
    );
    if (
      !manualPrompt.trim() ||
      !manualOptA.trim() ||
      !manualOptB.trim() ||
      !manualOptC.trim() ||
      !manualOptD.trim()
    ) {
      updateCreatorOp('manual', (prev) =>
        appendOperationStep(prev, 35, 'Validation failed', 'Fill in the question prompt and all 4 options.', 'error')
      );
      onNotify('Fill in the question prompt and all 4 options.', 'error');
      return;
    }
    const statements = manualStatements
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextQ: UpscTreeQuestion = {
      id: `q_${Date.now().toString(36)}`,
      topic: manualTopic.trim() || testSectionTag || 'General Studies',
      questionType: manualType,
      ...(statements.length > 0 ? { statements } : {}),
      prompt: manualPrompt.trim(),
      options: [manualOptA.trim(), manualOptB.trim(), manualOptC.trim(), manualOptD.trim()],
      correctIndex: manualCorrect,
      explanation: manualExplanation.trim() || 'Review the syllabus concept for this item.',
      ...(manualTip.trim() ? { shortcutTip: manualTip.trim() } : {}),
    };
    setTestQuestions((prev) => [...prev, nextQ]);
    setManualPrompt('');
    setManualStatements('');
    setManualOptA('');
    setManualOptB('');
    setManualOptC('');
    setManualOptD('');
    setManualExplanation('');
    setManualTip('');
    updateCreatorOp('manual', (prev) =>
      appendOperationStep(
        prev,
        100,
        'Added manual question to test draft',
        `Option ${['A', 'B', 'C', 'D'][manualCorrect]} marked correct`,
        'success'
      )
    );
    onNotify('Question added to test draft.');
  };

  const handleCascadeDelete = async (node: UpscTreeNode) => {
    setDeletingId(node.id);
    try {
      const removed = await deleteUpscTreeNodeCascade(node.id, nodes);
      setConfirmDeleteId(null);
      onNotify(`Deleted "${node.title}" (${removed} node${removed === 1 ? '' : 's'} removed).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  // Build recursive VisualDataTree nodes from Firestore upscTree records
  const examTreeRoots = useMemo<VisualTreeNode<UpscTreeNode>[]>(() => {
    const childrenByParent = new Map<string, UpscTreeNode[]>();
    for (const n of nodes) {
      if (n.nodeType === 'board') continue;
      const pKey =
        n.parentId && (nodesById.has(n.parentId) || n.parentId.startsWith('custom_root_'))
          ? n.parentId
          : UPSC_BOARD_ID;
      const arr = childrenByParent.get(pKey) || [];
      arr.push(n);
      childrenByParent.set(pKey, arr);
    }

    const typeRank = (t: UpscTreeNode['nodeType']) =>
      t === 'exam' ? 0 : t === 'sub_exam' ? 1 : t === 'category' ? 2 : 3;

    const getSortedChildren = (parentId: string) =>
      [...(childrenByParent.get(parentId) || [])].sort(
        (a, b) =>
          typeRank(a.nodeType) - typeRank(b.nodeType) ||
          (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
          a.title.localeCompare(b.title)
      );

    const makeInlineConfirm = (node: UpscTreeNode, warningLabel: string) =>
      confirmDeleteId === node.id ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-2.5 py-1.5">
          <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 truncate">
            {warningLabel}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={deletingId === node.id}
              onClick={() => void handleCascadeDelete(node)}
              className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-60"
            >
              {deletingId === node.id ? '...' : 'Delete'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteId(null)}
              className="px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : undefined;

    const visited = new Set<string>();

    const buildReorderControls = (
      node: UpscTreeNode,
      sameTypeSiblings: UpscTreeNode[],
      kindWord: string
    ) => {
      const idx = sameTypeSiblings.findIndex((s) => s.id === node.id);
      if (idx === -1) return undefined;
      return {
        positionLabel: `#${idx + 1}`,
        canMovePrev: idx > 0,
        canMoveNext: idx < sameTypeSiblings.length - 1,
        busy: reordering,
        onMovePrev: () => void handleMoveSibling(sameTypeSiblings, idx, -1),
        onMoveNext: () => void handleMoveSibling(sameTypeSiblings, idx, 1),
        prevTitle: `Move this ${kindWord} earlier (becomes #${idx})`,
        nextTitle: `Move this ${kindWord} later (becomes #${idx + 2})`,
      };
    };

    const buildNode = (
      node: UpscTreeNode,
      siblingPool: UpscTreeNode[]
    ): VisualTreeNode<UpscTreeNode> => {
      visited.add(node.id);
      const rawChildren = getSortedChildren(node.id).filter((c) => !visited.has(c.id));
      const visualChildren = rawChildren.map((c) => buildNode(c, rawChildren));

      if (node.nodeType === 'exam' || node.nodeType === 'sub_exam') {
        const isSub = node.nodeType === 'sub_exam' || node.parentId !== activeRootBoardId;
        const examSiblings = siblingPool.filter(
          (s) => s.nodeType === 'exam' || s.nodeType === 'sub_exam'
        );
        const pos = node.defaultMarking?.positive ?? 2;
        const neg = node.defaultMarking?.negative ?? 0.66;
        const subCount = rawChildren.filter(
          (c) => c.nodeType === 'sub_exam' || c.nodeType === 'exam'
        ).length;
        const tabCount = rawChildren.filter((c) => c.nodeType === 'category').length;

        const actions: VisualTreeAction[] = [
          {
            id: `add-tab-${node.id}`,
            label: 'Section',
            tone: 'primary',
            icon: <FolderPlus className="w-3 h-3" />,
            onClick: () => openCategoryScreen(node.id),
            title: `Add a Section (PYQ, Full Length, Sectional Test, or custom) inside ${node.title}`,
          },
          {
            id: `add-sub-${node.id}`,
            label: 'Sub-Exam',
            tone: 'dark',
            icon: <GitBranch className="w-3 h-3" />,
            onClick: () => openExamScreen(node.id),
            title: `Add a Sub-Exam inside ${node.title}`,
          },
        ];

        return {
          id: node.id,
          parentId: node.parentId,
          kindLabel: isSub ? 'Sub-Exam' : 'Exam',
          title: node.title,
          subtitle: node.shortCode ? `Code: ${node.shortCode}` : node.description,
          meta: [
            `+${pos}/-${neg}`,
            ...(subCount > 0 ? [`${subCount} sub`] : []),
            `${tabCount} ${tabCount === 1 ? 'section' : 'sections'}`,
          ],
          accent: isSub ? 'amber' : 'gold',
          paused: node.isPublished === false,
          reorderControls: buildReorderControls(node, examSiblings, isSub ? 'sub-exam' : 'exam'),
          actions,
          iconActions: [
            {
              id: `edit-${node.id}`,
              label: 'Edit',
              icon: <Edit3 className="w-3.5 h-3.5" />,
              onClick: () => openExamScreen(node.parentId || activeRootBoardId, node),
              title: `Edit ${node.title} or change its position`,
            },
            {
              id: `del-${node.id}`,
              label: 'Delete',
              tone: 'danger',
              icon: <Trash2 className="w-3.5 h-3.5" />,
              onClick: () => setConfirmDeleteId(node.id),
              title: `Delete ${node.title} and everything inside it`,
            },
          ],
          inlineConfirm: makeInlineConfirm(node, 'Delete this and everything inside?'),
          children: visualChildren,
          raw: node,
        };
      }

      if (node.nodeType === 'category') {
        const categorySiblings = siblingPool.filter((s) => s.nodeType === 'category');
        const testCount = rawChildren.filter((c) => c.nodeType === 'test').length;
        const typeLabel =
          node.categoryType === 'full'
            ? 'Full-Length'
            : node.categoryType === 'pyp'
            ? 'PYQs'
            : 'Sectional';

        return {
          id: node.id,
          parentId: node.parentId,
          kindLabel: 'Section',
          title: node.title,
          subtitle: node.description,
          meta: [typeLabel, `${testCount} ${testCount === 1 ? 'test' : 'tests'}`],
          accent: 'slate',
          paused: node.isPublished === false,
          reorderControls: buildReorderControls(node, categorySiblings, 'section'),
          actions: [
            {
              id: `add-test-${node.id}`,
              label: 'Add Test',
              tone: 'primary',
              icon: <Plus className="w-3 h-3" />,
              onClick: () => openTestScreen(node.id),
              title: `Create a test inside ${node.title} using AI Generator, CSV upload, or manual entry`,
            },
          ],
          iconActions: [
            {
              id: `edit-${node.id}`,
              label: 'Edit',
              icon: <Edit3 className="w-3.5 h-3.5" />,
              onClick: () => openCategoryScreen(node.parentId, node),
              title: `Edit ${node.title} or change its left-to-right order`,
            },
            {
              id: `del-${node.id}`,
              label: 'Delete',
              tone: 'danger',
              icon: <Trash2 className="w-3.5 h-3.5" />,
              onClick: () => setConfirmDeleteId(node.id),
              title: `Delete ${node.title} and all tests inside it`,
            },
          ],
          inlineConfirm: makeInlineConfirm(node, 'Delete section & its tests?'),
          children: visualChildren,
          raw: node,
        };
      }

      // Leaf: Actual Test Node
      const testSiblings = siblingPool.filter((s) => s.nodeType === 'test');
      const qLen = Array.isArray(node.questions) ? node.questions.length : 0;
      return {
        id: node.id,
        parentId: node.parentId,
        kindLabel: 'Test',
        title: node.title,
        subtitle: node.sectionTag || 'Mock Test',
        meta: [
          node.isFree !== false ? 'Free' : 'Pro Pass',
          `${qLen} Qs`,
          `${node.durationMinutes ?? 60}m`,
        ],
        accent: 'emerald',
        paused: node.isPublished === false,
        reorderControls: buildReorderControls(node, testSiblings, 'test'),
        actions: [
          {
            id: `edit-qs-${node.id}`,
            label: 'Edit / Questions',
            tone: 'subtle',
            icon: <Edit3 className="w-3 h-3" />,
            onClick: () => openTestScreen(node.parentId, node),
            title: `Edit test details, order, and questions`,
          },
        ],
        iconActions: [
          {
            id: `del-${node.id}`,
            label: 'Delete',
            tone: 'danger',
            icon: <Trash2 className="w-3.5 h-3.5" />,
            onClick: () => setConfirmDeleteId(node.id),
            title: `Delete ${node.title}`,
          },
        ],
        inlineConfirm: makeInlineConfirm(node, 'Delete this test?'),
        children: [],
        raw: node,
      };
    };

    const topLevelRaw = getSortedChildren(activeRootBoardId);
    const topLevelVisualChildren = topLevelRaw
      .filter((c) => !visited.has(c.id))
      .map((c) => buildNode(c, topLevelRaw));

    return [
      {
        id: activeRootBoardId,
        parentId: null,
        kindLabel: 'Page 2 Button Root',
        title: activeRootLabel,
        subtitle: 'Everything below shows on your website in exact #1, #2, #3 order',
        meta: [
          `${topExamNodes.length} ${topExamNodes.length === 1 ? 'exam' : 'exams'}`,
          `${subExamNodes.length} sub`,
          `${categoryNodes.length} sections`,
          `${testNodes.length} tests`,
        ],
        accent: 'root',
        actions: [
          {
            id: 'root-add-exam',
            label: 'Add Exam',
            tone: 'primary',
            icon: <Plus className="w-3 h-3" />,
            onClick: () => openExamScreen(activeRootBoardId),
            title: 'Add a new main exam to this track',
          },
        ],
        children: topLevelVisualChildren,
      },
    ];
  }, [
    nodes,
    nodesById,
    activeRootBoardId,
    activeRootLabel,
    confirmDeleteId,
    deletingId,
    reordering,
    topExamNodes.length,
    subExamNodes.length,
    categoryNodes.length,
    testNodes.length,
  ]);

  const disallowedParentsForEditingExam = useMemo(
    () => (modal?.type === 'exam' && modal.editing ? getDescendantIdSet(modal.editing.id) : new Set<string>()),
    [modal, nodes]
  );

  return (
    <div className="space-y-5">
      {/* Compact Header & Primary Action Bar */}
      <div className="rounded-2xl bg-[#0F172A] text-white p-5 sm:p-6 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
              Exams, Sections &amp; Tests Tree
            </h2>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed max-w-2xl">
              Control everything students see on the website. Click{' '}
              <span className="text-[#FACC15] font-semibold">← →</span> (or{' '}
              <span className="text-[#FACC15] font-semibold">↑ ↓</span> in Outline View) on any
              exam, sub-exam, section tab, or test to instantly change its position and number on
              the live website.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {customTreeRoots.length > 0 && (
            <select
              value={activeRootBoardId}
              onChange={(e) => setActiveRootBoardId(e.target.value)}
              aria-label="Switch Exam Tree Root"
              className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs font-bold text-white"
            >
              <option value={UPSC_BOARD_ID} className="bg-[#0F172A] text-white">
                Main Test Series
              </option>
              {customTreeRoots.map((root) => (
                <option key={root.id} value={root.id} className="bg-[#0F172A] text-white">
                  {root.label}
                </option>
              ))}
            </select>
          )}
          {topExamNodes.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedUpscTree}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {seeding ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />
              )}
              <span>Load Sample UPSC Setup</span>
            </button>
          )}

          {allExamBranchNodes.length > 0 && (
            <button
              type="button"
              onClick={() => openCategoryScreen(allExamBranchNodes[0].id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-extrabold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderPlus className="w-4 h-4 text-[#FACC15]" />
              <span>Add Section</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openExamScreen(activeRootBoardId)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Exam</span>
          </button>
        </div>
      </div>

      {/* Quick Live Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-[#0F172A] dark:text-white block">
              Main Exams
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Shown on Explore page
            </span>
          </div>
          <span className="text-lg font-extrabold text-[#0F172A] dark:text-white font-mono tabular-nums">
            {topExamNodes.length}
          </span>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-[#0F172A] dark:text-white block">Sub-Exams</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Branches inside exams
            </span>
          </div>
          <span className="text-lg font-extrabold text-amber-700 dark:text-[#FACC15] font-mono tabular-nums">
            {subExamNodes.length}
          </span>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-[#0F172A] dark:text-white block">
              Section Tabs
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Left-to-right tabs
            </span>
          </div>
          <span className="text-lg font-extrabold text-[#0F172A] dark:text-white font-mono tabular-nums">
            {categoryNodes.length}
          </span>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-[#0F172A] dark:text-white block">
              Live Tests
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Ready for students
            </span>
          </div>
          <span className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
            {testNodes.length}
          </span>
        </div>
      </div>

      {/* INTERACTIVE VISUAL DATA TREE */}
      <VisualDataTree
        roots={examTreeRoots}
        searchPlaceholder="Find an exam, section, or test..."
        defaultLayout="diagram"
        legendItems={[
          { label: 'Website Home', colorClass: 'bg-[#0F172A] border border-[#FACC15]' },
          { label: 'Exam', colorClass: 'bg-[#FACC15]' },
          { label: 'Sub-Exam', colorClass: 'bg-amber-300' },
          { label: 'Section Tab (Left → Right)', colorClass: 'bg-slate-400' },
          { label: 'Playable Test (#1, #2, #3)', colorClass: 'bg-emerald-500' },
        ]}
      />

      {/* ===================================================================== */}
      {/* DEDICATED NODE CREATION / EDIT MODALS                                 */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {modal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className={`w-full ${
                modal.type === 'test' ? 'max-w-3xl' : 'max-w-lg'
              } rounded-2xl border-2 border-[#FACC15] bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto`}
            >
              {/* Modal Header */}
              <div className="bg-[#0F172A] text-white px-5 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
                    {modal.type === 'exam' ? (
                      <Shield className="w-5 h-5" />
                    ) : modal.type === 'category' ? (
                      <Layers className="w-5 h-5" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                  </span>
                  <div>
                    <p className="text-[11px] font-bold text-[#FACC15]">
                      {modal.type === 'exam'
                        ? examParentId === activeRootBoardId
                          ? 'Main Exam on Website'
                          : 'Sub-Exam Inside an Exam'
                        : modal.type === 'category'
                        ? 'Horizontal Section Tab'
                        : 'Playable Student Test'}
                    </p>
                    <h3 className="text-base font-extrabold">
                      {modal.editing ? 'Edit' : 'Add'}{' '}
                      {modal.type === 'exam'
                        ? examParentId === activeRootBoardId
                          ? 'Exam'
                          : 'Sub-Exam'
                        : modal.type === 'category'
                        ? 'Section Tab'
                        : 'Test & Questions'}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* TYPE 1 SCREEN: EXAM OR SUB-EXAM NODE FORM */}
              {modal.type === 'exam' && (
                <form onSubmit={(e) => void handleSaveExam(e)} className="p-5 space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Parent Node in Tree *
                    </label>
                    <select
                      value={examParentId}
                      onChange={(e) => setExamParentId(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
                    >
                      <option value={activeRootBoardId}>
                        Root · {activeRootLabel} (Top-Level Exam)
                      </option>
                      {allExamBranchNodes
                        .filter((n) => !disallowedParentsForEditingExam.has(n.id))
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            Under: {getNodeBreadcrumb(n.id) || n.title} (Sub-Exam)
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        {examParentId === activeRootBoardId ? 'Exam Name *' : 'Sub-Exam Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={examTitle}
                        onChange={(e) => setExamTitle(e.target.value)}
                        placeholder={
                          examParentId === activeRootBoardId
                            ? 'e.g. Banking, SSC, UPSC'
                            : 'e.g. SBI, IBPS, CSE Prelims'
                        }
                        className="w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Short Code *
                      </label>
                      <input
                        type="text"
                        required
                        value={examShortCode}
                        onChange={(e) => setExamShortCode(e.target.value.toUpperCase())}
                        placeholder="CSE"
                        className="w-full px-3 py-2.5 text-sm font-mono uppercase border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Short Description
                    </label>
                    <textarea
                      rows={2}
                      value={examDesc}
                      onChange={(e) => setExamDesc(e.target.value)}
                      placeholder="Concise 1-line summary shown to students"
                      className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Website Position #
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={examPosition}
                        onChange={(e) => setExamPosition(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Marks for Right (+)
                      </label>
                      <input
                        type="number"
                        step="0.25"
                        min="0.25"
                        max="20"
                        value={examPos}
                        onChange={(e) => setExamPos(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Marks Cut for Wrong (-)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="10"
                        value={examNeg}
                        onChange={(e) => setExamNeg(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Position #1 appears first on the website. Position #2 appears second, and so on.
                  </p>

                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={examPublished}
                      onChange={(e) => setExamPublished(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Visible to students immediately
                  </label>

                  <div className="pt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setModal(null)}
                      className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Save {examParentId === activeRootBoardId ? 'Exam' : 'Sub-Exam'}
                    </button>
                  </div>
                </form>
              )}

              {/* TYPE 2 SCREEN: EXAM SECTION NODE FORM (PYQ, FULL LENGTH, SECTIONAL, OR CUSTOM) */}
              {modal.type === 'category' && (
                <form onSubmit={(e) => void handleSaveCategory(e)} className="p-5 space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Parent Exam / Sub-Exam *
                    </label>
                    <select
                      required
                      value={catParentExamId}
                      onChange={(e) => setCatParentExamId(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
                    >
                      {allExamBranchNodes.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {getNodeBreadcrumb(ex.id) || ex.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Quick 1-Click Section Presets */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      Quick Section Presets (or type any custom section name below)
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          {
                            label: 'PYQ',
                            type: 'pyp' as UpscCategoryType,
                            desc: 'Previous Year Question Papers with detailed solutions',
                          },
                          {
                            label: 'Full Length',
                            type: 'full' as UpscCategoryType,
                            desc: 'Complete exam-pattern full-length timed mock tests',
                          },
                          {
                            label: 'Sectional Test',
                            type: 'sectional' as UpscCategoryType,
                            desc: 'Focused subject & topic-wise sectional practice tests',
                          },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setCatTitle(preset.label);
                            setCatType(preset.type);
                            if (!catDesc.trim()) setCatDesc(preset.desc);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                            catTitle.trim().toLowerCase() === preset.label.toLowerCase()
                              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#0F172A] dark:hover:border-[#FACC15]'
                          }`}
                        >
                          + {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Section Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={catTitle}
                        onChange={(e) => setCatTitle(e.target.value)}
                        placeholder="e.g. PYQ, Full Length, Sectional Test"
                        className="w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Section Type
                      </label>
                      <select
                        value={catType}
                        onChange={(e) => setCatType(e.target.value as UpscCategoryType)}
                        className="w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
                      >
                        <option value="full">Full Length</option>
                        <option value="sectional">Sectional Test</option>
                        <option value="pyp">PYQ (Previous Year Papers)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Left-to-Right Position #
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={catPosition}
                        onChange={(e) => setCatPosition(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm font-mono font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sections appear as clear tabs under this exam on the student page. Position #1
                    opens first by default.
                  </p>

                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Short Explanation for Students
                    </label>
                    <input
                      type="text"
                      value={catDesc}
                      onChange={(e) => setCatDesc(e.target.value)}
                      placeholder="e.g. Complete timed mock papers with detailed solutions"
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={catPublished}
                      onChange={(e) => setCatPublished(e.target.checked)}
                    />
                    Visible to students
                  </label>

                  <div className="pt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setModal(null)}
                      className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Save Section
                    </button>
                  </div>
                </form>
              )}

              {/* TYPE 3 SCREEN: ACTUAL TEST NODE + AI GENERATOR + QUESTIONS */}
              {modal.type === 'test' && (
                <form
                  onSubmit={(e) => void handleSaveTest(e)}
                  className="p-5 max-h-[82vh] overflow-y-auto space-y-5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Parent Test Series Tab *
                      </label>
                      <select
                        required
                        value={testParentCatId}
                        onChange={(e) => setTestParentCatId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
                      >
                        {categoryNodes.map((c) => {
                          const path = getNodeBreadcrumb(c.parentId);
                          return (
                            <option key={c.id} value={c.id}>
                              {path ? `${path} → ` : ''}
                              {c.title}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Section / Subject Tag
                      </label>
                      <input
                        type="text"
                        value={testSectionTag}
                        onChange={(e) => setTestSectionTag(e.target.value)}
                        placeholder="e.g. GS Paper I / Indian Polity"
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Test Title *
                      </label>
                      <input
                        type="text"
                        required
                        value={testTitle}
                        onChange={(e) => setTestTitle(e.target.value)}
                        placeholder="e.g. UPSC CSE Prelims 2026 — GS Paper I Grand Mock 02"
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Test Number / Order #
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={testPosition}
                        onChange={(e) => setTestPosition(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Time Limit (mins)
                      </label>
                      <input
                        type="number"
                        min="5"
                        max="360"
                        value={testDuration}
                        onChange={(e) => setTestDuration(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Right (+)
                      </label>
                      <input
                        type="number"
                        step="0.25"
                        min="0.25"
                        max="20"
                        value={testPos}
                        onChange={(e) => setTestPos(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Wrong (-)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="10"
                        value={testNeg}
                        onChange={(e) => setTestNeg(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Who Can Take It
                      </label>
                      <select
                        value={testIsFree ? 'free' : 'pro'}
                        onChange={(e) => setTestIsFree(e.target.value === 'free')}
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white font-bold"
                      >
                        <option value="free">Free for All</option>
                        <option value="pro">Pro Pass Only</option>
                      </select>
                    </div>
                  </div>

                  {!testIsFree && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#4A7C59]/8 dark:bg-[#4A7C59]/15 border border-[#4A7C59]/30">
                      <div>
                        <label className="block text-xs font-bold text-[#2E553A] dark:text-emerald-300">
                          Single-Test Unlock Price (₹, optional)
                        </label>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Set a price (e.g. ₹29) so students can unlock just this mock test via Razorpay alongside Exam Passes. Leave blank for Pass-only.
                        </p>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max="50000"
                        step="1"
                        placeholder="e.g. 29"
                        value={testSinglePriceINR}
                        onChange={(e) => setTestSinglePriceINR(e.target.value)}
                        className="w-full sm:w-32 px-3 py-2 text-sm font-mono font-bold border border-[#4A7C59]/40 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white rounded-xl shrink-0"
                      />
                    </div>
                  )}

                  {/* Weekly All-India Live Mock Window Scheduler */}
                  <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-slate-900 dark:text-amber-200">
                          Weekly All-India Live Mock Window
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Free for all aspirants during the live window; scores & cohort percentile unlock at Results Release Time.
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={testLiveEnabled}
                          onChange={(e) => setTestLiveEnabled(e.target.checked)}
                          className="w-4 h-4 rounded accent-[#4A7C59]"
                        />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Enable Live Window
                        </span>
                      </label>
                    </div>
                    {testLiveEnabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            Window Starts *
                          </label>
                          <input
                            type="datetime-local"
                            value={testLiveStartsAt}
                            onChange={(e) => setTestLiveStartsAt(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            Window Closes *
                          </label>
                          <input
                            type="datetime-local"
                            value={testLiveEndsAt}
                            onChange={(e) => setTestLiveEndsAt(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            Results Unlock At *
                          </label>
                          <input
                            type="datetime-local"
                            value={testLiveResultsReleaseAt}
                            onChange={(e) => setTestLiveResultsReleaseAt(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white rounded-lg"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* SIMPLE 3-MODE QUESTION BUILDER: AI GENERATOR | CSV UPLOAD | MANUAL */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5">
                        <BookOpen className="w-4 h-4 text-[#CA8A04]" />
                        Add Questions ({testQuestions.length} in test)
                      </span>

                      <div
                        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        role="tablist"
                        aria-label="Question creation modes"
                      >
                        {(
                          [
                            { id: 'ai', label: 'AI', icon: Sparkles },
                            { id: 'csv', label: 'CSV', icon: FileSpreadsheet },
                            { id: 'json', label: 'JSON', icon: Code2 },
                            { id: 'smart_text', label: 'Paste Text', icon: FileText },
                            { id: 'sheets', label: 'Excel/Sheets', icon: Table2 },
                            { id: 'manual', label: 'Manual', icon: Plus },
                          ] as const
                        ).map((opt) => {
                          const Icon = opt.icon;
                          const active = questionMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              onClick={() => setQuestionMode(opt.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                                  : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Dedicated Live Progress Bar for Active Creation Mode */}
                    {creatorOps[questionMode].status !== 'idle' && (
                      <QuestionProgressMonitor
                        compact
                        operation={creatorOps[questionMode]}
                        onStop={
                          questionMode === 'ai' && aiGenerating
                            ? () => aiAbortRef.current?.abort()
                            : undefined
                        }
                        onDismiss={() => updateCreatorOp(questionMode, () => IDLE_OPERATION)}
                      />
                    )}

                    {/* MODE 1: AI GENERATOR */}
                    {questionMode === 'ai' && (
                      <div className="rounded-2xl bg-[#0F172A] text-white p-4 space-y-3 border border-[#FACC15]/40">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#FACC15]">
                            <Sparkles className="w-4 h-4" />
                            Generate Exam MCQs with AI
                          </span>
                          <span className="text-[10px] text-slate-400">
                            Multi-Statement · Pair-Matching · Assertion-Reason
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <input
                            type="text"
                            value={aiTopic}
                            onChange={(e) => setAiTopic(e.target.value)}
                            placeholder="Topic (e.g. Fundamental Rights, Monetary Policy, Ecology)"
                            className="sm:col-span-6 px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#FACC15]"
                          />
                          <select
                            value={aiCount}
                            onChange={(e) => setAiCount(e.target.value)}
                            className="sm:col-span-2 px-2.5 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
                          >
                            <option value="5" className="text-slate-900">
                              5 Qs
                            </option>
                            <option value="10" className="text-slate-900">
                              10 Qs
                            </option>
                            <option value="15" className="text-slate-900">
                              15 Qs
                            </option>
                            <option value="20" className="text-slate-900">
                              20 Qs
                            </option>
                          </select>
                          <select
                            value={aiDifficulty}
                            onChange={(e) =>
                              setAiDifficulty(
                                e.target.value as 'moderate' | 'upsc_prelims' | 'hard'
                              )
                            }
                            className="sm:col-span-4 px-2.5 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
                          >
                            <option value="upsc_prelims" className="text-slate-900">
                              UPSC Prelims Standard
                            </option>
                            <option value="moderate" className="text-slate-900">
                              Moderate (NCERT)
                            </option>
                            <option value="hard" className="text-slate-900">
                              Hard Elimination
                            </option>
                          </select>
                        </div>

                        <button
                          type="button"
                          disabled={aiGenerating}
                          onClick={() => void handleGenerateAiQuestions()}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                        >
                          {aiGenerating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          {aiGenerating ? 'Generating MCQs...' : 'Generate with AI & Append'}
                        </button>
                      </div>
                    )}

                    {/* MODE 2: CSV UPLOAD + SAMPLE CSV */}
                    {questionMode === 'csv' && (
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                              Bulk Upload Questions via CSV
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Columns: <span className="font-mono">topic, prompt, optionA, optionB, optionC, optionD, correctIndex (A–D or 0–3), explanation, shortcutTip</span>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleDownloadSampleCsv}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5 text-[#CA8A04]" />
                            Download Sample CSV
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <input
                            ref={csvFileInputRef}
                            type="file"
                            accept=".csv,text/csv"
                            onChange={(e) => void handleCsvFileUpload(e.target.files?.[0] || null)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => csvFileInputRef.current?.click()}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] hover:opacity-90 text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Choose CSV File &amp; Import
                          </button>
                          {csvImportSummary && (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {csvImportSummary}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* MODE 3: JSON IMPORT */}
                    {questionMode === 'json' && (
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                            Import Structured JSON Questions
                          </p>
                          <div className="flex items-center gap-2">
                            <input
                              ref={jsonFileInputRef}
                              type="file"
                              accept=".json,application/json"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const txt = await file.text();
                                setJsonPasteText(txt);
                                await handleJsonImportModal(txt, file.name);
                                if (jsonFileInputRef.current) jsonFileInputRef.current.value = '';
                              }}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => setJsonPasteText(SAMPLE_QUESTIONS_JSON)}
                              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-[#0F172A] dark:text-white cursor-pointer"
                            >
                              Load Sample
                            </button>
                            <button
                              type="button"
                              onClick={() => jsonFileInputRef.current?.click()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <Upload className="w-3 h-3" />
                              Upload .json
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={4}
                          value={jsonPasteText}
                          onChange={(e) => setJsonPasteText(e.target.value)}
                          placeholder='{"questions": [{"topic": "Polity", "prompt": "...", "options": ["A","B","C","D"], "correctIndex": 1, "explanation": "..."}]}'
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={!jsonPasteText.trim()}
                          onClick={() => void handleJsonImportModal(jsonPasteText)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          Parse &amp; Append JSON
                        </button>
                      </div>
                    )}

                    {/* MODE 4: SMART TEXT / PDF PASTE */}
                    {questionMode === 'smart_text' && (
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                            Smart Text / PDF Copy-Paste Extractor
                          </p>
                          <button
                            type="button"
                            onClick={() => setSmartPasteText(SAMPLE_SMART_TEXT)}
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-[#0F172A] dark:text-white cursor-pointer"
                          >
                            Load Sample Text
                          </button>
                        </div>
                        <textarea
                          rows={5}
                          value={smartPasteText}
                          onChange={(e) => setSmartPasteText(e.target.value)}
                          placeholder={`Q1. Question text?\nA) Option A\nB) Option B\nC) Option C\nD) Option D\nAnswer: B\nExplanation: Brief solution.`}
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={!smartPasteText.trim()}
                          onClick={() => void handleSmartTextImportModal()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Extract &amp; Append MCQs
                        </button>
                      </div>
                    )}

                    {/* MODE 5: EXCEL / GOOGLE SHEETS PASTE */}
                    {questionMode === 'sheets' && (
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                            Paste Rows from Excel or Google Sheets
                          </p>
                          <button
                            type="button"
                            onClick={() => setSheetsPasteText(SAMPLE_SPREADSHEET_TSV)}
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-[#0F172A] dark:text-white cursor-pointer"
                          >
                            Load Sample Rows
                          </button>
                        </div>
                        <textarea
                          rows={4}
                          value={sheetsPasteText}
                          onChange={(e) => setSheetsPasteText(e.target.value)}
                          placeholder={'topic\tprompt\toptionA\toptionB\toptionC\toptionD\tcorrectIndex\texplanation'}
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white whitespace-pre"
                        />
                        <button
                          type="button"
                          disabled={!sheetsPasteText.trim()}
                          onClick={() => void handleSheetsImportModal()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                        >
                          <Table2 className="w-3.5 h-3.5" />
                          Parse &amp; Append Sheet Rows
                        </button>
                      </div>
                    )}

                    {/* MODE 6: MANUAL ENTRY */}
                    {questionMode === 'manual' && (
                      <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-[#FFFDF7] dark:bg-slate-800/70 p-4 space-y-3">
                        <div className="grid grid-cols-2 gap-2.5">
                          <select
                            value={manualType}
                            onChange={(e) => setManualType(e.target.value as QuestionType)}
                            className="px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          >
                            <option value="single_mcq">Single MCQ</option>
                            <option value="multi_statement">Multi-Statement (1, 2, 3)</option>
                            <option value="pair_matching">Pair Matching</option>
                            <option value="assertion_reason">Statement-I / Statement-II</option>
                          </select>
                          <input
                            type="text"
                            value={manualTopic}
                            onChange={(e) => setManualTopic(e.target.value)}
                            placeholder="Topic Tag (e.g. Polity)"
                            className="px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          />
                        </div>

                        {manualType !== 'single_mcq' && (
                          <textarea
                            rows={3}
                            value={manualStatements}
                            onChange={(e) => setManualStatements(e.target.value)}
                            placeholder="Optional statements (one per line, e.g. 1. First statement...)"
                            className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          />
                        )}

                        <textarea
                          rows={2}
                          value={manualPrompt}
                          onChange={(e) => setManualPrompt(e.target.value)}
                          placeholder="Question prompt..."
                          className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={manualOptA}
                            onChange={(e) => setManualOptA(e.target.value)}
                            placeholder="Option A"
                            className="px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          />
                          <input
                            type="text"
                            value={manualOptB}
                            onChange={(e) => setManualOptB(e.target.value)}
                            placeholder="Option B"
                            className="px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          />
                          <input
                            type="text"
                            value={manualOptC}
                            onChange={(e) => setManualOptC(e.target.value)}
                            placeholder="Option C"
                            className="px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          />
                          <input
                            type="text"
                            value={manualOptD}
                            onChange={(e) => setManualOptD(e.target.value)}
                            placeholder="Option D"
                            className="px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={manualCorrect}
                            onChange={(e) => setManualCorrect(Number(e.target.value))}
                            className="px-3 py-2 text-xs font-bold border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          >
                            <option value={0}>Correct: Option A</option>
                            <option value={1}>Correct: Option B</option>
                            <option value={2}>Correct: Option C</option>
                            <option value={3}>Correct: Option D</option>
                          </select>
                          <input
                            type="text"
                            value={manualExplanation}
                            onChange={(e) => setManualExplanation(e.target.value)}
                            placeholder="Explanation..."
                            className="sm:col-span-2 px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={handleAddManualQuestion}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] text-[#FACC15] text-xs font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Add Question
                        </button>
                      </div>
                    )}

                    {testQuestions.length > 0 && (
                      <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                        {testQuestions.map((q, idx) => (
                          <div
                            key={q.id || idx}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-3 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 text-[10px] font-bold">
                                <span className="px-1.5 py-0.5 rounded bg-[#0F172A] text-[#FACC15] font-mono">
                                  Q{idx + 1}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">
                                  {q.topic}
                                </span>
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  Ans: {['A', 'B', 'C', 'D'][q.correctIndex]}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-[#0F172A] dark:text-white line-clamp-2">
                                {q.prompt}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveQuestion(idx, -1)}
                                className="p-1 rounded-lg text-slate-500 hover:bg-[#FACC15] hover:text-[#0F172A] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                title="Move question up"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === testQuestions.length - 1}
                                onClick={() => handleMoveQuestion(idx, 1)}
                                className="p-1 rounded-lg text-slate-500 hover:bg-[#FACC15] hover:text-[#0F172A] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                title="Move question down"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTestQuestions((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                                title="Remove question"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={testPublished}
                        onChange={(e) => setTestPublished(e.target.checked)}
                      />
                      Publish live to students
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setModal(null)}
                        className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                      >
                        {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Save Test ({testQuestions.length} Qs)
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

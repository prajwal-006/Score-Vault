import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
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
  Lock,
  Plus,
  Sheet,
  Shield,
  Table2,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  parseDelimitedQuestionsAsync,
  parseJsonQuestionsAsync,
  parseSmartTextQuestionsAsync,
  parseTestImportFileAsync,
  SAMPLE_QUESTIONS_CSV,
  SAMPLE_QUESTIONS_JSON,
  SAMPLE_SMART_TEXT,
  SAMPLE_SPREADSHEET_TSV,
  type TestImportResult,
} from '../../lib/questionParsers';
import {
  DEFAULT_HUB_BUTTONS,
  deleteCustomHubButtonWithBoard,
  saveHubButton,
  seedDefaultHubButtons,
} from '../../lib/hubButtonsService';
import {
  UPSC_BOARD_ID,
  deleteUpscTreeNodeCascade,
  insertIntermediateUpscNode,
  moveUpscTreeNodeToPosition,
  reorderUpscTreeSiblings,
  saveUpscCategoryNode,
  saveUpscExamNode,
  saveUpscTestNodeChunked,
  splitQuestionsIntoSafeChunks,
  toggleUpscTestFree,
} from '../../lib/upscTreeService';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  HubButtonConfig,
  QuestionType,
  UpscCategoryType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../../types/platform';
import {
  VisualDataTree,
  type VisualTreeAction,
  type VisualTreeNode,
} from './VisualDataTree';
import { ExcelBulkImportModal } from './ExcelBulkImportModal';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';
import {
  downloadSampleExcelTemplate,
  parseExcelWorkbookForTestsAsync,
} from '../../lib/excelBulkImporter';

interface AdminUpscTreeTabProps {
  nodes: UpscTreeNode[];
  recallNodes?: ActiveRecallTreeNode[];
  recallGames?: ActiveRecallGame[];
  hubButtons?: HubButtonConfig[];
  seeding: boolean;
  onSeedUpscTree: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type ModalScreen =
  | null
  | { type: 'hub_button'; editing?: HubButtonConfig }
  | { type: 'exam'; parentId: string; isSubExam: boolean; editing?: UpscTreeNode }
  | { type: 'category'; parentExamId: string; editing?: UpscTreeNode }
  | { type: 'test'; parentCategoryId: string; editing?: UpscTreeNode }
  | { type: 'import_test'; parentCategoryId: string }
  | { type: 'insert_level'; parentId: string; parentTitle: string };

type QuestionCreatorMode = 'excel' | 'smart_text' | 'manual' | 'csv' | 'json' | 'sheets';

function formatTreeError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || '';
  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // fall through
    }
  }
  return raw || fallback;
}

export function AdminUpscTreeTab({
  nodes,
  recallNodes = [],
  recallGames = [],
  hubButtons = [],
  seeding,
  onSeedUpscTree,
  onNotify,
}: AdminUpscTreeTabProps) {
  const testSeriesHubButtons = useMemo(() => {
    const src = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return src
      .filter(
        (b) =>
          b.targetType === 'test_series' ||
          (b.targetType === 'custom_tree' && b.treeMode !== 'active_recall')
      )
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  }, [hubButtons]);

  const customTreeRoots = useMemo(
    () =>
      testSeriesHubButtons
        .filter((b) => b.targetType === 'custom_tree' && Boolean(b.rootNodeId))
        .map((b) => ({ id: b.rootNodeId!, label: b.title })),
    [testSeriesHubButtons]
  );

  const rootBoardIdSet = useMemo(
    () => new Set([UPSC_BOARD_ID, ...customTreeRoots.map((r) => r.id)]),
    [customTreeRoots]
  );

  const [activeRootBoardId, setActiveRootBoardId] = useState<string>(UPSC_BOARD_ID);
  const activeRootLabel =
    activeRootBoardId === UPSC_BOARD_ID
      ? testSeriesHubButtons.find((b) => b.targetType === 'test_series')?.title || 'Test Series'
      : customTreeRoots.find((r) => r.id === activeRootBoardId)?.label || 'Custom Tree';

  // Page 2 Button modal fields
  const [btnTitle, setBtnTitle] = useState('');
  const [btnSubtitle, setBtnSubtitle] = useState('');
  const [btnTag, setBtnTag] = useState('Test Series');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingTestId, setTogglingTestId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [modal, setModal] = useState<ModalScreen>(null);
  const [saving, setSaving] = useState(false);

  // Insert Intermediate Level form state
  const [insertTitle, setInsertTitle] = useState('');
  const [insertShortCode, setInsertShortCode] = useState('');
  const [insertDesc, setInsertDesc] = useState('');
  const [insertSelectedChildIds, setInsertSelectedChildIds] = useState<string[]>([]);
  const [insertPublished, setInsertPublished] = useState(true);
  const [questionMode, setQuestionMode] = useState<QuestionCreatorMode>('excel');
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [sheetsSyncOpen, setSheetsSyncOpen] = useState(false);
  const [showLegacyModes, setShowLegacyModes] = useState(false);
  const [excelInlineBusy, setExcelInlineBusy] = useState(false);
  const excelInlineInputRef = useRef<HTMLInputElement | null>(null);
  const [csvImportSummary, setCsvImportSummary] = useState<string | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [jsonPasteText, setJsonPasteText] = useState('');
  const [smartPasteText, setSmartPasteText] = useState('');
  const [sheetsPasteText, setSheetsPasteText] = useState('');
  const [creatorStatus, setCreatorStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null
  );

  // Direct Test Importer (CSV / JSON) modal state
  const [importSectionId, setImportSectionId] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importSectionTag, setImportSectionTag] = useState('Mock Test');
  const [importDuration, setImportDuration] = useState('60');
  const [importPos, setImportPos] = useState('1');
  const [importNeg, setImportNeg] = useState('0.25');
  const [importIsFree, setImportIsFree] = useState(true);
  const [importPublished, setImportPublished] = useState(true);
  const [importFileName, setImportFileName] = useState('');
  const [importResult, setImportResult] = useState<TestImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importParsing, setImportParsing] = useState(false);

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

  // Screen 3 — Actual Test Node + Questions state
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

  const resolveNodeRootBoard = (node: UpscTreeNode): string => {
    const seen = new Set<string>();
    let cur: UpscTreeNode | undefined = node;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.parentId && cur.parentId.startsWith('custom_root_')) return cur.parentId;
      if (cur.parentId === UPSC_BOARD_ID || !cur.parentId) return UPSC_BOARD_ID;
      const parent = nodesById.get(cur.parentId);
      if (!parent) return UPSC_BOARD_ID;
      cur = parent;
    }
    return UPSC_BOARD_ID;
  };

  const scopedNodes = useMemo(
    () => nodes.filter((n) => n.nodeType !== 'board' && resolveNodeRootBoard(n) === activeRootBoardId),
    [nodes, nodesById, activeRootBoardId]
  );

  const topExamNodes = useMemo(() => {
    if (activeRootBoardId === UPSC_BOARD_ID) {
      return sortNodes(
        nodes.filter(
          (n) =>
            (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
            (n.parentId === UPSC_BOARD_ID ||
              !n.parentId ||
              (!n.parentId.startsWith('custom_root_') && !nodesById.has(n.parentId)))
        )
      );
    }
    return sortNodes(
      nodes.filter(
        (n) => (n.nodeType === 'exam' || n.nodeType === 'sub_exam') && n.parentId === activeRootBoardId
      )
    );
  }, [nodes, nodesById, activeRootBoardId]);

  const subExamNodes = useMemo(
    () =>
      sortNodes(
        scopedNodes.filter(
          (n) =>
            (n.nodeType === 'sub_exam' || n.nodeType === 'exam') &&
            n.parentId !== activeRootBoardId &&
            Boolean(n.parentId) &&
            nodesById.has(n.parentId)
        )
      ),
    [scopedNodes, nodesById, activeRootBoardId]
  );

  const allExamBranchNodes = useMemo(
    () => sortNodes(scopedNodes.filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')),
    [scopedNodes]
  );

  const categoryNodes = useMemo(
    () => sortNodes(scopedNodes.filter((n) => n.nodeType === 'category')),
    [scopedNodes]
  );

  const testNodes = useMemo(
    () => sortNodes(scopedNodes.filter((n) => n.nodeType === 'test')),
    [scopedNodes]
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

  // Find nearest exam/sub_exam ancestor for marking defaults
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

  const openHubButtonModal = (editing?: HubButtonConfig) => {
    setBtnTitle(editing?.title || '');
    setBtnSubtitle(editing?.subtitle || '');
    setBtnTag(editing?.badgeText || 'Test Series');
    setModal({ type: 'hub_button', editing });
  };

  const handleSaveHubButton = async (e: React.FormEvent) => {
    e.preventDefault();
    if (btnTitle.trim().length < 2) {
      onNotify('Enter a button name (at least 2 characters).', 'error');
      return;
    }
    setSaving(true);
    try {
      if (hubButtons.length === 0) await seedDefaultHubButtons();
      const editing = modal?.type === 'hub_button' ? modal.editing : undefined;
      const slug = btnTitle
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 28);
      const nextId = editing?.id || `hub_ts_${slug || 'btn'}_${Date.now().toString(36)}`;
      const isCustom = (editing?.targetType || 'custom_tree') === 'custom_tree';
      const nextRootId = isCustom ? editing?.rootNodeId || `custom_root_${nextId}` : undefined;
      await saveHubButton({
        id: nextId,
        title: btnTitle.trim(),
        subtitle: btnSubtitle.trim() || 'Exams, horizontal sections & mock tests',
        badgeText: btnTag.trim() || 'Test Series',
        iconKey: editing?.iconKey || 'book',
        targetType: editing?.targetType || 'custom_tree',
        treeMode: isCustom ? 'test_series' : undefined,
        rootNodeId: nextRootId,
        isPublished: editing ? editing.isPublished : true,
        sortOrder: editing?.sortOrder || hubButtons.length + 1,
      });
      if (nextRootId) setActiveRootBoardId(nextRootId);
      setModal(null);
      onNotify(
        editing
          ? `Updated "${btnTitle.trim()}".`
          : `Added Page 2 button "${btnTitle.trim()}"! Add exams directly under it.`
      );
    } catch (err) {
      onNotify(formatTreeError(err, 'Could not save Page 2 button.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteHubButton = async (btn: HubButtonConfig) => {
    setDeletingId(`btn:${btn.id}`);
    try {
      if (hubButtons.length === 0) await seedDefaultHubButtons();
      await deleteCustomHubButtonWithBoard(btn);
      if (activeRootBoardId === btn.rootNodeId) setActiveRootBoardId(UPSC_BOARD_ID);
      setConfirmDeleteId(null);
      onNotify(`Removed Page 2 button "${btn.title}".`);
    } catch (err) {
      onNotify(formatTreeError(err, 'Could not remove Page 2 button.'), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  // Open Screen 1: Exam or Sub-Exam Node
  const openExamScreen = (parentId = activeRootBoardId, editing?: UpscTreeNode) => {
    const resolvedParent = editing?.parentId || parentId || activeRootBoardId;
    const isSubExam =
      editing
        ? editing.nodeType === 'sub_exam' || !rootBoardIdSet.has(resolvedParent)
        : !rootBoardIdSet.has(resolvedParent);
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
    setQuestionMode('excel');
    setShowLegacyModes(false);
    setCsvImportSummary(null);
    setJsonPasteText('');
    setSmartPasteText('');
    setSheetsPasteText('');
    setCreatorStatus(null);
    setModal({ type: 'test', parentCategoryId: resolvedCatId, editing });
  };

  const openTestImportModal = (parentCategoryId: string) => {
    const resolvedCatId = parentCategoryId || categoryNodes[0]?.id || allExamBranchNodes[0]?.id || '';
    const cat = nodesById.get(resolvedCatId);
    const parentExam = cat ? findNearestExamAncestor(cat.parentId) : undefined;
    setImportSectionId(resolvedCatId);
    setImportTitle('');
    setImportSectionTag(cat?.title || 'Mock Test');
    setImportDuration(String(cat?.categoryType === 'full' ? 120 : 60));
    setImportPos(String(parentExam?.defaultMarking?.positive ?? 1));
    setImportNeg(String(parentExam?.defaultMarking?.negative ?? 0.25));
    setImportIsFree(true);
    setImportPublished(true);
    setImportFileName('');
    setImportResult(null);
    setImportError(null);
    setModal({ type: 'import_test', parentCategoryId: resolvedCatId });
  };

  const openInsertLevelScreen = (parentId: string, parentTitle: string) => {
    const directChildren = sortNodes(
      nodes.filter((n) => n.nodeType !== 'board' && n.parentId === parentId)
    );
    setInsertTitle('');
    setInsertShortCode('');
    setInsertDesc('');
    setInsertSelectedChildIds(directChildren.map((c) => c.id));
    setInsertPublished(true);
    setModal({ type: 'insert_level', parentId, parentTitle });
  };

  const triggerDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSampleExcel = () => {
    downloadSampleExcelTemplate('tests');
    onNotify('Downloaded Sample Excel (.xlsx) template.', 'success');
  };

  const handleInlineExcelUpload = async (file: File | null) => {
    if (!file) return;
    setExcelInlineBusy(true);
    try {
      const plan = await parseExcelWorkbookForTestsAsync([file], nodes, {});
      const allQs = plan.tests.flatMap((t) => t.questions);
      if (allQs.length === 0) {
        const msg =
          plan.invalidRowCount > 0
            ? `No valid rows found (${plan.invalidRowCount} invalid). Make sure correctIndex is A, B, C, or D.`
            : 'No valid questions found in this Excel sheet.';
        setCreatorStatus({ tone: 'error', text: msg });
        onNotify(msg, 'error');
        return;
      }
      setTestQuestions((prev) => [...prev, ...allQs]);
      const summary = `Imported ${allQs.length} question${allQs.length === 1 ? '' : 's'} from ${file.name}${plan.invalidRowCount > 0 ? ` (${plan.invalidRowCount} invalid row${plan.invalidRowCount === 1 ? '' : 's'} skipped)` : ''}.`;
      setCsvImportSummary(summary);
      setCreatorStatus({ tone: 'success', text: summary });
      onNotify(summary, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read Excel file.';
      setCreatorStatus({ tone: 'error', text: msg });
      onNotify(msg, 'error');
    } finally {
      setExcelInlineBusy(false);
      if (excelInlineInputRef.current) excelInlineInputRef.current.value = '';
    }
  };

  const handleDownloadSampleCsv = () => {
    triggerDownload(SAMPLE_QUESTIONS_CSV, 'scorevault_sample_test.csv', 'text/csv;charset=utf-8;');
    onNotify('Downloaded Sample CSV (scorevault_sample_test.csv).');
  };

  const handleDownloadSampleJson = () => {
    triggerDownload(
      SAMPLE_QUESTIONS_JSON,
      'scorevault_sample_test.json',
      'application/json;charset=utf-8;'
    );
    onNotify('Downloaded Sample JSON (scorevault_sample_test.json).');
  };

  const handleDirectTestImportFile = async (file: File | null) => {
    if (!file) return;
    setImportParsing(true);
    setImportError(null);
    setImportFileName(file.name);
    try {
      const text = await file.text();
      const isJson =
        file.name.toLowerCase().endsWith('.json') ||
        file.type.includes('json') ||
        text.trim().startsWith('[') ||
        text.trim().startsWith('{');
      const result = await parseTestImportFileAsync(
        text,
        isJson ? 'json' : 'csv',
        importSectionTag || 'General'
      );
      setImportResult(result);
      if (!importTitle.trim()) {
        const cleanTitle = file.name
          .replace(/\.(csv|json)$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim();
        if (cleanTitle) setImportTitle(cleanTitle);
      }
      if (result.validCount === 0) {
        setImportError(
          'No valid questions were found. Verify columns: topic, prompt, optionA, optionB, optionC, optionD, correctIndex (A/B/C/D), explanation, shortcutTip.'
        );
      }
    } catch (err) {
      setImportResult(null);
      setImportError(err instanceof Error ? err.message : 'Could not parse uploaded file.');
    } finally {
      setImportParsing(false);
      if (importFileInputRef.current) {
        importFileInputRef.current.value = '';
      }
    }
  };

  const handlePublishImportedTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importSectionId) {
      onNotify('Select an Exam Section to save this test into.', 'error');
      return;
    }
    if (!importTitle.trim()) {
      onNotify('Enter a Test Title.', 'error');
      return;
    }
    if (!importResult || importResult.questions.length === 0) {
      onNotify('Upload a valid CSV or JSON file with at least 1 question first.', 'error');
      return;
    }

    setSaving(true);
    try {
      const siblings = sortNodes(testNodes.filter((t) => t.parentId === importSectionId));
      const desiredPosition = siblings.length + 1;
      const chunked = await saveUpscTestNodeChunked({
        parentId: importSectionId,
        title: importTitle.trim(),
        description: `Imported ${importResult.questions.length} verified questions.`,
        sectionTag: importSectionTag.trim() || 'Mock Test',
        durationMinutes: Math.max(5, Number(importDuration) || 60),
        marksPerCorrect: Number(importPos) || 1,
        negativeMarks: Number(importNeg) >= 0 ? Number(importNeg) : 0.25,
        isFree: importIsFree,
        isPublished: importPublished,
        sortOrder: desiredPosition,
        questions: importResult.questions,
      });

      if (chunked.totalParts === 1 && chunked.savedIds[0]) {
        const siblingIds = siblings.map((s) => s.id);
        if (!siblingIds.includes(chunked.savedIds[0])) siblingIds.push(chunked.savedIds[0]);
        await moveUpscTreeNodeToPosition(chunked.savedIds[0], siblingIds, desiredPosition);
      }

      onNotify(
        chunked.totalParts > 1
          ? `${importPublished ? 'Published' : 'Saved'} "${importTitle.trim()}" across ${chunked.totalParts} fast-loading parts (${chunked.totalQuestions} Qs total · ${importIsFree ? 'Free' : 'Paid'}).`
          : `${importPublished ? 'Published' : 'Saved'} "${importTitle.trim()}" (${chunked.totalQuestions} Qs · ${importIsFree ? 'Free' : 'Paid'}).`
      );
      setModal(null);
    } catch (err) {
      onNotify(formatTreeError(err, 'Failed to save imported test.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCsvFileUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const result = await parseDelimitedQuestionsAsync(text, {
        defaultTopic: testSectionTag || 'General Studies',
        sourceLabel: 'CSV',
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      const summary = `Imported ${result.questions.length} question${result.questions.length === 1 ? '' : 's'} from ${file.name}${result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : ''}.`;
      setCsvImportSummary(summary);
      setCreatorStatus({ tone: 'success', text: summary });
      onNotify(summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read CSV file.';
      setCreatorStatus({ tone: 'error', text: msg });
      onNotify(msg, 'error');
    } finally {
      if (csvFileInputRef.current) {
        csvFileInputRef.current.value = '';
      }
    }
  };

  const handleJsonImportModal = async (raw: string) => {
    try {
      const result = await parseJsonQuestionsAsync(raw, {
        defaultTopic: testSectionTag || 'General Studies',
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      const msg = `Imported ${result.questions.length} JSON question(s)${result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : ''}.`;
      setCreatorStatus({ tone: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JSON import failed.';
      setCreatorStatus({ tone: 'error', text: msg });
      onNotify(msg, 'error');
    }
  };

  const handleSmartTextImportModal = async () => {
    try {
      const result = await parseSmartTextQuestionsAsync(smartPasteText, {
        defaultTopic: testSectionTag || 'General Studies',
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      const msg = `Extracted ${result.questions.length} MCQ(s) from text.`;
      setCreatorStatus({ tone: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Text extraction failed.';
      setCreatorStatus({ tone: 'error', text: msg });
      onNotify(msg, 'error');
    }
  };

  const handleSheetsImportModal = async () => {
    try {
      const result = await parseDelimitedQuestionsAsync(sheetsPasteText, {
        defaultTopic: testSectionTag || 'General Studies',
        sourceLabel: 'Spreadsheet',
      });
      setTestQuestions((prev) => [...prev, ...result.questions]);
      const msg = `Imported ${result.questions.length} question(s) from spreadsheet.`;
      setCreatorStatus({ tone: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Spreadsheet parse failed.';
      setCreatorStatus({ tone: 'error', text: msg });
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
      onNotify(formatTreeError(err, 'Could not change position.'), 'error');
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
      const targetNodeType: 'exam' | 'sub_exam' = editing
        ? editing.nodeType === 'exam' || editing.nodeType === 'sub_exam'
          ? editing.nodeType
          : 'sub_exam'
        : rootBoardIdSet.has(targetParent)
        ? 'exam'
        : 'sub_exam';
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
        negativeMarks: Number.isFinite(Number(examNeg)) && Number(examNeg) >= 0 ? Number(examNeg) : 0.66,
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
      onNotify(formatTreeError(err, 'Failed to save exam.'), 'error');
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
      onNotify(formatTreeError(err, 'Failed to save section.'), 'error');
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
      onNotify('Import questions via CSV / JSON or add at least 1 question manually first.', 'error');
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

      const chunked = await saveUpscTestNodeChunked({
        id: editing?.id,
        parentId: testParentCatId,
        title: testTitle,
        description: testDesc || 'Practice test with detailed explanations.',
        sectionTag: testSectionTag,
        isLiveWindow: Boolean(resolvedLiveWindow),
        liveWindow: resolvedLiveWindow,
        durationMinutes: Number(testDuration) || 60,
        marksPerCorrect: Number(testPos) || 2,
        negativeMarks: Number.isFinite(Number(testNeg)) && Number(testNeg) >= 0 ? Number(testNeg) : 0.66,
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

      const primaryId = chunked.savedIds[0];
      const siblingIds = siblings.map((s) => s.id);
      if (chunked.totalParts === 1 && primaryId) {
        if (!siblingIds.includes(primaryId)) siblingIds.push(primaryId);
        await moveUpscTreeNodeToPosition(primaryId, siblingIds, desiredPosition);
      }

      onNotify(
        chunked.totalParts > 1
          ? `${editing ? 'Saved' : 'Published'} "${testTitle}" across ${chunked.totalParts} safe parts (${chunked.totalQuestions} Qs total).`
          : editing
          ? `Saved "${testTitle}" as Test #${String(Math.min(desiredPosition, siblingIds.length)).padStart(2, '0')} (${chunked.totalQuestions} Qs).`
          : `Published "${testTitle}" as Test #${String(Math.min(desiredPosition, siblingIds.length)).padStart(2, '0')} (${chunked.totalQuestions} Qs).`
      );
      setModal(null);
    } catch (err) {
      onNotify(formatTreeError(err, 'Failed to save test.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddManualQuestion = () => {
    if (
      !manualPrompt.trim() ||
      !manualOptA.trim() ||
      !manualOptB.trim() ||
      !manualOptC.trim() ||
      !manualOptD.trim()
    ) {
      setCreatorStatus({ tone: 'error', text: 'Fill in the question prompt and all 4 options.' });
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
    setCreatorStatus({
      tone: 'success',
      text: `Added manual question (Option ${['A', 'B', 'C', 'D'][manualCorrect]} marked correct).`,
    });
    onNotify('Question added to test draft.');
  };

  const handleCascadeDelete = async (node: UpscTreeNode) => {
    setDeletingId(node.id);
    try {
      const removed = await deleteUpscTreeNodeCascade(node.id, nodes);
      setConfirmDeleteId(null);
      onNotify(`Deleted "${node.title}" (${removed} node${removed === 1 ? '' : 's'} removed).`);
    } catch (err) {
      onNotify(formatTreeError(err, 'Delete failed.'), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleTestFree = async (node: UpscTreeNode) => {
    if (togglingTestId) return;
    const nextIsFree = !(node.isFree !== false);
    setTogglingTestId(node.id);
    try {
      await toggleUpscTestFree(node.id, nextIsFree);
      onNotify(
        nextIsFree
          ? `Marked "${node.title}" as Free — opens immediately for students.`
          : `Marked "${node.title}" as Paid — shows "Unlock Exam" & Pass screen.`
      );
    } catch (err) {
      onNotify(formatTreeError(err, 'Could not update test access.'), 'error');
    } finally {
      setTogglingTestId(null);
    }
  };

  const handleSaveInsertLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modal?.type !== 'insert_level') return;
    if (!insertTitle.trim() || !insertShortCode.trim()) {
      onNotify('Enter both Level Name and Short Code.', 'error');
      return;
    }
    setSaving(true);
    try {
      const parentNode = nodesById.get(modal.parentId);
      await insertIntermediateUpscNode({
        parentId: modal.parentId,
        title: insertTitle,
        shortCode: insertShortCode,
        description: insertDesc || `${insertTitle.trim()} track.`,
        positiveMarks: parentNode?.defaultMarking?.positive ?? 1,
        negativeMarks: parentNode?.defaultMarking?.negative ?? 0.25,
        childIdsToMove: insertSelectedChildIds,
        sortOrder: 1,
        isPublished: insertPublished,
      });
      onNotify(
        `Inserted level "${insertTitle.trim()}" under "${modal.parentTitle}"${
          insertSelectedChildIds.length > 0
            ? ` and moved ${insertSelectedChildIds.length} child node(s) inside it`
            : ''
        }.`
      );
      setModal(null);
    } catch (err) {
      onNotify(formatTreeError(err, 'Could not insert level.'), 'error');
    } finally {
      setSaving(false);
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
        const isSub = node.nodeType === 'sub_exam' || !rootBoardIdSet.has(node.parentId);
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
          {
            id: `insert-lvl-${node.id}`,
            label: 'Insert Level',
            tone: 'subtle',
            icon: <Layers className="w-3 h-3" />,
            onClick: () => openInsertLevelScreen(node.id, node.title),
            title: `Insert an extra intermediate level inside ${node.title} and move selected items beneath it`,
          },
          {
            id: `add-direct-test-${node.id}`,
            label: 'Add Test',
            tone: 'subtle',
            icon: <Plus className="w-3 h-3" />,
            onClick: () => openTestScreen(node.id),
            title: `Create a test directly inside ${node.title}`,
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
              id: `import-test-${node.id}`,
              label: 'Import Excel (.xlsx)',
              tone: 'primary',
              icon: <FileSpreadsheet className="w-3 h-3" />,
              onClick: () => setExcelImportOpen(true),
              title: `Upload an Excel (.xlsx / .xls) workbook — auto-creates missing folders and merges into ${node.title}`,
            },
            {
              id: `add-test-${node.id}`,
              label: 'Add Test',
              tone: 'subtle',
              icon: <Plus className="w-3 h-3" />,
              onClick: () => openTestScreen(node.id),
              title: `Create a test inside ${node.title} using CSV/JSON upload or manual entry`,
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
      const isCurrentlyFree = node.isFree !== false;
      return {
        id: node.id,
        parentId: node.parentId,
        kindLabel: 'Test',
        title: node.title,
        subtitle: node.sectionTag || 'Mock Test',
        meta: [
          isCurrentlyFree ? 'Free' : 'Paid',
          `${qLen} Qs`,
          `${node.durationMinutes ?? 60}m`,
        ],
        accent: 'emerald',
        paused: node.isPublished === false,
        reorderControls: buildReorderControls(node, testSiblings, 'test'),
        actions: [
          {
            id: `toggle-free-${node.id}`,
            label:
              togglingTestId === node.id
                ? 'Updating...'
                : isCurrentlyFree
                ? 'Set Paid'
                : 'Set Free',
            tone: isCurrentlyFree ? 'subtle' : 'primary',
            icon: isCurrentlyFree ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />,
            onClick: () => void handleToggleTestFree(node),
            title: isCurrentlyFree
              ? 'Switch this test to Paid (shows Unlock Exam & Pass screen)'
              : 'Switch this test to Free (opens immediately)',
          },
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

    return testSeriesHubButtons.map((btn) => {
      const rootKey =
        btn.targetType === 'custom_tree' && btn.rootNodeId
          ? btn.rootNodeId
          : UPSC_BOARD_ID;
      const topLevelRaw = getSortedChildren(rootKey).filter((c) => !visited.has(c.id));
      const topLevelVisualChildren = topLevelRaw.map((c) => buildNode(c, topLevelRaw));
      const isDefaultPrimary = btn.targetType === 'test_series';

      const rootDescendants = nodes.filter(
        (n) => n.nodeType !== 'board' && resolveNodeRootBoard(n) === rootKey
      );
      const rExams = topLevelRaw.filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam').length;
      const rSections = rootDescendants.filter((n) => n.nodeType === 'category').length;
      const rTests = rootDescendants.filter((n) => n.nodeType === 'test').length;

      return {
        id: rootKey,
        parentId: null,
        kindLabel: 'Page 2 Button',
        title: btn.title,
        subtitle: btn.subtitle || 'Shown on Student Page 2 · Everything below appears in #1, #2, #3 order',
        meta: [
          `${rExams} ${rExams === 1 ? 'exam' : 'exams'}`,
          `${rSections} sections`,
          `${rTests} tests`,
          btn.isPublished === false ? 'Hidden' : 'Visible',
        ],
        accent: 'root',
        paused: btn.isPublished === false,
        iconActions: [
          {
            id: `edit-btn-${btn.id}`,
            label: 'Edit Button',
            icon: <Edit3 className="w-3.5 h-3.5" />,
            onClick: () => openHubButtonModal(btn),
            title: `Rename or update "${btn.title}" button on Page 2`,
          },
          ...(!isDefaultPrimary
            ? [
                {
                  id: `del-btn-${btn.id}`,
                  label: 'Delete Button',
                  tone: 'danger' as const,
                  icon: <Trash2 className="w-3.5 h-3.5" />,
                  onClick: () => setConfirmDeleteId(`btn:${btn.id}`),
                  title: `Remove "${btn.title}" from Page 2`,
                },
              ]
            : []),
        ],
        actions: [
          {
            id: `root-add-exam-${rootKey}`,
            label: 'Add Exam',
            tone: 'primary',
            icon: <Plus className="w-3 h-3" />,
            onClick: () => {
              setActiveRootBoardId(rootKey);
              openExamScreen(rootKey);
            },
            title: `Add a new main exam under "${btn.title}"`,
          },
          {
            id: `root-insert-level-${rootKey}`,
            label: 'Insert Level',
            tone: 'dark',
            icon: <Layers className="w-3 h-3" />,
            onClick: () => {
              setActiveRootBoardId(rootKey);
              openInsertLevelScreen(rootKey, btn.title);
            },
            title: 'Insert a new intermediate level at root and group existing exams inside it',
          },
          ...(isDefaultPrimary
            ? [
                {
                  id: 'root-add-hub-btn',
                  label: 'New Page 2 Button',
                  tone: 'subtle' as const,
                  icon: <Plus className="w-3 h-3" />,
                  onClick: () => openHubButtonModal(),
                  title: 'Add a new button card to Student Page 2',
                },
              ]
            : []),
        ],
        inlineConfirm:
          confirmDeleteId === `btn:${btn.id}` ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-rose-950/70 border border-rose-700 px-2.5 py-1.5">
              <span className="text-[10px] font-bold text-rose-200 truncate">
                Remove "{btn.title}" from Page 2?
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={deletingId === `btn:${btn.id}`}
                  onClick={() => void handleDeleteHubButton(btn)}
                  className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-60"
                >
                  {deletingId === `btn:${btn.id}` ? '...' : 'Remove'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-1.5 py-0.5 text-[10px] font-bold text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : undefined,
        children: topLevelVisualChildren,
      };
    });
  }, [
    nodes,
    nodesById,
    testSeriesHubButtons,
    rootBoardIdSet,
    confirmDeleteId,
    deletingId,
    togglingTestId,
    reordering,
  ]);

  const disallowedParentsForEditingExam = useMemo(
    () => (modal?.type === 'exam' && modal.editing ? getDescendantIdSet(modal.editing.id) : new Set<string>()),
    [modal, nodes]
  );

  return (
    <div className="space-y-5">
      {/* Minimalist Header & Primary Action Bar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-[#FACC15] flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white tracking-tight">
              Exams, Sections &amp; Tests Tree
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 max-w-2xl">
              Manage Page 2 buttons, exams, horizontal sections, and tests in one tree. Use the order arrows on any row to reorder live.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {customTreeRoots.length > 0 && (
            <select
              value={activeRootBoardId}
              onChange={(e) => setActiveRootBoardId(e.target.value)}
              aria-label="Filter metrics by Page 2 button"
              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
            >
              <option value={UPSC_BOARD_ID}>Main Test Series</option>
              {customTreeRoots.map((root) => (
                <option key={root.id} value={root.id}>
                  {root.label}
                </option>
              ))}
            </select>
          )}
          {activeRootBoardId === UPSC_BOARD_ID && topExamNodes.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedUpscTree}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {seeding ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Layers className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
              )}
              <span>Load Sample Setup</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSheetsSyncOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#FACC15] border border-slate-700 text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sheet className="w-4 h-4" />
            <span>Google Sheets Sync</span>
          </button>

          <button
            type="button"
            onClick={() => setExcelImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Import Excel (.xlsx / .xls)</span>
          </button>

          {allExamBranchNodes.length > 0 && (
            <button
              type="button"
              onClick={() => openCategoryScreen(allExamBranchNodes[0].id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderPlus className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
              <span>Add Section</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openHubButtonModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
            <span>Add Page 2 Button</span>
          </button>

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
        defaultLayout="outline"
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
                modal.type === 'import_test'
                  ? 'max-w-4xl'
                  : modal.type === 'test'
                  ? 'max-w-3xl'
                  : 'max-w-lg'
              } rounded-2xl border-2 border-[#FACC15] bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto`}
            >
              {/* Modal Header */}
              <div className="bg-[#0F172A] text-white px-5 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
                    {modal.type === 'hub_button' ? (
                      <Layers className="w-5 h-5" />
                    ) : modal.type === 'exam' ? (
                      <Shield className="w-5 h-5" />
                    ) : modal.type === 'category' ? (
                      <Layers className="w-5 h-5" />
                    ) : modal.type === 'import_test' ? (
                      <FileSpreadsheet className="w-5 h-5" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                  </span>
                  <div>
                    <p className="text-[11px] font-bold text-[#FACC15]">
                      {modal.type === 'hub_button'
                        ? 'Shows on Student Page 2'
                        : modal.type === 'exam'
                        ? rootBoardIdSet.has(examParentId)
                          ? 'Main Exam on Website'
                          : 'Sub-Exam Inside an Exam'
                        : modal.type === 'category'
                        ? 'Horizontal Section Tab'
                        : modal.type === 'import_test'
                        ? 'Direct File Importer'
                        : modal.type === 'insert_level'
                        ? 'Insert Intermediate Level'
                        : 'Playable Student Test'}
                    </p>
                    <h3 className="text-base font-extrabold">
                      {modal.type === 'hub_button'
                        ? modal.editing
                          ? 'Edit Page 2 Button'
                          : 'Add Page 2 Button'
                        : modal.type === 'insert_level'
                        ? `Insert Level inside "${modal.parentTitle}"`
                        : modal.type === 'import_test'
                        ? 'Legacy Import (CSV / JSON)'
                        : `${modal.editing ? 'Edit' : 'Add'} ${
                            modal.type === 'exam'
                              ? rootBoardIdSet.has(examParentId)
                                ? 'Exam'
                                : 'Sub-Exam'
                              : modal.type === 'category'
                              ? 'Section Tab'
                              : 'Test & Questions'
                          }`}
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

              {/* TYPE 3 SCREEN: ACTUAL TEST NODE + CSV/JSON IMPORT + QUESTIONS */}
              {modal.type === 'test' && (
                <form
                  onSubmit={(e) => void handleSaveTest(e)}
                  className="p-5 max-h-[82vh] overflow-y-auto space-y-5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Parent Section or Exam Level *
                      </label>
                      <select
                        required
                        value={testParentCatId}
                        onChange={(e) => setTestParentCatId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
                      >
                        {categoryNodes.length > 0 && (
                          <optgroup label="Sections (PYQ / Full Length / Sectional)">
                            {categoryNodes.map((c) => {
                              const path = getNodeBreadcrumb(c.parentId);
                              return (
                                <option key={c.id} value={c.id}>
                                  {path ? `${path} → ` : ''}
                                  {c.title}
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                        {allExamBranchNodes.length > 0 && (
                          <optgroup label="Direct Exam / Sub-Exam Levels">
                            {allExamBranchNodes.map((ex) => (
                              <option key={ex.id} value={ex.id}>
                                {getNodeBreadcrumb(ex.id) || ex.title}
                              </option>
                            ))}
                          </optgroup>
                        )}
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

                  {/* QUESTION BUILDER MODES: CSV | JSON | TEXT | SHEETS | MANUAL */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5">
                          <BookOpen className="w-4 h-4 text-[#CA8A04]" />
                          Add Questions ({testQuestions.length} in test)
                        </span>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleDownloadSampleExcel}
                            title="Download Sample Excel (.xlsx) Template"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 hover:border-emerald-600 text-[11px] font-bold text-[#0F172A] dark:text-white cursor-pointer whitespace-nowrap"
                          >
                            <Download className="w-3 h-3 text-emerald-600" />
                            Sample Excel (.xlsx)
                          </button>
                        </div>
                      </div>

                      <div
                        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        role="tablist"
                        aria-label="Question creation modes"
                      >
                        {(
                          [
                            { id: 'excel', label: 'Excel (.xlsx)', icon: FileSpreadsheet },
                            { id: 'smart_text', label: 'Paste Text', icon: FileText },
                            { id: 'manual', label: 'Manual', icon: Plus },
                            ...(showLegacyModes
                              ? ([
                                  { id: 'csv', label: 'CSV', icon: FileSpreadsheet },
                                  { id: 'json', label: 'JSON', icon: Code2 },
                                  { id: 'sheets', label: 'TSV Paste', icon: Table2 },
                                ] as const)
                              : []),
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
                        <button
                          type="button"
                          onClick={() => setShowLegacyModes((v) => !v)}
                          className="px-2 py-1 text-[10px] font-semibold text-slate-500 hover:text-[#0F172A] dark:text-slate-400 dark:hover:text-white cursor-pointer"
                        >
                          {showLegacyModes ? 'Hide CSV/JSON' : 'More'}
                        </button>
                      </div>
                    </div>

                    {creatorStatus && (
                      <div
                        className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border ${
                          creatorStatus.tone === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                            : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          {creatorStatus.tone === 'success' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          {creatorStatus.text}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCreatorStatus(null)}
                          className="text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    {/* PRIMARY MODE: EXCEL (.XLSX / .XLS) UPLOAD */}
                    {questionMode === 'excel' && (
                      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                              Append Questions from Excel (.xlsx / .xls)
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                              Reads <span className="font-mono font-bold">Questions_Import</span> automatically (ignores <span className="font-mono">Summary</span>). Validates A/B/C/D keys and required columns.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleDownloadSampleExcel}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-emerald-600 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5 text-emerald-600" />
                            Sample Excel (.xlsx)
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <input
                            ref={excelInlineInputRef}
                            type="file"
                            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                            onChange={(e) => void handleInlineExcelUpload(e.target.files?.[0] || null)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={excelInlineBusy}
                            onClick={() => excelInlineInputRef.current?.click()}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            {excelInlineBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            Choose Excel File (.xlsx / .xls)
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

                    {/* LEGACY MODE: CSV UPLOAD + SAMPLE CSV */}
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
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              ref={jsonFileInputRef}
                              type="file"
                              accept=".json,application/json"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const txt = await file.text();
                                setJsonPasteText(txt);
                                await handleJsonImportModal(txt);
                                if (jsonFileInputRef.current) jsonFileInputRef.current.value = '';
                              }}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={handleDownloadSampleJson}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-[11px] font-bold text-[#0F172A] dark:text-white cursor-pointer whitespace-nowrap"
                            >
                              <Download className="w-3 h-3 text-[#CA8A04]" />
                              Download Sample JSON
                            </button>
                            <button
                              type="button"
                              onClick={() => setJsonPasteText(SAMPLE_QUESTIONS_JSON)}
                              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-[#0F172A] dark:text-white cursor-pointer whitespace-nowrap"
                            >
                              Load Sample
                            </button>
                            <button
                              type="button"
                              onClick={() => jsonFileInputRef.current?.click()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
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

              {/* TYPE 4 SCREEN: INSERT INTERMEDIATE LEVEL BETWEEN EXISTING NODES */}
              {modal.type === 'insert_level' && (() => {
                const directChildren = sortNodes(
                  nodes.filter((n) => n.nodeType !== 'board' && n.parentId === modal.parentId)
                );
                return (
                  <form onSubmit={(e) => void handleSaveInsertLevel(e)} className="p-5 space-y-4">
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Creates a new page/level directly inside{' '}
                      <span className="font-bold text-[#0F172A] dark:text-white">
                        {modal.parentTitle}
                      </span>{' '}
                      and moves the checked items below into it without losing any tests or sections.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                          New Level Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={insertTitle}
                          onChange={(e) => setInsertTitle(e.target.value)}
                          placeholder="e.g. Prelims, Mains, Regional Rural Banks"
                          className="w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                          Short Code *
                        </label>
                        <input
                          type="text"
                          required
                          value={insertShortCode}
                          onChange={(e) => setInsertShortCode(e.target.value.toUpperCase())}
                          placeholder="PRELIMS"
                          className="w-full px-3 py-2.5 text-sm font-mono uppercase border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Short Description
                      </label>
                      <input
                        type="text"
                        value={insertDesc}
                        onChange={(e) => setInsertDesc(e.target.value)}
                        placeholder="Optional subtitle shown in admin tree"
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>

                    {directChildren.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">
                            Move existing items inside this new level ({insertSelectedChildIds.length}/
                            {directChildren.length})
                          </label>
                          <div className="flex items-center gap-2 text-[11px] font-bold">
                            <button
                              type="button"
                              onClick={() =>
                                setInsertSelectedChildIds(directChildren.map((c) => c.id))
                              }
                              className="text-amber-700 dark:text-[#FACC15] hover:underline cursor-pointer"
                            >
                              Select All
                            </button>
                            <button
                              type="button"
                              onClick={() => setInsertSelectedChildIds([])}
                              className="text-slate-500 hover:underline cursor-pointer"
                            >
                              None
                            </button>
                          </div>
                        </div>

                        <div className="max-h-44 overflow-y-auto space-y-1.5 rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 bg-slate-50/70 dark:bg-slate-800/50">
                          {directChildren.map((child) => {
                            const checked = insertSelectedChildIds.includes(child.id);
                            return (
                              <label
                                key={child.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-xs cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(ev) => {
                                      if (ev.target.checked) {
                                        setInsertSelectedChildIds((prev) =>
                                          prev.includes(child.id) ? prev : [...prev, child.id]
                                        );
                                      } else {
                                        setInsertSelectedChildIds((prev) =>
                                          prev.filter((id) => id !== child.id)
                                        );
                                      }
                                    }}
                                  />
                                  <span className="font-bold text-[#0F172A] dark:text-white truncate">
                                    {child.title}
                                  </span>
                                </span>
                                <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 shrink-0">
                                  {child.nodeType}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={insertPublished}
                        onChange={(e) => setInsertPublished(e.target.checked)}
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
                        Insert Level
                      </button>
                    </div>
                  </form>
                );
              })()}

              {/* TYPE 5 SCREEN: DIRECT TEST CSV / JSON FILE IMPORTER WITH PREVIEW */}
              {modal.type === 'import_test' && (
                <form
                  onSubmit={(e) => void handlePublishImportedTest(e)}
                  className="p-5 max-h-[84vh] overflow-y-auto space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Target Exam Section *
                      </label>
                      <select
                        required
                        value={importSectionId}
                        onChange={(e) => setImportSectionId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
                      >
                        {categoryNodes.length > 0 && (
                          <optgroup label="Exam Sections">
                            {categoryNodes.map((c) => {
                              const path = getNodeBreadcrumb(c.parentId);
                              return (
                                <option key={c.id} value={c.id}>
                                  {path ? `${path} → ` : ''}
                                  {c.title}
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                        {allExamBranchNodes.length > 0 && (
                          <optgroup label="Exam / Sub-Exam Levels">
                            {allExamBranchNodes.map((ex) => (
                              <option key={ex.id} value={ex.id}>
                                {getNodeBreadcrumb(ex.id) || ex.title}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Test Title *
                      </label>
                      <input
                        type="text"
                        required
                        value={importTitle}
                        onChange={(e) => setImportTitle(e.target.value)}
                        placeholder="e.g. SBI Clerk Prelims Mock 01"
                        className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Duration (mins)
                      </label>
                      <input
                        type="number"
                        min="5"
                        max="360"
                        value={importDuration}
                        onChange={(e) => setImportDuration(e.target.value)}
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
                        value={importPos}
                        onChange={(e) => setImportPos(e.target.value)}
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
                        value={importNeg}
                        onChange={(e) => setImportNeg(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Access Tier
                      </label>
                      <div className="grid grid-cols-2 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setImportIsFree(true)}
                          className={`py-2 text-xs font-extrabold cursor-pointer transition-colors ${
                            importIsFree
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Free
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportIsFree(false)}
                          className={`py-2 text-xs font-extrabold cursor-pointer transition-colors ${
                            !importIsFree
                              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Paid
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Upload Box + One-Click Sample Templates */}
                  <div className="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                          Upload Test File (.csv or .json)
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          topic, prompt, optionA, optionB, optionC, optionD, correctIndex (A/B/C/D), explanation, shortcutTip
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleDownloadSampleCsv}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#CA8A04]" />
                          Sample CSV
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadSampleJson}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#CA8A04]" />
                          Sample JSON
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        ref={importFileInputRef}
                        type="file"
                        accept=".csv,.json,text/csv,application/json"
                        onChange={(ev) => void handleDirectTestImportFile(ev.target.files?.[0] || null)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={importParsing}
                        onClick={() => importFileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] hover:opacity-90 text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                      >
                        {importParsing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        {importFileName ? `Replace File (${importFileName})` : 'Choose .CSV or .JSON File'}
                      </button>

                      {importResult && (
                        <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          {importResult.validCount} valid row{importResult.validCount === 1 ? '' : 's'}
                          {importResult.skippedCount > 0 ? ` · ${importResult.skippedCount} skipped` : ''}
                          {(() => {
                            const parts = splitQuestionsIntoSafeChunks(importResult.questions).length;
                            return parts > 1 ? ` · auto-splits into ${parts} fast parts` : '';
                          })()}
                        </span>
                      )}
                    </div>

                    {importError && (
                      <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{importError}</span>
                      </div>
                    )}
                  </div>

                  {/* Skipped Rows Diagnostics */}
                  {importResult && importResult.skippedCount > 0 && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/25 p-3 space-y-1.5">
                      <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                        Skipped Rows ({importResult.skippedCount})
                      </p>
                      <ul className="space-y-1 max-h-28 overflow-y-auto text-[11px] text-amber-900 dark:text-amber-200">
                        {importResult.diagnostics
                          .filter((d) => d.status === 'skipped')
                          .map((d) => (
                            <li key={d.rowNumber} className="font-mono">
                              Row {d.rowNumber}: {d.reason} — &ldquo;{d.preview}&rdquo;
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}

                  {/* Row Preview Table */}
                  {importResult && importResult.previewRows.length > 0 && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                      <div className="bg-slate-100 dark:bg-slate-800 px-3 py-2 flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-white">
                        <span>Preview ({importResult.validCount} Valid Questions)</span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {importFileName}
                        </span>
                      </div>
                      <div className="max-h-60 overflow-auto">
                        <table className="w-full text-left text-[11px] border-collapse">
                          <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 sticky top-0 border-b border-slate-200 dark:border-slate-700">
                            <tr>
                              <th className="px-2.5 py-2 font-bold">#</th>
                              <th className="px-2.5 py-2 font-bold">Topic</th>
                              <th className="px-2.5 py-2 font-bold min-w-[200px]">Prompt</th>
                              <th className="px-2.5 py-2 font-bold min-w-[160px]">Options A–D</th>
                              <th className="px-2.5 py-2 font-bold">Key</th>
                              <th className="px-2.5 py-2 font-bold min-w-[140px]">Explanation</th>
                              <th className="px-2.5 py-2 font-bold min-w-[110px]">Shortcut</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                            {importResult.previewRows.slice(0, 50).map((row) => (
                              <tr key={row.rowNumber} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                <td className="px-2.5 py-2 font-mono font-bold">{row.rowNumber}</td>
                                <td className="px-2.5 py-2 font-semibold whitespace-nowrap">{row.topic}</td>
                                <td className="px-2.5 py-2">{row.prompt}</td>
                                <td className="px-2.5 py-2 font-mono text-[10px]">
                                  A: {row.optionA} | B: {row.optionB} | C: {row.optionC} | D: {row.optionD}
                                </td>
                                <td className="px-2.5 py-2">
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 font-mono font-extrabold">
                                    {row.correctLetter}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2 text-slate-500 dark:text-slate-400">
                                  {row.explanation}
                                </td>
                                <td className="px-2.5 py-2 text-slate-500 dark:text-slate-400">
                                  {row.shortcutTip}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={importPublished}
                        onChange={(ev) => setImportPublished(ev.target.checked)}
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
                        disabled={saving || !importResult || importResult.validCount === 0}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {importPublished ? 'Publish Test' : 'Save Draft Test'} (
                        {importResult?.validCount ?? 0} Qs)
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {modal.type === 'hub_button' && (
                <form onSubmit={(e) => void handleSaveHubButton(e)} className="p-5 space-y-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Button Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={btnTitle}
                      onChange={(e) => setBtnTitle(e.target.value)}
                      placeholder="e.g., Banking Special, Sectional Drills, PYQ Vault"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Short Description
                    </label>
                    <input
                      type="text"
                      value={btnSubtitle}
                      onChange={(e) => setBtnSubtitle(e.target.value)}
                      placeholder="e.g., Full mocks, horizontal sections & instant scorecards"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Short Tag
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={btnTag}
                      onChange={(e) => setBtnTag(e.target.value)}
                      placeholder="e.g., Test Series"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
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
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {modal.editing ? 'Save Button' : 'Create Button & Tree'}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ExcelBulkImportModal
        mode="tests"
        isOpen={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        existingUpscNodes={nodes}
        onNotify={onNotify}
        onLegacyFallback={() =>
          openTestImportModal(categoryNodes[0]?.id || allExamBranchNodes[0]?.id || '')
        }
      />

      <GoogleSheetsSyncModal
        isOpen={sheetsSyncOpen}
        onClose={() => setSheetsSyncOpen(false)}
        existingUpscNodes={nodes}
        existingRecallNodes={recallNodes}
        existingRecallGames={recallGames}
        onNotify={onNotify}
      />
    </div>
  );
}

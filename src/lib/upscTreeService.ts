import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  LiveMockWindow,
  MainsPromptItem,
  MockTest,
  TestQuestion,
  UpscCategoryType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../types/platform';

export const UPSC_BOARD_ID = 'upsc_board';

export function makeUpscNodeId(prefix: string, label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${slug || 'node'}_${rand}`;
}

export function subscribeToUpscTree(
  includeUnpublished: boolean,
  onData: (nodes: UpscTreeNode[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'upscTree'), limit(500)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as UpscTreeNode)
        .filter(
          (node) =>
            node.parentId !== 'active_recall_vault' &&
            node.parentId !== 'hub_buttons_root' &&
            node.sectionTag !== 'ACTIVE_RECALL' &&
            node.sectionTag !== 'ACTIVE_RECALL_NODE' &&
            node.sectionTag !== 'HUB_BUTTON' &&
            (includeUnpublished || node.isPublished !== false)
        )
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
      onData(list);
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error('Failed to load UPSC catalog.'));
    }
  );
}

export async function saveUpscBoardNode(input?: Partial<UpscTreeNode>): Promise<string> {
  const id = UPSC_BOARD_ID;
  await setDoc(
    doc(db, 'upscTree', id),
    {
      id,
      nodeType: 'board',
      parentId: '',
      title: (input?.title || 'UPSC').trim().slice(0, 100),
      shortCode: (input?.shortCode || 'UPSC').trim().slice(0, 24),
      description: (
        input?.description ||
        'Union Public Service Commission — Full-Length Mocks, Sectional Drills & PYQ Archives.'
      )
        .trim()
        .slice(0, 360),
      isPublished: true,
      sortOrder: 0,
      createdAt: input?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return id;
}

export async function saveUpscExamNode(input: {
  id?: string;
  parentId?: string;
  nodeType?: 'exam' | 'sub_exam';
  title: string;
  shortCode: string;
  description: string;
  positiveMarks: number;
  negativeMarks: number;
  sortOrder?: number;
  isPublished?: boolean;
  existingCreatedAt?: UpscTreeNode['createdAt'];
}): Promise<string> {
  const resolvedParentId = (input.parentId || UPSC_BOARD_ID).trim() || UPSC_BOARD_ID;
  const resolvedNodeType: 'exam' | 'sub_exam' =
    input.nodeType ?? (resolvedParentId === UPSC_BOARD_ID ? 'exam' : 'sub_exam');
  const prefix = resolvedNodeType === 'sub_exam' ? 'subexam' : 'exam';
  const id = input.id?.trim() || makeUpscNodeId(prefix, input.shortCode || input.title);
  await setDoc(doc(db, 'upscTree', id), {
    id,
    nodeType: resolvedNodeType,
    parentId: resolvedParentId,
    title: input.title.trim().slice(0, 120),
    shortCode: input.shortCode.trim().toUpperCase().slice(0, 24),
    description: input.description.trim().slice(0, 360),
    defaultMarking: {
      positive: Math.max(0.25, Math.min(20, Number(input.positiveMarks) || 2)),
      negative: Math.max(0, Math.min(10, Number(input.negativeMarks) || 0.66)),
    },
    isPublished: input.isPublished !== false,
    sortOrder: Math.max(0, Math.floor(Number(input.sortOrder) || 0)),
    createdAt: input.existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function saveUpscCategoryNode(input: {
  id?: string;
  parentId: string;
  title: string;
  categoryType: UpscCategoryType;
  description: string;
  sortOrder?: number;
  isPublished?: boolean;
  existingCreatedAt?: UpscTreeNode['createdAt'];
}): Promise<string> {
  const id = input.id?.trim() || makeUpscNodeId('cat', `${input.categoryType}_${input.title}`);
  await setDoc(doc(db, 'upscTree', id), {
    id,
    nodeType: 'category',
    parentId: input.parentId.trim(),
    title: input.title.trim().slice(0, 120),
    categoryType: input.categoryType,
    description: input.description.trim().slice(0, 360),
    isPublished: input.isPublished !== false,
    sortOrder: Math.max(0, Math.floor(Number(input.sortOrder) || 0)),
    createdAt: input.existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export async function saveUpscTestNode(input: {
  id?: string;
  parentId: string;
  title: string;
  description: string;
  sectionTag?: string;
  testStage?: 'prelims_mcq' | 'mains_qcab';
  isLiveWindow?: boolean;
  liveWindow?: LiveMockWindow;
  durationMinutes: number;
  marksPerCorrect: number;
  negativeMarks: number;
  isFree: boolean;
  singlePriceINR?: number;
  isPublished?: boolean;
  sortOrder?: number;
  questions: UpscTreeQuestion[];
  mainsPrompts?: MainsPromptItem[];
  existingCreatedAt?: UpscTreeNode['createdAt'];
}): Promise<string> {
  const id = input.id?.trim() || makeUpscNodeId('test', input.title);
  const marksPerCorrect = Math.max(0.25, Math.min(20, Number(input.marksPerCorrect) || 2));
  const negativeMarks = Math.max(0, Math.min(10, Number(input.negativeMarks) || 0.66));
  const testStage: 'prelims_mcq' | 'mains_qcab' =
    input.testStage === 'mains_qcab' ? 'mains_qcab' : 'prelims_mcq';

  const cleanedQuestions: UpscTreeQuestion[] = input.questions.slice(0, 150).map((q, idx) => ({
    id: (q.id || `q_${idx + 1}`).trim().slice(0, 80),
    topic: (q.topic || input.sectionTag || 'General Studies').trim().slice(0, 80),
    questionType: q.questionType || 'single_mcq',
    ...(Array.isArray(q.statements) && q.statements.length > 0
      ? { statements: q.statements.slice(0, 8).map((s) => s.trim().slice(0, 420)) }
      : {}),
    prompt: q.prompt.trim().slice(0, 1950),
    options: [
      (q.options[0] || 'Option A').trim().slice(0, 480),
      (q.options[1] || 'Option B').trim().slice(0, 480),
      (q.options[2] || 'Option C').trim().slice(0, 480),
      (q.options[3] || 'Option D').trim().slice(0, 480),
    ],
    correctIndex: Math.max(0, Math.min(3, Math.floor(Number(q.correctIndex) || 0))),
    explanation: (q.explanation || 'Review the UPSC syllabus concept for this question.')
      .trim()
      .slice(0, 1950),
    ...(q.shortcutTip?.trim() ? { shortcutTip: q.shortcutTip.trim().slice(0, 500) } : {}),
    ...(q.pyqTag?.trim() ? { pyqTag: q.pyqTag.trim().slice(0, 60) } : {}),
    ...(q.difficulty ? { difficulty: q.difficulty } : {}),
    ...(q.conceptTitle?.trim() ? { conceptTitle: q.conceptTitle.trim().slice(0, 120) } : {}),
    ...(q.sourceReference?.trim()
      ? { sourceReference: q.sourceReference.trim().slice(0, 180) }
      : {}),
  }));

  const cleanedMainsPrompts: MainsPromptItem[] = Array.isArray(input.mainsPrompts)
    ? input.mainsPrompts.slice(0, 50).map((item, idx) => {
        const rawMarks = Number(item.marks);
        const marks: 10 | 15 | 20 | 125 =
          rawMarks === 125 ? 125 : rawMarks === 20 ? 20 : rawMarks === 15 ? 15 : 10;
        return {
          id: (item.id || `mains_${idx + 1}`).trim().slice(0, 80),
          number: idx + 1,
          paper: (item.paper || input.sectionTag || 'GS Paper').trim().slice(0, 90),
          marks,
          suggestedWords: Math.max(50, Math.min(1500, Math.floor(Number(item.suggestedWords) || (marks === 15 ? 250 : marks === 20 ? 300 : marks === 125 ? 1000 : 150)))),
          suggestedMinutes: Math.max(3, Math.min(120, Math.floor(Number(item.suggestedMinutes) || (marks === 15 ? 11 : marks === 20 ? 15 : marks === 125 ? 90 : 7)))),
          directiveKeyword: (item.directiveKeyword || 'Discuss').trim().slice(0, 60),
          prompt: item.prompt.trim().slice(0, 1800),
          modelApproach: (Array.isArray(item.modelApproach) ? item.modelApproach : [])
            .map((p) => String(p || '').trim().slice(0, 360))
            .filter(Boolean)
            .slice(0, 8),
          ...(item.conceptTitle?.trim()
            ? { conceptTitle: item.conceptTitle.trim().slice(0, 120) }
            : {}),
          ...(item.sourceReference?.trim()
            ? { sourceReference: item.sourceReference.trim().slice(0, 180) }
            : {}),
        };
      })
    : [];

  const totalMarks =
    testStage === 'mains_qcab' && cleanedMainsPrompts.length > 0
      ? cleanedMainsPrompts.reduce((sum, p) => sum + p.marks, 0)
      : Math.round(cleanedQuestions.length * marksPerCorrect * 100) / 100;

  const cleanedLiveWindow: LiveMockWindow | undefined =
    input.liveWindow &&
    input.liveWindow.startsAt.trim().length >= 10 &&
    input.liveWindow.endsAt.trim().length >= 10 &&
    input.liveWindow.resultsReleaseAt.trim().length >= 10
      ? {
          startsAt: input.liveWindow.startsAt.trim().slice(0, 40),
          endsAt: input.liveWindow.endsAt.trim().slice(0, 40),
          resultsReleaseAt: input.liveWindow.resultsReleaseAt.trim().slice(0, 40),
        }
      : undefined;

  const safeTitleRaw = (input.title || '').trim().slice(0, 140);
  const safeTitle = safeTitleRaw.length >= 2 ? safeTitleRaw : `${safeTitleRaw || 'Practice'} Test`;
  const safeDuration = Number.isFinite(Number(input.durationMinutes))
    ? Math.max(1, Math.min(360, Math.floor(Number(input.durationMinutes))))
    : 60;
  const safeSortOrder = Number.isFinite(Number(input.sortOrder))
    ? Math.max(0, Math.min(10000, Math.floor(Number(input.sortOrder))))
    : 0;
  const safeTotalMarks = Math.max(0, Math.min(10000, Number.isFinite(totalMarks) ? totalMarks : 0));

  await setDoc(doc(db, 'upscTree', id), {
    id,
    nodeType: 'test',
    parentId: input.parentId.trim(),
    title: safeTitle,
    description: (input.description || 'UPSC CBT Mock Test with detailed explanations.')
      .trim()
      .slice(0, 400),
    sectionTag: (input.sectionTag || 'General Studies').trim().slice(0, 80),
    testStage,
    ...(input.isLiveWindow || cleanedLiveWindow ? { isLiveWindow: true } : {}),
    ...(cleanedLiveWindow ? { liveWindow: cleanedLiveWindow } : {}),
    durationMinutes: safeDuration,
    totalMarks: safeTotalMarks,
    marksPerCorrect,
    negativeMarks,
    isFree: Boolean(input.isFree),
    ...(!input.isFree && typeof input.singlePriceINR === 'number' && Number.isFinite(input.singlePriceINR) && input.singlePriceINR > 0
      ? { singlePriceINR: Math.max(1, Math.min(50000, Math.round(input.singlePriceINR))) }
      : {}),
    isPublished: input.isPublished !== false,
    sortOrder: safeSortOrder,
    questions: cleanedQuestions,
    ...(cleanedMainsPrompts.length > 0 ? { mainsPrompts: cleanedMainsPrompts } : {}),
    createdAt: input.existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

/**
 * Deletes a node AND all of its descendant nodes atomically from `upscTree`.
 */
export async function deleteUpscTreeNodeCascade(
  nodeId: string,
  allNodes?: UpscTreeNode[]
): Promise<number> {
  if (nodeId === UPSC_BOARD_ID) {
    throw new Error('The root UPSC Board node cannot be deleted.');
  }

  let nodes = allNodes;
  if (!nodes) {
    const snap = await getDocs(collection(db, 'upscTree'));
    nodes = snap.docs.map((d) => d.data() as UpscTreeNode);
  }

  const idsToDelete = new Set<string>([nodeId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const node of nodes) {
      if (!idsToDelete.has(node.id) && idsToDelete.has(node.parentId)) {
        idsToDelete.add(node.id);
        expanded = true;
      }
    }
  }

  const list = Array.from(idsToDelete);
  const chunkSize = 400;
  for (let i = 0; i < list.length; i += chunkSize) {
    const batch = writeBatch(db);
    list.slice(i, i + chunkSize).forEach((id) => {
      batch.delete(doc(db, 'upscTree', id));
    });
    await batch.commit();
  }

  return list.length;
}

/**
 * Atomically updates `sortOrder` (1, 2, 3...) for an ordered list of sibling node IDs
 * so changes made in the Admin Panel immediately reflect across the student website.
 */
export async function reorderUpscTreeSiblings(orderedNodeIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(orderedNodeIds.filter((id) => id && id !== UPSC_BOARD_ID)));
  if (uniqueIds.length === 0) return;

  const chunkSize = 400;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const batch = writeBatch(db);
    uniqueIds.slice(i, i + chunkSize).forEach((id, offset) => {
      batch.update(doc(db, 'upscTree', id), {
        sortOrder: i + offset + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
}

/**
 * Moves a single node to an explicit 1-based position within its sibling group
 * and re-numbers all siblings cleanly (1, 2, 3...) in one atomic batch.
 */
export async function moveUpscTreeNodeToPosition(
  nodeId: string,
  siblingIdsInCurrentOrder: string[],
  targetPosition1Based: number
): Promise<void> {
  const withoutTarget = siblingIdsInCurrentOrder.filter((id) => id !== nodeId);
  const clampedIndex = Math.max(
    0,
    Math.min(withoutTarget.length, Math.floor(targetPosition1Based) - 1)
  );
  const nextOrder = [
    ...withoutTarget.slice(0, clampedIndex),
    nodeId,
    ...withoutTarget.slice(clampedIndex),
  ];
  await reorderUpscTreeSiblings(nextOrder);
}

/**
 * Maps a Level-4 `upscTree` test node into a MockTest + TestQuestion[] bundle
 * so it launches natively inside the CBT ExamRunner and ResultAnalysisDashboard.
 */
export function adaptUpscTestNodeToMockTest(
  testNode: UpscTreeNode,
  allNodes: UpscTreeNode[]
): {
  mockTest: MockTest;
  questions: TestQuestion[];
  examName: string;
  examNodeId: string;
  categoryTitle: string;
} {
  const byId = new Map(allNodes.map((n) => [n.id, n]));
  const categoryNode = byId.get(testNode.parentId);

  // Walk up arbitrary exam / sub_exam ancestor chain safely (guard against cycles)
  const examChain: UpscTreeNode[] = [];
  const visited = new Set<string>();
  let cursor: UpscTreeNode | undefined = categoryNode
    ? byId.get(categoryNode.parentId)
    : byId.get(testNode.parentId);
  while (cursor && !visited.has(cursor.id) && cursor.nodeType !== 'board') {
    visited.add(cursor.id);
    if (cursor.nodeType === 'exam' || cursor.nodeType === 'sub_exam') {
      examChain.unshift(cursor);
    }
    cursor = byId.get(cursor.parentId);
  }

  const nearestExamNode = examChain[examChain.length - 1];
  const examName =
    examChain.length > 0
      ? examChain.map((n) => n.shortCode || n.title).join(' · ')
      : 'UPSC Exam';
  const examNodeId = nearestExamNode?.id || UPSC_BOARD_ID;
  const categoryTitle = categoryNode?.title || 'Mock Tests';

  const positiveMarks = testNode.marksPerCorrect ?? nearestExamNode?.defaultMarking?.positive ?? 2;
  const negativeMarks = testNode.negativeMarks ?? nearestExamNode?.defaultMarking?.negative ?? 0.66;
  const rawQuestions = Array.isArray(testNode.questions) ? testNode.questions : [];
  const rawMainsPrompts = Array.isArray(testNode.mainsPrompts) ? testNode.mainsPrompts : [];
  const testStage =
    testNode.testStage === 'mains_qcab' || (rawQuestions.length === 0 && rawMainsPrompts.length > 0)
      ? 'mains_qcab'
      : 'prelims_mcq';
  const maxScore =
    testStage === 'mains_qcab' && rawMainsPrompts.length > 0
      ? rawMainsPrompts.reduce((sum, item) => sum + item.marks, 0)
      : Math.max(1, rawQuestions.length * positiveMarks);

  const mockTest: MockTest = {
    id: testNode.id,
    examId: examNodeId,
    subjectId: categoryNode?.id || '',
    title: testNode.title,
    description: testNode.description || `${examName} — ${categoryTitle}`,
    testType:
      categoryNode?.categoryType === 'full'
        ? 'full'
        : categoryNode?.categoryType === 'pyp'
        ? 'pyp'
        : 'sectional',
    sectionLabel: testNode.sectionTag || categoryTitle,
    testStage,
    mainsPrompts: rawMainsPrompts.length > 0 ? rawMainsPrompts : undefined,
    isLiveWindow: Boolean(testNode.isLiveWindow || testNode.liveWindow),
    ...(testNode.liveWindow ? { liveWindow: testNode.liveWindow } : {}),
    durationMinutes: testNode.durationMinutes ?? 60,
    positiveMarks,
    negativeMarks,
    questionCount: testStage === 'mains_qcab' ? rawMainsPrompts.length : rawQuestions.length,
    isFreeSample: testNode.isFree !== false,
    ...(typeof testNode.singlePriceINR === 'number' && testNode.singlePriceINR > 0
      ? { singlePriceINR: Math.round(testNode.singlePriceINR) }
      : {}),
    isPublished: testNode.isPublished !== false,
    allowSectionSwitching: true,
    expectedCutoff: Math.round(maxScore * 0.52 * 100) / 100,
    benchmarkAvgScore: Math.round(maxScore * 0.46 * 100) / 100,
    benchmarkTopperScore: Math.round(maxScore * 0.78 * 100) / 100,
  };

  const questions: TestQuestion[] = rawQuestions.map((q, idx) => ({
    id: q.id || `${testNode.id}_q_${idx + 1}`,
    testId: testNode.id,
    examId: examNodeId,
    subjectId: categoryNode?.id || '',
    topic: q.topic || testNode.sectionTag || 'General Studies',
    questionType: q.questionType || 'single_mcq',
    statements: q.statements,
    prompt: q.prompt,
    options: q.options,
    correctIndex: q.correctIndex,
    explanation: q.explanation,
    shortcutTip: q.shortcutTip,
    pyqTag: q.pyqTag,
    orderIndex: idx,
    isFreeSample: mockTest.isFreeSample,
    isPublished: true,
  }));

  return { mockTest, questions, examName, examNodeId, categoryTitle };
}

/**
 * 1-Click Seed: Default 4-Level Tree with ONLY 1 Exam ("UPSC") -> 3 Categories -> Playable Tests.
 * Admins create any additional exams themselves from the Visual Tree Manager.
 */
const LEGACY_MULTI_EXAM_SEED_IDS = [
  'exam_upsc_cse',
  'exam_upsc_capf',
  'exam_upsc_cds',
  'cat_cse_full',
  'cat_cse_sectional',
  'cat_cse_pyp',
  'cat_capf_full',
  'cat_capf_sectional',
  'cat_capf_pyp',
  'cat_cds_full',
  'cat_cds_sectional',
  'cat_cds_pyp',
  'test_cse_full_01',
  'test_cse_sec_polity',
  'test_cse_pyq_2024',
  'test_capf_full_01',
  'test_cds_full_01',
];

export async function seedDefaultUpscTree(): Promise<{
  examsCount: number;
  categoriesCount: number;
  testsCount: number;
}> {
  const nodes: Array<Omit<UpscTreeNode, 'createdAt' | 'updatedAt'>> = [
    // LEVEL 1: ROOT BOARD
    {
      id: UPSC_BOARD_ID,
      nodeType: 'board',
      parentId: '',
      title: 'Explore Exams',
      shortCode: 'EXAMS',
      description: 'Structured CBT Mock Tests, Sectional Drills & Previous Year Papers.',
      isPublished: true,
      sortOrder: 0,
    },

    // LEVEL 2: SINGLE DEFAULT EXAM — UPSC (Admin adds more exams themselves)
    {
      id: 'exam_upsc',
      nodeType: 'exam',
      parentId: UPSC_BOARD_ID,
      title: 'UPSC',
      shortCode: 'UPSC',
      description:
        'Union Public Service Commission — Full-Length Mocks, Sectional Tests & Previous Year Papers.',
      defaultMarking: { positive: 2, negative: 0.66 },
      isPublished: true,
      sortOrder: 1,
    },

    // LEVEL 3: CATEGORIES — UPSC
    {
      id: 'cat_upsc_full',
      nodeType: 'category',
      parentId: 'exam_upsc',
      title: 'Full-Length Tests',
      categoryType: 'full',
      description: 'Complete UPSC Prelims GS Paper I timed exam simulations.',
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'cat_upsc_sectional',
      nodeType: 'category',
      parentId: 'exam_upsc',
      title: 'Sectional Tests',
      categoryType: 'sectional',
      description: 'Focused drills in Indian Polity, Economy, Geography, Environment & History.',
      isPublished: true,
      sortOrder: 2,
    },
    {
      id: 'cat_upsc_pyp',
      nodeType: 'category',
      parentId: 'exam_upsc',
      title: 'Previous Year Papers (PYQs)',
      categoryType: 'pyp',
      description: 'Official trend UPSC Prelims solved papers with elimination notes.',
      isPublished: true,
      sortOrder: 3,
    },

    // LEVEL 4: PLAYABLE TESTS — UPSC
    {
      id: 'test_upsc_full_01',
      nodeType: 'test',
      parentId: 'cat_upsc_full',
      title: 'UPSC Prelims 2026 — GS Paper I Grand Mock 01',
      description: 'Latest UPSC pair-elimination & statement-based GS Paper I simulation.',
      sectionTag: 'GS Paper I',
      durationMinutes: 120,
      totalMarks: 12,
      marksPerCorrect: 2,
      negativeMarks: 0.66,
      isFree: true,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'upsc_f1_q1',
          topic: 'Indian Polity',
          questionType: 'multi_statement',
          statements: [
            '1. A Money Bill can be introduced in either House of Parliament only with the prior recommendation of the President.',
            '2. The Rajya Sabha cannot amend or reject a Money Bill and must return it within 14 days.',
            '3. The Speaker of the Lok Sabha certifies whether a Bill is a Money Bill, and this decision is final.',
          ],
          prompt:
            'Consider the following statements regarding Money Bills in India. How many of the statements given above are correct?',
          options: ['Only one', 'Only two', 'All three', 'None'],
          correctIndex: 1,
          explanation:
            'Statement 1 is incorrect: Under Article 109(1), a Money Bill can ONLY be introduced in the Lok Sabha, never in the Rajya Sabha. Statements 2 and 3 are correct under Articles 109 and 110(3). Hence only two statements are correct.',
          shortcutTip:
            'Watch for the trap "either House" on Money Bills — Lok Sabha holds exclusive introduction power.',
        },
        {
          id: 'upsc_f1_q2',
          topic: 'Indian Economy',
          questionType: 'assertion_reason',
          statements: [
            'Statement-I: An increase in the Cash Reserve Ratio (CRR) by the Reserve Bank of India generally reduces credit creation by commercial banks.',
            'Statement-II: Commercial banks earn no interest on the cash balances maintained with the RBI as CRR.',
          ],
          prompt: 'Which one of the following is correct in respect of the above statements?',
          options: [
            'Both Statement-I and Statement-II are correct and Statement-II explains Statement-I',
            'Both Statement-I and Statement-II are correct, but Statement-II does not explain Statement-I',
            'Statement-I is correct, but Statement-II is incorrect',
            'Statement-I is incorrect, but Statement-II is correct',
          ],
          correctIndex: 1,
          explanation:
            'Both statements are factually correct. Higher CRR locks a larger share of NDTL with RBI, lowering lendable funds (money multiplier falls). While banks do not earn interest on CRR balances, credit contraction happens because reserves are impounded, not solely because interest is zero.',
          shortcutTip:
            'In Statement-I/II items, verify factual truth first, then test strict causal "because" link.',
        },
        {
          id: 'upsc_f1_q3',
          topic: 'Environment & Ecology',
          questionType: 'pair_matching',
          statements: [
            '1. Keibul Lamjao National Park — Manipur (Floating Phumdis)',
            '2. Nokrek Biosphere Reserve — Arunachal Pradesh',
            '3. Bhitarkanika National Park — Odisha (Saltwater Crocodile)',
          ],
          prompt:
            'Consider the following pairs of Protected Areas and States. How many of the pairs given above are correctly matched?',
          options: ['Only one pair', 'Only two pairs', 'All three pairs', 'None of the pairs'],
          correctIndex: 1,
          explanation:
            'Pair 1 is correct (Loktak Lake, Manipur). Pair 2 is incorrect — Nokrek Biosphere Reserve is located in the Garo Hills of Meghalaya, not Arunachal Pradesh. Pair 3 is correct (Odisha mangroves). Hence only two pairs are correctly matched.',
          shortcutTip:
            'Remember: Nokrek = Meghalaya (Garo Hills); Namdapha & Mouling = Arunachal Pradesh.',
        },
        {
          id: 'upsc_f1_q4',
          topic: 'Modern History',
          questionType: 'multi_statement',
          statements: [
            '1. The Ilbert Bill Controversy (1883) sought to remove judicial disqualification of Indian magistrates to try European subjects.',
            '2. The Vernacular Press Act (1878) was repealed during the tenure of Lord Ripon.',
            '3. The Factory Act of 1881 primarily regulated working hours of adult male workers in textile mills.',
          ],
          prompt:
            'Consider the following statements about 19th-century British Indian reforms. How many of the statements given above are correct?',
          options: ['Only one', 'Only two', 'All three', 'None'],
          correctIndex: 1,
          explanation:
            'Statements 1 and 2 are correct (both associated with Lord Ripon). Statement 3 is incorrect: the First Factory Act of 1881 focused primarily on child labour (prohibiting employment of children under 7 and capping hours for ages 7–12), not adult males.',
        },
        {
          id: 'upsc_f1_q5',
          topic: 'Geography',
          questionType: 'single_mcq',
          prompt:
            'Which one of the following river basins in India does NOT drain into the Bay of Bengal?',
          options: ['Mahanadi', 'Godavari', 'Periyar', 'Subarnarekha'],
          correctIndex: 2,
          explanation:
            'The Periyar is the longest river of Kerala and flows westward into the Arabian Sea (Vembanad Lake). Mahanadi, Godavari, and Subarnarekha are east-flowing rivers draining into the Bay of Bengal.',
        },
        {
          id: 'upsc_f1_q6',
          topic: 'Science & Tech',
          questionType: 'single_mcq',
          prompt:
            'In the context of space exploration, a "Lagrange Point" (such as L1 used by Aditya-L1) is best described as a location where:',
          options: [
            'Earth’s magnetic field completely neutralizes solar wind particles',
            'The gravitational pull of two large bodies balances the centripetal force required for a smaller object to orbit with them',
            'Atmospheric drag becomes zero for Low Earth Orbit satellites',
            'Geostationary satellites experience zero eclipse throughout the year',
          ],
          correctIndex: 1,
          explanation:
            'Lagrange points are five equilibrium positions in a two-body orbital configuration (e.g., Sun-Earth) where gravitational forces and orbital centripetal force balance, letting spacecraft like Aditya-L1 maintain a stable halo orbit with minimal fuel.',
        },
      ],
    },
    {
      id: 'test_upsc_sec_polity',
      nodeType: 'test',
      parentId: 'cat_upsc_sectional',
      title: 'Indian Polity Sectional — Fundamental Rights & Parliament',
      description:
        'High-yield Laxmikanth & Constitutional Articles sectional drill for UPSC Prelims.',
      sectionTag: 'Indian Polity',
      durationMinutes: 30,
      totalMarks: 10,
      marksPerCorrect: 2,
      negativeMarks: 0.66,
      isFree: true,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'upsc_pol_q1',
          topic: 'Indian Polity',
          questionType: 'single_mcq',
          prompt:
            'Which of the following Fundamental Rights are available ONLY to Indian citizens and NOT to foreigners?',
          options: [
            'Articles 14, 20, 21 and 21A',
            'Articles 15, 16, 19, 29 and 30',
            'Articles 15, 17, 23 and 25',
            'Articles 16, 19, 21 and 32',
          ],
          correctIndex: 1,
          explanation:
            'Articles 15, 16, 19, 29, and 30 are exclusively guaranteed to citizens of India. Articles 14, 20, 21, 21A, 22, 23, 24, 25–28 are available to both citizens and foreigners (except enemy aliens).',
          shortcutTip: 'Memorize the golden five citizen-only Articles: 15, 16, 19, 29, 30.',
        },
        {
          id: 'upsc_pol_q2',
          topic: 'Indian Polity',
          questionType: 'multi_statement',
          statements: [
            '1. The writ of Prohibition can be issued only against judicial and quasi-judicial authorities.',
            '2. The writ of Quo-Warranto can be sought by any interested person, not necessarily the aggrieved person.',
            '3. The writ jurisdiction of High Courts under Article 226 is narrower than that of the Supreme Court under Article 32.',
          ],
          prompt:
            'Consider the following statements about Constitutional Writs. How many of the statements given above are correct?',
          options: ['Only one', 'Only two', 'All three', 'None'],
          correctIndex: 1,
          explanation:
            'Statements 1 and 2 are correct. Statement 3 is incorrect: High Court writ jurisdiction under Article 226 is WIDER than Article 32 because High Courts can issue writs for both Fundamental Rights and ordinary legal rights.',
        },
        {
          id: 'upsc_pol_q3',
          topic: 'Indian Polity',
          questionType: 'single_mcq',
          prompt:
            'Under the Constitution of India, the Tenth Schedule (Anti-Defection Law) was inserted by which Constitutional Amendment Act?',
          options: [
            '42nd Amendment Act, 1976',
            '44th Amendment Act, 1978',
            '52nd Amendment Act, 1985',
            '91st Amendment Act, 2003',
          ],
          correctIndex: 2,
          explanation:
            'The 52nd Constitutional Amendment Act of 1985 added the Tenth Schedule. Later, the 91st Amendment Act (2003) omitted the one-third split exemption.',
        },
        {
          id: 'upsc_pol_q4',
          topic: 'Indian Polity',
          questionType: 'single_mcq',
          prompt:
            'Who presides over a joint sitting of both Houses of Parliament under Article 108 in the absence of both the Speaker and Deputy Speaker of the Lok Sabha?',
          options: [
            'Chairman of the Rajya Sabha',
            'Deputy Chairman of the Rajya Sabha',
            'Senior-most Member of Lok Sabha',
            'Minister of Parliamentary Affairs',
          ],
          correctIndex: 1,
          explanation:
            'Under Article 118(4), the Speaker presides; in their absence, the Deputy Speaker of Lok Sabha; in their absence, the Deputy Chairman of Rajya Sabha. The Chairman of Rajya Sabha (Vice-President) never presides over a joint sitting as they are not a member of either House.',
        },
        {
          id: 'upsc_pol_q5',
          topic: 'Indian Polity',
          questionType: 'single_mcq',
          prompt:
            'The Finance Commission of India is constituted by the President every five years under which Article of the Constitution?',
          options: ['Article 263', 'Article 279A', 'Article 280', 'Article 315'],
          correctIndex: 2,
          explanation:
            'Article 280 provides for a quasi-judicial Finance Commission every five years. Article 263 is Inter-State Council, Article 279A is GST Council, and Article 315 is UPSC/SPSCs.',
        },
      ],
    },
    {
      id: 'test_upsc_pyq_01',
      nodeType: 'test',
      parentId: 'cat_upsc_pyp',
      title: 'UPSC Prelims PYQ — High-Yield Trend Capsule (Pro)',
      description:
        'Curated UPSC Prelims PYQ-modeled analytical capsule with full elimination analysis.',
      sectionTag: 'PYQ Capsule',
      durationMinutes: 30,
      totalMarks: 8,
      marksPerCorrect: 2,
      negativeMarks: 0.66,
      isFree: false,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'upsc_pyq_q1',
          topic: 'Ancient History',
          questionType: 'pair_matching',
          statements: [
            '1. Dholavira — Water harvesting & tripartite town planning',
            '2. Lothal — Tidal dockyard',
            '3. Kalibangan — Ploughed field evidence',
          ],
          prompt:
            'Consider the following pairs of Indus Valley sites and key archaeological findings. How many pairs are correctly matched?',
          options: ['Only one', 'Only two', 'All three', 'None'],
          correctIndex: 2,
          explanation:
            'All three pairs are classic UPSC PYQ staples and are accurately matched: Dholavira (Gujarat) for reservoirs and 3-part citadel/middle/lower town, Lothal (Gujarat) for dockyard, and Kalibangan (Rajasthan) for ploughed field.',
          pyqTag: 'UPSC Trend',
        },
        {
          id: 'upsc_pyq_q2',
          topic: 'Indian Economy',
          questionType: 'single_mcq',
          prompt:
            'Which of the following constitutes part of the Capital Account of India’s Balance of Payments (BoP)?',
          options: [
            'Remittances sent by Non-Resident Indians to families in India',
            'Exports of IT software services',
            'Foreign Direct Investment (FDI) and External Commercial Borrowings (ECBs)',
            'Interest payments on external sovereign debt',
          ],
          correctIndex: 2,
          explanation:
            'FDI, FPI, ECBs, and NRI deposits belong to the Capital Account (assets/liabilities). Remittances, software exports, and interest payments are Current Account transactions.',
          pyqTag: 'UPSC Trend',
        },
        {
          id: 'upsc_pyq_q3',
          topic: 'Environment & Ecology',
          questionType: 'single_mcq',
          prompt:
            'Under the Wildlife (Protection) Act, 1972 (as amended in 2022), the statutory schedules were rationalized from six schedules to how many schedules?',
          options: ['Three', 'Four', 'Five', 'Seven'],
          correctIndex: 1,
          explanation:
            'The Wildlife (Protection) Amendment Act, 2022 reduced the number of schedules from six to four (Schedule I highest protection, Schedule II lesser protection, Schedule III plants, Schedule IV CITES specimens).',
          pyqTag: 'UPSC Trend',
        },
        {
          id: 'upsc_pyq_q4',
          topic: 'Geography',
          questionType: 'single_mcq',
          prompt:
            'With reference to Indian monsoons, a "Positive Indian Ocean Dipole (IOD)" is generally associated with:',
          options: [
            'Warmer sea surface temperatures in the western Indian Ocean relative to the eastern Indian Ocean, aiding Indian monsoon rainfall',
            'Cooler western Indian Ocean leading to severe drought across peninsular India',
            'Complete reversal of the Somali Jet stream during July',
            'Formation of polar vortex anomalies over the Tibetan Plateau',
          ],
          correctIndex: 0,
          explanation:
            'A Positive IOD means warmer-than-normal waters in the western Indian Ocean (near Africa/Arabian Sea) and cooler waters near Sumatra, strengthening moisture flow toward India and often offsetting El Nino deficits.',
          pyqTag: 'UPSC Trend',
        },
      ],
    },
  ];

  const batch = writeBatch(db);
  for (const legacyId of LEGACY_MULTI_EXAM_SEED_IDS) {
    batch.delete(doc(db, 'upscTree', legacyId));
  }
  for (const node of nodes) {
    batch.set(doc(db, 'upscTree', node.id), {
      ...node,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();

  return {
    examsCount: nodes.filter((n) => n.nodeType === 'exam').length,
    categoriesCount: nodes.filter((n) => n.nodeType === 'category').length,
    testsCount: nodes.filter((n) => n.nodeType === 'test').length,
  };
}

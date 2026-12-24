import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  LiveMockWindow,
  MainsPromptItem,
  MockTest,
  TestQuestion,
  UpscCategoryType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../types/platform';
import {
  buildTestMetaMarker,
  extractTestExtendedMeta,
  isTestMetaMarker,
  type CatalogTestStatus,
  type TestDifficultyLabel,
  type UnifiedTestAccess,
} from './testDisplayState';
import {
  compactCatalogNodes,
  LOCAL_CLOUD_IDB_KEYS,
  LOCAL_CLOUD_KEYS,
  saveLocalSnapshot,
} from './localCloudCache';
import { cacheTestBundle } from './offlineCbtStore';

export const UPSC_BOARD_ID = 'upsc_board';

export function makeUpscNodeId(prefix: string, label: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_\-]/g, '_') || 'node';
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${safePrefix}_${slug || 'node'}_${rand}`;
}

function sanitizeNodeId(raw: string | undefined, fallbackPrefix: string, label: string): string {
  const trimmed = (raw || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return trimmed.length >= 1 ? trimmed : makeUpscNodeId(fallbackPrefix, label);
}

export function subscribeToUpscTree(
  includeUnpublished: boolean,
  onData: (nodes: UpscTreeNode[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const treeQuery = includeUnpublished
    ? query(collection(db, 'upscTree'), limit(500))
    : query(collection(db, 'upscTree'), where('isPublished', '==', true), limit(500));
  return onSnapshot(
    treeQuery,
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
      if (!includeUnpublished && list.length > 0) {
        saveLocalSnapshot(
          LOCAL_CLOUD_KEYS.UPSC_TREE_META_PUB,
          compactCatalogNodes(list as unknown as Array<Record<string, unknown>>)
        );
        void cacheTestBundle(LOCAL_CLOUD_IDB_KEYS.UPSC_TREE_FULL_PUB, list);
      }
      onData(list);
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error('Failed to load UPSC catalog.'));
    }
  );
}

export async function saveUpscBoardNode(input?: Partial<UpscTreeNode>): Promise<string> {
  const id = UPSC_BOARD_ID;
  const ref = doc(db, 'upscTree', id);
  const existingSnap = await getDoc(ref);
  if (existingSnap.exists()) {
    // Preserve immutable createdAt/nodeType — no need to overwrite existing board node
    return id;
  }
  await setDoc(ref, {
    id,
    nodeType: 'board',
    parentId: '',
    title: (input?.title || 'Test Series').trim().slice(0, 100),
    shortCode: (input?.shortCode || 'TEST').trim().slice(0, 24),
    description: (
      input?.description ||
      'Structured mock tests, sectional drills, and previous year question papers.'
    )
      .trim()
      .slice(0, 360),
    isPublished: true,
    sortOrder: 0,
    createdAt: input?.createdAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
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
  const ref = doc(db, 'upscTree', id);
  const existingSnap = await getDoc(ref);
  const existingData = existingSnap.exists() ? (existingSnap.data() as Partial<UpscTreeNode>) : null;
  await setDoc(ref, {
    id,
    nodeType: existingData?.nodeType || resolvedNodeType,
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
    createdAt: existingData?.createdAt ?? input.existingCreatedAt ?? serverTimestamp(),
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
  const ref = doc(db, 'upscTree', id);
  const existingSnap = await getDoc(ref);
  const existingData = existingSnap.exists() ? (existingSnap.data() as Partial<UpscTreeNode>) : null;
  await setDoc(ref, {
    id,
    nodeType: existingData?.nodeType || 'category',
    parentId: input.parentId.trim(),
    title: input.title.trim().slice(0, 120),
    categoryType: input.categoryType,
    description: input.description.trim().slice(0, 360),
    isPublished: input.isPublished !== false,
    sortOrder: Math.max(0, Math.floor(Number(input.sortOrder) || 0)),
    createdAt: existingData?.createdAt ?? input.existingCreatedAt ?? serverTimestamp(),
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
  unlockDate?: string;
  difficulty?: TestDifficultyLabel;
  badgeText?: string;
  catalogCategory?: string;
  catalogExam?: string;
  catalogSubExam?: string;
  catalogStage?: string;
  catalogDivision?: string;
  catalogAccess?: UnifiedTestAccess;
  catalogDisplayOrder?: number;
  catalogStatus?: CatalogTestStatus;
  existingCreatedAt?: UpscTreeNode['createdAt'];
}): Promise<string> {
  const id = sanitizeNodeId(input.id, 'test', input.title);
  const safeParentId = (input.parentId || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
  if (!safeParentId) {
    throw new Error('Please pick a valid Section before saving this test.');
  }
  const rawPos = Number(input.marksPerCorrect);
  const marksPerCorrect = Math.max(
    0.25,
    Math.min(20, Number.isFinite(rawPos) && rawPos > 0 ? rawPos : 2)
  );
  const rawNeg = Number(input.negativeMarks);
  const negativeMarks = Math.max(
    0,
    Math.min(10, Number.isFinite(rawNeg) && rawNeg >= 0 ? rawNeg : 0.66)
  );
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
    explanation: (q.explanation || 'Review the solution and key concept for this question.')
      .trim()
      .slice(0, 1950),
    ...(q.shortcutTip?.trim() ? { shortcutTip: q.shortcutTip.trim().slice(0, 500) } : {}),
    ...(q.pyqTag?.trim() ? { pyqTag: q.pyqTag.trim().slice(0, 60) } : {}),
    ...(q.difficulty ? { difficulty: q.difficulty } : {}),
    ...(q.conceptTitle?.trim() ? { conceptTitle: q.conceptTitle.trim().slice(0, 120) } : {}),
    ...(q.sourceReference?.trim()
      ? { sourceReference: q.sourceReference.trim().slice(0, 180) }
      : {}),
    ...(q.sectionName?.trim() ? { sectionName: q.sectionName.trim().slice(0, 100) } : {}),
    ...(typeof q.sectionOrder === 'number' && q.sectionOrder > 0
      ? { sectionOrder: Math.floor(q.sectionOrder) }
      : {}),
    ...(typeof q.sectionDurationMins === 'number' && q.sectionDurationMins > 0
      ? { sectionDurationMins: Math.round(q.sectionDurationMins) }
      : {}),
    ...(q.sectionLockOneWay ? { sectionLockOneWay: true } : {}),
    ...(typeof q.questionOrder === 'number' && q.questionOrder > 0
      ? { questionOrder: Math.floor(q.questionOrder) }
      : {}),
    ...(q.passageId?.trim() ? { passageId: q.passageId.trim().slice(0, 80) } : {}),
    ...(q.promptAltLang?.trim() ? { promptAltLang: q.promptAltLang.trim().slice(0, 1950) } : {}),
    ...(q.tableData?.trim() ? { tableData: q.tableData.trim().slice(0, 8000) } : {}),
    ...(q.imageUrl?.trim() ? { imageUrl: q.imageUrl.trim().slice(0, 1200) } : {}),
    ...(Array.isArray(q.optionsAlt) && q.optionsAlt.some((o) => Boolean(o && o.trim()))
      ? {
          optionsAlt: [
            (q.optionsAlt[0] || '').trim().slice(0, 480),
            (q.optionsAlt[1] || '').trim().slice(0, 480),
            (q.optionsAlt[2] || '').trim().slice(0, 480),
            (q.optionsAlt[3] || '').trim().slice(0, 480),
          ] as [string, string, string, string],
        }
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

  try {
    const ref = doc(db, 'upscTree', id);
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Partial<UpscTreeNode>) : null;
    await setDoc(ref, {
      id,
      nodeType: existingData?.nodeType || 'test',
      parentId: safeParentId,
      title: safeTitle,
      description: (input.description || 'Score Vault CBT Mock Test with detailed explanations.')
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
      ...(() => {
        const metaMarker = buildTestMetaMarker({
          unlockDate: input.unlockDate,
          difficulty: input.difficulty,
          badgeText: input.badgeText,
          catalogCategory: input.catalogCategory,
          catalogExam: input.catalogExam,
          catalogSubExam: input.catalogSubExam,
          catalogStage: input.catalogStage,
          catalogDivision: input.catalogDivision,
          catalogAccess: input.catalogAccess,
          catalogDisplayOrder: input.catalogDisplayOrder,
          catalogStatus: input.catalogStatus,
        });
        const mergedMains =
          testStage === 'prelims_mcq' && metaMarker
            ? [metaMarker, ...cleanedMainsPrompts].slice(0, 50)
            : cleanedMainsPrompts;
        return mergedMains.length > 0 ? { mainsPrompts: mergedMains } : {};
      })(),
      createdAt: existingData?.createdAt ?? input.existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `upscTree/${id}`);
  }
  return id;
}

export const SAFE_MAX_QUESTIONS_PER_DOC = 150;
export const SAFE_MAX_DOC_BYTES = 700 * 1024; // 700 KB safe cushion under Firestore 1 MiB limit

export function estimateQuestionsPayloadBytes(questions: UpscTreeQuestion[]): number {
  try {
    const str = JSON.stringify(questions);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).byteLength : str.length;
  } catch {
    return questions.length * 1024;
  }
}

export function splitQuestionsIntoSafeChunks(
  questions: UpscTreeQuestion[],
  maxPerChunk = SAFE_MAX_QUESTIONS_PER_DOC,
  maxBytes = SAFE_MAX_DOC_BYTES
): UpscTreeQuestion[][] {
  if (questions.length === 0) return [[]];
  const chunks: UpscTreeQuestion[][] = [];
  let current: UpscTreeQuestion[] = [];
  let currentBytes = 0;

  for (const q of questions) {
    const qBytes = estimateQuestionsPayloadBytes([q]);
    const wouldExceedCount = current.length >= maxPerChunk;
    const wouldExceedBytes = current.length > 0 && currentBytes + qBytes > maxBytes;
    if (wouldExceedCount || wouldExceedBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(q);
    currentBytes += qBytes;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Safely persists tests of ANY size (even 300, 500, or 1,000+ questions uploaded via CSV/JSON).
 * - If questions fit inside 1 document (<=150 Qs AND <700 KB), saves cleanly as 1 test doc.
 * - Otherwise auto-splits into numbered fast-loading parts with retry backoff so uploads never
 *   fail Firestore's 1 MiB document cap or silently truncate questions.
 */
export async function saveUpscTestNodeChunked(
  input: Parameters<typeof saveUpscTestNode>[0],
  onProgress?: (info: { partIndex: number; totalParts: number; questionCount: number }) => void
): Promise<{ savedIds: string[]; totalParts: number; totalQuestions: number }> {
  const chunks = splitQuestionsIntoSafeChunks(input.questions);
  if (chunks.length === 1) {
    onProgress?.({ partIndex: 1, totalParts: 1, questionCount: chunks[0].length });
    const id = await saveUpscTestNode({ ...input, questions: chunks[0] });
    return { savedIds: [id], totalParts: 1, totalQuestions: chunks[0].length };
  }

  const savedIds: string[] = [];
  const baseTitle = input.title.trim().slice(0, 108);
  const totalQs = input.questions.length;
  const perQuestionMinutes =
    totalQs > 0 && input.durationMinutes > 0
      ? Math.max(0.25, input.durationMinutes / totalQs)
      : 1;
  let runningStart = 1;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const startNum = runningStart;
    const endNum = runningStart + chunk.length - 1;
    runningStart = endNum + 1;

    const partTitle = `${baseTitle} — Part ${i + 1} (Q${startNum}–${endNum})`;
    const partDuration = Math.max(
      5,
      Math.min(360, Math.round(chunk.length * perQuestionMinutes))
    );
    const partSortOrder = (input.sortOrder ?? 1) + i;

    let lastErr: unknown;
    let savedId: string | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const basePartId = input.id?.trim();
        const partId = basePartId
          ? i === 0
            ? basePartId
            : `${basePartId.slice(0, 118)}_p${i + 1}`
          : undefined;
        savedId = await saveUpscTestNode({
          ...input,
          id: partId,
          title: partTitle,
          description: `${(input.description || 'Practice test').trim().slice(0, 320)} (Part ${i + 1} of ${chunks.length})`,
          durationMinutes: partDuration,
          sortOrder: partSortOrder,
          questions: chunk,
          existingCreatedAt: i === 0 ? input.existingCreatedAt : undefined,
        });
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((res) => setTimeout(res, 350 * (attempt + 1)));
      }
    }
    if (!savedId) {
      throw lastErr instanceof Error
        ? lastErr
        : new Error(`Failed saving Part ${i + 1} of ${chunks.length}.`);
    }
    savedIds.push(savedId);
    onProgress?.({ partIndex: i + 1, totalParts: chunks.length, questionCount: chunk.length });
  }

  return {
    savedIds,
    totalParts: chunks.length,
    totalQuestions: totalQs,
  };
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
  const uniqueIds = Array.from(
    new Set(orderedNodeIds.filter((id) => id && id !== UPSC_BOARD_ID))
  );
  if (uniqueIds.length === 0) return;

  try {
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
  } catch {
    // Fallback per-doc so one stale/deleted sibling ID never fails saving an active test
    await Promise.all(
      uniqueIds.map((id, idx) =>
        updateDoc(doc(db, 'upscTree', id), {
          sortOrder: idx + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined)
      )
    );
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
 * Toggles whether a test node is Free (`isFree: true`) or Paid (`isFree: false`).
 */
export async function toggleUpscTestFree(testId: string, isFree: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'upscTree', testId), {
      isFree: Boolean(isFree),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `upscTree/${testId}`);
  }
}

/**
 * Safely hides or publishes a test node without deleting any student attempts or history.
 */
export async function setUpscTestVisibility(testId: string, isPublished: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'upscTree', testId), {
      isPublished: Boolean(isPublished),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `upscTree/${testId}`);
  }
}

/**
 * Inserts a new intermediate level (`exam` when under a board root, otherwise `sub_exam`)
 * under `parentId`, and reparents any selected direct children (`childIdsToMove`) inside it
 * while preserving each child's existing `nodeType` and `createdAt`.
 */
export async function insertIntermediateUpscNode(input: {
  parentId: string;
  title: string;
  shortCode: string;
  description?: string;
  positiveMarks?: number;
  negativeMarks?: number;
  childIdsToMove?: string[];
  sortOrder?: number;
  isPublished?: boolean;
}): Promise<string> {
  const resolvedParentId = (input.parentId || UPSC_BOARD_ID).trim() || UPSC_BOARD_ID;
  const isBoardRoot =
    resolvedParentId === UPSC_BOARD_ID || resolvedParentId.startsWith('custom_root_');
  const nodeType: 'exam' | 'sub_exam' = isBoardRoot ? 'exam' : 'sub_exam';
  const prefix = nodeType === 'sub_exam' ? 'subexam' : 'exam';
  const newId = makeUpscNodeId(prefix, input.shortCode || input.title);

  const batch = writeBatch(db);
  batch.set(doc(db, 'upscTree', newId), {
    id: newId,
    nodeType,
    parentId: resolvedParentId,
    title: input.title.trim().slice(0, 120),
    shortCode: input.shortCode.trim().toUpperCase().slice(0, 24),
    description: (input.description || `${input.title.trim()} track.`).trim().slice(0, 360),
    defaultMarking: {
      positive: Math.max(0.25, Math.min(20, Number(input.positiveMarks) || 1)),
      negative: Math.max(0, Math.min(10, Number(input.negativeMarks) || 0.25)),
    },
    isPublished: input.isPublished !== false,
    sortOrder: Math.max(0, Math.floor(Number(input.sortOrder) || 1)),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const uniqueChildren = Array.from(
    new Set((input.childIdsToMove || []).map((id) => id.trim()).filter(Boolean))
  ).filter((id) => id !== newId && id !== UPSC_BOARD_ID);

  for (const childId of uniqueChildren) {
    batch.update(doc(db, 'upscTree', childId), {
      parentId: newId,
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return newId;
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

  const positiveMarks = testNode.marksPerCorrect ?? nearestExamNode?.defaultMarking?.positive ?? 1;
  const negativeMarks = testNode.negativeMarks ?? nearestExamNode?.defaultMarking?.negative ?? 0.25;
  const rawQuestions = (Array.isArray(testNode.questions) ? testNode.questions : [])
    .map((q, idx) => ({ q, idx }))
    .sort((a, b) => {
      const oa = typeof a.q.questionOrder === 'number' && a.q.questionOrder > 0 ? a.q.questionOrder : a.idx + 1;
      const ob = typeof b.q.questionOrder === 'number' && b.q.questionOrder > 0 ? b.q.questionOrder : b.idx + 1;
      return oa - ob || a.idx - b.idx;
    })
    .map((entry) => entry.q);
  const rawMainsPrompts = Array.isArray(testNode.mainsPrompts)
    ? testNode.mainsPrompts.filter((p) => !isTestMetaMarker(p))
    : [];
  const extendedMeta = extractTestExtendedMeta(testNode);
  const testStage =
    testNode.testStage === 'mains_qcab' || (rawQuestions.length === 0 && rawMainsPrompts.length > 0)
      ? 'mains_qcab'
      : 'prelims_mcq';
  const maxScore =
    testStage === 'mains_qcab' && rawMainsPrompts.length > 0
      ? rawMainsPrompts.reduce((sum, item) => sum + item.marks, 0)
      : Math.max(1, rawQuestions.length * positiveMarks);

  // Derive ordered sectional timers & strict one-way lock from question metadata (Rules & Flow)
  const orderedSecTimers: Array<{ section: string; durationMinutes: number }> = [];
  const seenSecNames = new Set<string>();
  let anySectionLock = false;
  for (const q of rawQuestions) {
    if (q.sectionLockOneWay) anySectionLock = true;
    const secLabel = (q.sectionName || q.topic || '').trim();
    if (!secLabel) continue;
    const secKey = secLabel.toLowerCase();
    if (!seenSecNames.has(secKey)) {
      seenSecNames.add(secKey);
      if (typeof q.sectionDurationMins === 'number' && q.sectionDurationMins > 0) {
        orderedSecTimers.push({
          section: secLabel,
          durationMinutes: Math.max(1, Math.round(q.sectionDurationMins)),
        });
      }
    }
  }
  const hasMultiSectionLock = seenSecNames.size > 1 && anySectionLock;
  const computedDuration =
    orderedSecTimers.length > 1
      ? orderedSecTimers.reduce((sum, st) => sum + st.durationMinutes, 0)
      : testNode.durationMinutes ?? 60;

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
    durationMinutes: computedDuration,
    positiveMarks,
    negativeMarks,
    questionCount: testStage === 'mains_qcab' ? rawMainsPrompts.length : rawQuestions.length,
    isFreeSample: testNode.isFree !== false,
    ...(typeof testNode.singlePriceINR === 'number' && testNode.singlePriceINR > 0
      ? { singlePriceINR: Math.round(testNode.singlePriceINR) }
      : {}),
    isPublished: testNode.isPublished !== false,
    ...(extendedMeta.unlockDate ? { unlockDate: extendedMeta.unlockDate } : {}),
    ...(extendedMeta.difficulty ? { difficulty: extendedMeta.difficulty } : {}),
    ...(extendedMeta.badgeText ? { badgeText: extendedMeta.badgeText } : {}),
    allowSectionSwitching: !hasMultiSectionLock,
    ...(hasMultiSectionLock ? { sectionLockOneWay: true } : {}),
    ...(orderedSecTimers.length > 1 ? { sectionalTimers: orderedSecTimers } : {}),
    expectedCutoff: Math.round(maxScore * 0.52 * 100) / 100,
    benchmarkAvgScore: Math.round(maxScore * 0.46 * 100) / 100,
    benchmarkTopperScore: Math.round(maxScore * 0.78 * 100) / 100,
  };

  const questions: TestQuestion[] = rawQuestions.map((q, idx) => {
    const safeOpts = Array.isArray(q.options) ? q.options : [];
    const normalizedOptions: [string, string, string, string] = [
      String(safeOpts[0] ?? ''),
      String(safeOpts[1] ?? ''),
      String(safeOpts[2] ?? ''),
      String(safeOpts[3] ?? ''),
    ];
    const safeOrder =
      typeof q.questionOrder === 'number' && q.questionOrder > 0 ? q.questionOrder : idx + 1;
    const safePassageId = typeof q.passageId === 'string' && q.passageId.trim() ? q.passageId.trim() : '';
    const safeTableData = typeof q.tableData === 'string' && q.tableData.trim() ? q.tableData.trim() : '';
    const safeImageUrl = typeof q.imageUrl === 'string' && q.imageUrl.trim() ? q.imageUrl.trim() : '';
    const safePromptAlt = typeof q.promptAltLang === 'string' && q.promptAltLang.trim() ? q.promptAltLang.trim() : '';
    return {
      id: q.id || `${testNode.id}_q_${safeOrder}`,
      testId: testNode.id,
      examId: examNodeId,
      subjectId: categoryNode?.id || '',
      topic: q.topic || testNode.sectionTag || 'General Studies',
      ...(q.sectionName ? { sectionName: q.sectionName } : {}),
      ...(typeof q.sectionOrder === 'number' && q.sectionOrder > 0 ? { sectionOrder: q.sectionOrder } : {}),
      ...(typeof q.sectionDurationMins === 'number' && q.sectionDurationMins > 0
        ? { sectionDurationMins: q.sectionDurationMins }
        : {}),
      ...(q.sectionLockOneWay ? { sectionLockOneWay: true } : {}),
      ...(safePassageId ? { passageId: safePassageId } : {}),
      ...(safeTableData ? { tableData: safeTableData } : {}),
      ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
      ...(safePromptAlt ? { promptAltLang: safePromptAlt } : {}),
      ...(Array.isArray(q.optionsAlt) && q.optionsAlt.some((o) => String(o ?? '').trim())
        ? {
            optionsAlt: [
              String(q.optionsAlt[0] ?? ''),
              String(q.optionsAlt[1] ?? ''),
              String(q.optionsAlt[2] ?? ''),
              String(q.optionsAlt[3] ?? ''),
            ] as [string, string, string, string],
          }
        : {}),
      ...(q.difficulty
        ? {
            difficulty: (q.difficulty === 'easy'
              ? 1
              : q.difficulty === 'hard'
              ? 3
              : 2) as 1 | 2 | 3,
          }
        : {}),
      questionType: q.questionType || 'single_mcq',
      statements: Array.isArray(q.statements) ? q.statements : undefined,
      prompt: String(q.prompt ?? ''),
      options: normalizedOptions,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      shortcutTip: q.shortcutTip,
      pyqTag: q.pyqTag,
      questionOrder: safeOrder,
      orderIndex: safeOrder,
      isFreeSample: mockTest.isFreeSample,
      isPublished: true,
    };
  });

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

    // LEVEL 2A: BANKING DOMAIN -> SBI / IBPS -> CLERK / CBO / OFFICER -> SECTIONS -> FREE / PAID TESTS
    {
      id: 'exam_banking',
      nodeType: 'exam',
      parentId: UPSC_BOARD_ID,
      title: 'Banking',
      shortCode: 'BANKING',
      description: 'SBI & IBPS Clerk, PO & CBO Prelims and Mains CBT Mock Tests.',
      defaultMarking: { positive: 1, negative: 0.25 },
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'subexam_sbi',
      nodeType: 'sub_exam',
      parentId: 'exam_banking',
      title: 'SBI',
      shortCode: 'SBI',
      description: 'State Bank of India Recruitment Exams — Clerk, CBO & PO.',
      defaultMarking: { positive: 1, negative: 0.25 },
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'subexam_sbi_clerk',
      nodeType: 'sub_exam',
      parentId: 'subexam_sbi',
      title: 'Clerk',
      shortCode: 'SBI CLERK',
      description: 'SBI Junior Associate (Customer Support & Sales) Prelims & Mains.',
      defaultMarking: { positive: 1, negative: 0.25 },
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'cat_sbi_clerk_sectional',
      nodeType: 'category',
      parentId: 'subexam_sbi_clerk',
      title: 'Sectional Test',
      categoryType: 'sectional',
      description: 'Timed Numerical Ability, Reasoning & English sectional drills.',
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'cat_sbi_clerk_full',
      nodeType: 'category',
      parentId: 'subexam_sbi_clerk',
      title: 'Full Length',
      categoryType: 'full',
      description: 'Complete 60-minute SBI Clerk Prelims CBT simulation mocks.',
      isPublished: true,
      sortOrder: 2,
    },
    {
      id: 'test_sbi_clerk_sec_quant_free',
      nodeType: 'test',
      parentId: 'cat_sbi_clerk_sectional',
      title: 'SBI Clerk Quantitative Aptitude — Speed Drill 01',
      description: 'Free simplification, number series, and DI sectional drill.',
      sectionTag: 'Numerical Ability',
      durationMinutes: 20,
      totalMarks: 5,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: true,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'sbi_cq_1',
          topic: 'Simplification',
          questionType: 'single_mcq',
          prompt: 'What value should come in place of (?) in: 35% of 400 + √256 = ? + 48',
          options: ['108', '112', '104', '116'],
          correctIndex: 0,
          explanation: '35% of 400 = 140; √256 = 16; 140 + 16 - 48 = 108.',
        },
        {
          id: 'sbi_cq_2',
          topic: 'Number Series',
          questionType: 'single_mcq',
          prompt: 'Find the missing number in the series: 14, 21, 35, 63, 119, ?',
          options: ['221', '231', '217', '245'],
          correctIndex: 1,
          explanation: 'Differences double each step: +7, +14, +28, +56, +112 => 119 + 112 = 231.',
        },
        {
          id: 'sbi_cq_3',
          topic: 'Arithmetic',
          questionType: 'single_mcq',
          prompt:
            'A train 180 m long crosses a platform 220 m long in 20 seconds. What is its speed in km/h?',
          options: ['64 km/h', '72 km/h', '80 km/h', '54 km/h'],
          correctIndex: 1,
          explanation: 'Total distance = 400 m; speed = 400/20 = 20 m/s = 20 × 18/5 = 72 km/h.',
        },
        {
          id: 'sbi_cq_4',
          topic: 'Percentage',
          questionType: 'single_mcq',
          prompt:
            'If the price of sugar increases by 25%, by what percent should a household cut consumption to keep expenditure constant?',
          options: ['20%', '25%', '15%', '16.67%'],
          correctIndex: 0,
          explanation: 'Reduction = (25 / 125) × 100 = 20%.',
        },
        {
          id: 'sbi_cq_5',
          topic: 'Simple Interest',
          questionType: 'single_mcq',
          prompt:
            'Find the simple interest earned on ₹8,000 at 7.5% per annum for 4 years.',
          options: ['₹2,200', '₹2,400', '₹2,600', '₹2,800'],
          correctIndex: 1,
          explanation: 'SI = (8000 × 7.5 × 4) / 100 = ₹2,400.',
        },
      ],
    },
    {
      id: 'test_sbi_clerk_sec_reas_paid',
      nodeType: 'test',
      parentId: 'cat_sbi_clerk_sectional',
      title: 'SBI Clerk Reasoning Ability — Puzzles & Syllogism Pro 01',
      description: 'Paid sectional mock with box puzzles, inequalities, and blood relations.',
      sectionTag: 'Reasoning Ability',
      durationMinutes: 20,
      totalMarks: 4,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: false,
      isPublished: true,
      sortOrder: 2,
      questions: [
        {
          id: 'sbi_cr_1',
          topic: 'Inequality',
          questionType: 'single_mcq',
          prompt: 'Statements: P > Q ≥ R = S < T. Which of the following conclusions is definitely true?',
          options: ['P > S', 'Q < T', 'R > T', 'P = S'],
          correctIndex: 0,
          explanation: 'Since P > Q ≥ R = S, it definitely follows that P > S.',
        },
        {
          id: 'sbi_cr_2',
          topic: 'Syllogism',
          questionType: 'single_mcq',
          prompt:
            'Statements: All banks are vaults. Some vaults are lockers. Conclusion I: Some banks are lockers. Conclusion II: All vaults are banks.',
          options: [
            'Only I follows',
            'Only II follows',
            'Both I and II follow',
            'Neither I nor II follows',
          ],
          correctIndex: 3,
          explanation: 'Neither conclusion can be derived with certainty from the two statements.',
        },
        {
          id: 'sbi_cr_3',
          topic: 'Coding-Decoding',
          questionType: 'single_mcq',
          prompt: 'In a certain code, VAULT is written as WBVBU? Wait: V(+1)W, A(+1)B, U(+1)V, L(+1)M, T(+1)U. How is CLERK written?',
          options: ['DMFSL', 'DMFSJ', 'DKFSL', 'EMFSL'],
          correctIndex: 0,
          explanation: 'Each letter shifts +1 forward: C→D, L→M, E→F, R→S, K→L => DMFSL.',
        },
        {
          id: 'sbi_cr_4',
          topic: 'Direction Sense',
          questionType: 'single_mcq',
          prompt:
            'Riya walks 6 km East, turns right and walks 8 km. How far is she from her starting point?',
          options: ['14 km', '10 km', '12 km', '8 km'],
          correctIndex: 1,
          explanation: 'By Pythagoras theorem, √(6² + 8²) = √100 = 10 km.',
        },
      ],
    },
    {
      id: 'test_sbi_clerk_full_free',
      nodeType: 'test',
      parentId: 'cat_sbi_clerk_full',
      title: 'SBI Clerk Prelims — Free Diagnostic Full Mock 01',
      description: 'Free full-length diagnostic paper across English, Quant & Reasoning.',
      sectionTag: 'Full Prelims',
      durationMinutes: 60,
      totalMarks: 4,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: true,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'sbi_cf_1',
          topic: 'English',
          questionType: 'single_mcq',
          prompt: 'Choose the most appropriate synonym of the word "PRUDENT".',
          options: ['Careless', 'Wise', 'Hasty', 'Boastful'],
          correctIndex: 1,
          explanation: 'Prudent means acting with care and thought for the future (wise/sensible).',
        },
        {
          id: 'sbi_cf_2',
          topic: 'Numerical Ability',
          questionType: 'single_mcq',
          prompt: 'What is the average of the first five prime numbers?',
          options: ['5.2', '5.6', '5.8', '6.0'],
          correctIndex: 1,
          explanation: 'First 5 primes: 2 + 3 + 5 + 7 + 11 = 28; 28 / 5 = 5.6.',
        },
        {
          id: 'sbi_cf_3',
          topic: 'Reasoning',
          questionType: 'single_mcq',
          prompt: 'Find the odd one out: 27, 64, 125, 144, 216',
          options: ['27', '64', '144', '216'],
          correctIndex: 2,
          explanation: '27 (3³), 64 (4³), 125 (5³), 216 (6³) are perfect cubes; 144 is 12².',
        },
        {
          id: 'sbi_cf_4',
          topic: 'Quantitative Aptitude',
          questionType: 'single_mcq',
          prompt: 'A shopkeeper sells an article at ₹920 at a 15% profit. Find its cost price.',
          options: ['₹780', '₹800', '₹820', '₹840'],
          correctIndex: 1,
          explanation: 'CP = 920 / 1.15 = ₹800.',
        },
      ],
    },
    {
      id: 'test_sbi_clerk_full_paid',
      nodeType: 'test',
      parentId: 'cat_sbi_clerk_full',
      title: 'SBI Clerk Prelims 2026 — Ranker Grand Mock 02',
      description: 'Pro pass full-length exam mock aligned with the latest SBI Clerk shift pattern.',
      sectionTag: 'Full Prelims',
      durationMinutes: 60,
      totalMarks: 4,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: false,
      isPublished: true,
      sortOrder: 2,
      questions: [
        {
          id: 'sbi_cf2_1',
          topic: 'Numerical Ability',
          questionType: 'single_mcq',
          prompt: 'If x + 1/x = 5, find the value of x² + 1/x².',
          options: ['21', '23', '25', '27'],
          correctIndex: 1,
          explanation: 'x² + 1/x² = 5² - 2 = 23.',
        },
        {
          id: 'sbi_cf2_2',
          topic: 'English',
          questionType: 'single_mcq',
          prompt: 'Identify the grammatically correct sentence:',
          options: [
            'Neither the manager nor the clerks was present.',
            'Neither the manager nor the clerks were present.',
            'Neither the manager or the clerks were present.',
            'Neither the manager nor the clerks is present.',
          ],
          correctIndex: 1,
          explanation: 'With "neither...nor", the verb agrees with the nearer subject ("clerks", plural => "were").',
        },
        {
          id: 'sbi_cf2_3',
          topic: 'Reasoning',
          questionType: 'single_mcq',
          prompt: 'How many meaningful English words can be formed using A, E, R, T once each?',
          options: ['One', 'Two', 'Three', 'Four'],
          correctIndex: 2,
          explanation: 'RATE, TEAR, TARE (3 standard words).',
        },
        {
          id: 'sbi_cf2_4',
          topic: 'Quantitative Aptitude',
          questionType: 'single_mcq',
          prompt: 'Pipe A fills a tank in 12 hours and Pipe B in 18 hours. Together they fill it in:',
          options: ['7.2 hours', '6.5 hours', '8.0 hours', '7.5 hours'],
          correctIndex: 0,
          explanation: '(12 × 18) / (12 + 18) = 216 / 30 = 7.2 hours.',
        },
      ],
    },
    {
      id: 'subexam_sbi_cbo',
      nodeType: 'sub_exam',
      parentId: 'subexam_sbi',
      title: 'CBO',
      shortCode: 'SBI CBO',
      description: 'SBI Circle Based Officer — Banking Knowledge, Economy & Computer Aptitude.',
      defaultMarking: { positive: 1, negative: 0 },
      isPublished: true,
      sortOrder: 2,
    },
    {
      id: 'cat_sbi_cbo_full',
      nodeType: 'category',
      parentId: 'subexam_sbi_cbo',
      title: 'Full Length',
      categoryType: 'full',
      description: 'SBI CBO Objective Mock Papers with Banking & Economic Awareness.',
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'test_sbi_cbo_full_paid',
      nodeType: 'test',
      parentId: 'cat_sbi_cbo_full',
      title: 'SBI CBO — Banking Knowledge & Economy Mock 01',
      description: 'Core banking regulations, RBI circulars, and priority sector lending mock.',
      sectionTag: 'Banking Knowledge',
      durationMinutes: 45,
      totalMarks: 3,
      marksPerCorrect: 1,
      negativeMarks: 0,
      isFree: false,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'sbi_cbo_1',
          topic: 'Banking Awareness',
          questionType: 'single_mcq',
          prompt: 'What is the overall Priority Sector Lending (PSL) target for domestic scheduled commercial banks in India?',
          options: ['32% of ANBC', '40% of ANBC', '45% of ANBC', '50% of ANBC'],
          correctIndex: 1,
          explanation: 'Domestic commercial banks have an overall PSL target of 40% of ANBC or CEOBE, whichever is higher.',
        },
        {
          id: 'sbi_cbo_2',
          topic: 'Banking Regulation',
          questionType: 'single_mcq',
          prompt: 'Which Act governs the functioning and licensing of commercial banks in India?',
          options: [
            'Negotiable Instruments Act, 1881',
            'Banking Regulation Act, 1949',
            'SARFAESI Act, 2002',
            'Companies Act, 2013',
          ],
          correctIndex: 1,
          explanation: 'The Banking Regulation Act, 1949 regulates all banking firms in India alongside the RBI Act, 1934.',
        },
        {
          id: 'sbi_cbo_3',
          topic: 'Monetary Policy',
          questionType: 'single_mcq',
          prompt: 'Standing Deposit Facility (SDF) introduced by the RBI serves as the:',
          options: [
            'Ceiling of the LAF corridor without collateral',
            'Floor of the LAF corridor without collateral',
            'Long-term repo facility for NBFCs',
            'Emergency forex swap window',
          ],
          correctIndex: 1,
          explanation: 'SDF acts as the floor of the Liquidity Adjustment Facility (LAF) corridor and requires no collateral from the RBI.',
        },
      ],
    },
    {
      id: 'subexam_sbi_po',
      nodeType: 'sub_exam',
      parentId: 'subexam_sbi',
      title: 'Officer',
      shortCode: 'SBI PO',
      description: 'SBI Probationary Officer (PO) Prelims & Mains Mock Tests.',
      defaultMarking: { positive: 1, negative: 0.25 },
      isPublished: true,
      sortOrder: 3,
    },
    {
      id: 'cat_sbi_po_full',
      nodeType: 'category',
      parentId: 'subexam_sbi_po',
      title: 'Full Length',
      categoryType: 'full',
      description: 'High-difficulty SBI PO Prelims & Mains Officer-level mocks.',
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'test_sbi_po_full_paid',
      nodeType: 'test',
      parentId: 'cat_sbi_po_full',
      title: 'SBI PO Prelims — Officer Ranker Mock 01',
      description: 'Officer-level Quant DI, seating arrangements, and critical reading mock.',
      sectionTag: 'Full Prelims',
      durationMinutes: 60,
      totalMarks: 3,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: false,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'sbi_po_1',
          topic: 'Data Sufficiency',
          questionType: 'single_mcq',
          prompt: 'A boat covers 36 km downstream in 3 hours and 24 km upstream in 4 hours. Find the speed of the stream.',
          options: ['2 km/h', '3 km/h', '4 km/h', '1.5 km/h'],
          correctIndex: 1,
          explanation: 'Downstream = 12 km/h, Upstream = 6 km/h. Stream = (12 - 6)/2 = 3 km/h.',
        },
        {
          id: 'sbi_po_2',
          topic: 'Probability',
          questionType: 'single_mcq',
          prompt: 'Two fair dice are rolled simultaneously. What is the probability of getting a sum of 9?',
          options: ['1/6', '1/9', '1/12', '5/36'],
          correctIndex: 1,
          explanation: 'Favorable pairs: (3,6),(4,5),(5,4),(6,3) = 4 out of 36 => 4/36 = 1/9.',
        },
        {
          id: 'sbi_po_3',
          topic: 'Logical Reasoning',
          questionType: 'single_mcq',
          prompt: 'In a row of 40 students, Amit is 14th from the left. What is his rank from the right?',
          options: ['26th', '27th', '28th', '25th'],
          correctIndex: 1,
          explanation: '40 - 14 + 1 = 27th from the right.',
        },
      ],
    },
    {
      id: 'subexam_ibps',
      nodeType: 'sub_exam',
      parentId: 'exam_banking',
      title: 'IBPS',
      shortCode: 'IBPS',
      description: 'Institute of Banking Personnel Selection — Clerk & PO Test Series.',
      defaultMarking: { positive: 1, negative: 0.25 },
      isPublished: true,
      sortOrder: 2,
    },
    {
      id: 'subexam_ibps_clerk',
      nodeType: 'sub_exam',
      parentId: 'subexam_ibps',
      title: 'Clerk',
      shortCode: 'IBPS CLERK',
      description: 'IBPS Clerk (CSA) Prelims & Mains Mock Tests.',
      defaultMarking: { positive: 1, negative: 0.25 },
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'cat_ibps_clerk_sectional',
      nodeType: 'category',
      parentId: 'subexam_ibps_clerk',
      title: 'Sectional Test',
      categoryType: 'sectional',
      description: 'Targeted IBPS Clerk sectional speed drills.',
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'cat_ibps_clerk_full',
      nodeType: 'category',
      parentId: 'subexam_ibps_clerk',
      title: 'Full Length',
      categoryType: 'full',
      description: 'Full-length IBPS Clerk Prelims CBT papers.',
      isPublished: true,
      sortOrder: 2,
    },
    {
      id: 'test_ibps_clerk_sec_free',
      nodeType: 'test',
      parentId: 'cat_ibps_clerk_sectional',
      title: 'IBPS Clerk Quant — Free Speed Drill 01',
      description: 'Free 20-minute arithmetic and quadratic equation drill.',
      sectionTag: 'Quantitative Aptitude',
      durationMinutes: 20,
      totalMarks: 3,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: true,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'ibps_cq_1',
          topic: 'Quadratic',
          questionType: 'single_mcq',
          prompt: 'Solve x² - 9x + 20 = 0. Which roots satisfy this equation?',
          options: ['4, 5', '3, 6', '2, 10', '-4, -5'],
          correctIndex: 0,
          explanation: '(x - 4)(x - 5) = 0 => x = 4, 5.',
        },
        {
          id: 'ibps_cq_2',
          topic: 'Ratio',
          questionType: 'single_mcq',
          prompt: 'If A:B = 3:4 and B:C = 8:9, find A:C.',
          options: ['1:2', '2:3', '3:4', '4:5'],
          correctIndex: 1,
          explanation: 'A/C = (3/4) × (8/9) = 2/3.',
        },
        {
          id: 'ibps_cq_3',
          topic: 'Compound Interest',
          questionType: 'single_mcq',
          prompt: 'Find the compound interest on ₹10,000 at 10% p.a. compounded annually for 2 years.',
          options: ['₹2,000', '₹2,100', '₹2,200', '₹2,050'],
          correctIndex: 1,
          explanation: '10,000 × (1.1)² - 10,000 = 12,100 - 10,000 = ₹2,100.',
        },
      ],
    },
    {
      id: 'test_ibps_clerk_full_paid',
      nodeType: 'test',
      parentId: 'cat_ibps_clerk_full',
      title: 'IBPS Clerk Prelims 2026 — Full Mock 01',
      description: 'Complete 60-minute IBPS Clerk Prelims CBT test series paper.',
      sectionTag: 'Full Prelims',
      durationMinutes: 60,
      totalMarks: 3,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: false,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'ibps_cf_1',
          topic: 'English',
          questionType: 'single_mcq',
          prompt: 'Choose the antonym of "MITIGATE".',
          options: ['Alleviate', 'Aggravate', 'Soothe', 'Pacify'],
          correctIndex: 1,
          explanation: 'Mitigate means to make less severe; aggravate means to make worse.',
        },
        {
          id: 'ibps_cf_2',
          topic: 'Quant',
          questionType: 'single_mcq',
          prompt: 'If 18 men finish a task in 10 days, how many days will 12 men take?',
          options: ['12 days', '15 days', '14 days', '16 days'],
          correctIndex: 1,
          explanation: '(18 × 10) / 12 = 15 days.',
        },
        {
          id: 'ibps_cf_3',
          topic: 'Reasoning',
          questionType: 'single_mcq',
          prompt: 'Pointing to a photograph, Ravi says "He is the only son of my father’s father." How is the man related to Ravi?',
          options: ['Uncle', 'Father', 'Brother', 'Grandfather'],
          correctIndex: 1,
          explanation: 'Only son of Ravi’s paternal grandfather is Ravi’s father.',
        },
      ],
    },
    {
      id: 'subexam_ibps_po',
      nodeType: 'sub_exam',
      parentId: 'subexam_ibps',
      title: 'Officer',
      shortCode: 'IBPS PO',
      description: 'IBPS Probationary Officer / Management Trainee Mock Series.',
      defaultMarking: { positive: 1, negative: 0.25 },
      isPublished: true,
      sortOrder: 2,
    },
    {
      id: 'cat_ibps_po_full',
      nodeType: 'category',
      parentId: 'subexam_ibps_po',
      title: 'Full Length',
      categoryType: 'full',
      description: 'IBPS PO Prelims & Mains Officer Pattern Mocks.',
      isPublished: true,
      sortOrder: 1,
    },
    {
      id: 'test_ibps_po_full_paid',
      nodeType: 'test',
      parentId: 'cat_ibps_po_full',
      title: 'IBPS PO Prelims — Officer Full Mock 01',
      description: 'Latest IBPS PO pattern full mock with analytical puzzles & DI.',
      sectionTag: 'Full Prelims',
      durationMinutes: 60,
      totalMarks: 3,
      marksPerCorrect: 1,
      negativeMarks: 0.25,
      isFree: false,
      isPublished: true,
      sortOrder: 1,
      questions: [
        {
          id: 'ibps_po_1',
          topic: 'Mixture',
          questionType: 'single_mcq',
          prompt: 'A 40 L mixture has milk and water in the ratio 3:1. How much water must be added to make it 2:1?',
          options: ['4 L', '5 L', '6 L', '8 L'],
          correctIndex: 1,
          explanation: 'Milk = 30 L, Water = 10 L. For 2:1, water must be 15 L => add 5 L.',
        },
        {
          id: 'ibps_po_2',
          topic: 'Partnership',
          questionType: 'single_mcq',
          prompt: 'A and B invest ₹24,000 and ₹36,000 respectively for a year. What is A’s share out of ₹15,000 profit?',
          options: ['₹5,000', '₹6,000', '₹7,500', '₹9,000'],
          correctIndex: 1,
          explanation: 'Ratio = 2:3; A’s share = (2/5) × 15,000 = ₹6,000.',
        },
        {
          id: 'ibps_po_3',
          topic: 'English',
          questionType: 'single_mcq',
          prompt: 'Fill in the blank: The committee decided to ______ the new policy from next quarter.',
          options: ['implement', 'implicate', 'implore', 'imply'],
          correctIndex: 0,
          explanation: 'Implement means put a decision or plan into effect.',
        },
      ],
    },

    // LEVEL 2B: UPSC DOMAIN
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
      sortOrder: 2,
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

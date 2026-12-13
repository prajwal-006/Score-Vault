import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  ACTIVE_RECALL_ROOT_ID,
  DEFAULT_ACTIVE_RECALL_TREE,
  SEED_ACTIVE_RECALL_GAMES,
} from '../data/seedActiveRecall';
import type {
  ActiveRecallDifficulty,
  ActiveRecallGame,
  ActiveRecallGameType,
  ActiveRecallNodeType,
  ActiveRecallPayload,
  ActiveRecallPlayRecord,
  ActiveRecallTreeNode,
  CrosswordEntry,
  CrosswordPayload,
} from '../types/platform';
import { auth, db, getAppCheckTokenHeader, handleFirestoreError, OperationType } from './firebase';

export const ACTIVE_RECALL_COLLECTION = 'upscTree';
export const ACTIVE_RECALL_PARENT_ID = 'active_recall_vault';
export const ACTIVE_RECALL_SECTION_TAG = 'ACTIVE_RECALL';
export const ACTIVE_RECALL_NODE_SECTION_TAG = 'ACTIVE_RECALL_NODE';
export { ACTIVE_RECALL_ROOT_ID, DEFAULT_ACTIVE_RECALL_TREE };

interface ActiveRecallCarrierMeta {
  kind?: string;
  examId?: string;
  examTitle?: string;
  nodeId?: string;
  nodePathLabel?: string;
  subject?: string;
  notesSummary?: string[];
  gameType?: ActiveRecallGameType;
  difficulty?: ActiveRecallDifficulty;
  arPublished?: boolean;
  createdByBot?: boolean;
  botPrompt?: string;
  payloadJson?: string;
}

function inferDefaultNodeIdForLegacyGame(examId: string, subject: string): string {
  const e = (examId || '').toLowerCase();
  const s = (subject || '').toLowerCase();
  if (e.includes('bank') || e.includes('sbi') || e.includes('ibps')) {
    if (s.includes('quant')) return 'ar_sec_ibps_quant';
    if (s.includes('reason')) return 'ar_sec_sbi_reasoning';
    return 'ar_sec_sbi_awareness';
  }
  if (e.includes('ssc')) {
    if (s.includes('static') || s.includes('culture')) return 'ar_sec_ssc_static';
    return 'ar_sec_ssc_science';
  }
  if (e.includes('state') || e.includes('capf')) {
    return 'ar_sec_state_gov';
  }
  if (s.includes('hist')) return 'ar_sec_upsc_history';
  if (s.includes('econ') || s.includes('env')) return 'ar_sec_upsc_econ_env';
  return 'ar_sec_upsc_polity';
}

function decodeActiveRecallDoc(
  docId: string,
  data: Record<string, unknown>
): ActiveRecallGame | null {
  if (
    data.parentId !== ACTIVE_RECALL_PARENT_ID &&
    data.sectionTag !== ACTIVE_RECALL_SECTION_TAG
  ) {
    return null;
  }

  const prompts = Array.isArray(data.mainsPrompts) ? data.mainsPrompts : [];
  const meta = (
    prompts[0] && typeof prompts[0] === 'object' ? prompts[0] : {}
  ) as ActiveRecallCarrierMeta;

  const payloadJson =
    typeof meta.payloadJson === 'string'
      ? meta.payloadJson
      : typeof data.payloadJson === 'string'
        ? data.payloadJson
        : '';

  if (!payloadJson) return null;

  const gameType: ActiveRecallGameType =
    meta.gameType === 'crossword' ||
    meta.gameType === 'puzzle' ||
    meta.gameType === 'match_pairs' ||
    meta.gameType === 'flashcards' ||
    meta.gameType === 'cloze'
      ? meta.gameType
      : 'flashcards';

  const difficulty: ActiveRecallDifficulty =
    meta.difficulty === 'foundation' ||
    meta.difficulty === 'moderate' ||
    meta.difficulty === 'advanced'
      ? meta.difficulty
      : 'moderate';

  const examId = typeof meta.examId === 'string' ? meta.examId : 'upsc';
  const subject = typeof meta.subject === 'string' ? meta.subject : 'General Studies';
  const nodeId =
    typeof meta.nodeId === 'string' && meta.nodeId.trim()
      ? meta.nodeId.trim()
      : inferDefaultNodeIdForLegacyGame(examId, subject);

  return {
    id: docId,
    examId,
    examTitle: typeof meta.examTitle === 'string' ? meta.examTitle : 'UPSC CSE',
    nodeId,
    nodePathLabel: typeof meta.nodePathLabel === 'string' ? meta.nodePathLabel : '',
    subject,
    title: typeof data.title === 'string' ? data.title : 'Active Recall Game',
    description: typeof data.description === 'string' ? data.description : '',
    notesSummary: Array.isArray(meta.notesSummary)
      ? meta.notesSummary.map((n) => String(n || '').trim()).filter(Boolean).slice(0, 12)
      : [],
    gameType,
    difficulty,
    estimatedMinutes:
      typeof data.durationMinutes === 'number' && Number.isFinite(data.durationMinutes)
        ? data.durationMinutes
        : 5,
    isPublished:
      typeof meta.arPublished === 'boolean'
        ? meta.arPublished
        : data.isPublished !== false,
    sortOrder:
      typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
        ? data.sortOrder
        : 1,
    createdByBot: Boolean(meta.createdByBot),
    botPrompt: typeof meta.botPrompt === 'string' ? meta.botPrompt : '',
    payloadJson,
    createdAt: data.createdAt as ActiveRecallGame['createdAt'],
    updatedAt: data.updatedAt as ActiveRecallGame['updatedAt'],
  };
}

function buildActiveRecallUpscPayload(
  game: Omit<ActiveRecallGame, 'createdAt' | 'updatedAt'>,
  cleanId: string,
  payloadStr: string,
  existingCreatedAt?: unknown
): Record<string, unknown> {
  const rawTitle = (game.title || '').trim().slice(0, 140);
  const safeTitle = rawTitle.length >= 2 ? rawTitle : 'Active Recall Game';
  const shortCode =
    (game.examId || 'AR')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .toUpperCase()
      .slice(0, 24) || 'AR';

  const cleanNotes = Array.isArray(game.notesSummary)
    ? game.notesSummary.map((n) => String(n || '').trim().slice(0, 240)).filter(Boolean).slice(0, 10)
    : [];

  return {
    id: cleanId,
    nodeType: 'category',
    parentId: ACTIVE_RECALL_PARENT_ID,
    title: safeTitle,
    shortCode,
    description: (game.description || '').trim().slice(0, 400),
    sectionTag: ACTIVE_RECALL_SECTION_TAG,
    durationMinutes: Math.max(
      1,
      Math.min(360, Math.round(Number(game.estimatedMinutes) || 5))
    ),
    isPublished: true,
    sortOrder: Math.max(0, Math.min(10000, Math.round(Number(game.sortOrder) || 1))),
    mainsPrompts: [
      {
        kind: 'active_recall_v1',
        examId: game.examId.trim().slice(0, 128),
        examTitle: game.examTitle.trim().slice(0, 100),
        ...(game.nodeId?.trim() ? { nodeId: game.nodeId.trim().slice(0, 128) } : {}),
        ...(game.nodePathLabel?.trim()
          ? { nodePathLabel: game.nodePathLabel.trim().slice(0, 220) }
          : {}),
        subject: game.subject.trim().slice(0, 80),
        ...(cleanNotes.length > 0 ? { notesSummary: cleanNotes } : {}),
        gameType: game.gameType,
        difficulty: game.difficulty,
        arPublished: Boolean(game.isPublished),
        createdByBot: Boolean(game.createdByBot),
        botPrompt: (game.botPrompt || '').trim().slice(0, 500),
        payloadJson: payloadStr,
      },
    ],
    createdAt: existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

// ============================================================================
// Multi-Level Active Recall Tree (Exams -> Sub-Exams -> Sections/Topics)
// Stored in `upscTree` with sectionTag = 'ACTIVE_RECALL_NODE'
// ============================================================================
function decodeActiveRecallTreeNode(
  docId: string,
  data: Record<string, unknown>
): ActiveRecallTreeNode | null {
  if (data.sectionTag !== ACTIVE_RECALL_NODE_SECTION_TAG) return null;
  const rawType = String(data.nodeType || 'exam');
  const nodeType: ActiveRecallNodeType =
    rawType === 'category'
      ? 'section'
      : rawType === 'sub_exam'
        ? 'sub_exam'
        : 'exam';

  const prompts = Array.isArray(data.mainsPrompts) ? data.mainsPrompts : [];
  const meta = (prompts[0] && typeof prompts[0] === 'object' ? prompts[0] : {}) as {
    arNodePublished?: boolean;
  };

  return {
    id: docId,
    parentId: typeof data.parentId === 'string' && data.parentId.trim()
      ? data.parentId.trim()
      : ACTIVE_RECALL_ROOT_ID,
    nodeType,
    title: typeof data.title === 'string' ? data.title : 'Untitled Level',
    shortCode: typeof data.shortCode === 'string' ? data.shortCode : '',
    description: typeof data.description === 'string' ? data.description : '',
    isPublished:
      typeof meta.arNodePublished === 'boolean'
        ? meta.arNodePublished
        : data.isPublished !== false,
    sortOrder:
      typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
        ? data.sortOrder
        : 1,
    createdAt: data.createdAt as ActiveRecallTreeNode['createdAt'],
    updatedAt: data.updatedAt as ActiveRecallTreeNode['updatedAt'],
  };
}

export function makeActiveRecallNodeId(prefix: string, label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 38);
  const rand = Math.random().toString(36).slice(2, 6);
  return `ar_${prefix}_${slug || 'item'}_${rand}`;
}

export function subscribeToActiveRecallTree(
  includeDrafts: boolean,
  onData: (nodes: ActiveRecallTreeNode[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, ACTIVE_RECALL_COLLECTION),
    where('sectionTag', '==', ACTIVE_RECALL_NODE_SECTION_TAG),
    limit(350)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => decodeActiveRecallTreeNode(d.id, d.data() as Record<string, unknown>))
        .filter((n): n is ActiveRecallTreeNode => Boolean(n))
        .filter((n) => includeDrafts || n.isPublished)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `${ACTIVE_RECALL_COLLECTION}?sectionTag=${ACTIVE_RECALL_NODE_SECTION_TAG}`
        );
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function saveActiveRecallTreeNode(input: {
  id?: string;
  parentId: string;
  nodeType: ActiveRecallNodeType;
  title: string;
  shortCode?: string;
  description?: string;
  isPublished?: boolean;
  sortOrder?: number;
}): Promise<string> {
  const safeTitle = (input.title || '').trim().slice(0, 120);
  if (safeTitle.length < 2) {
    throw new Error('Title must be at least 2 characters.');
  }

  const cleanId = input.id?.trim()
    ? input.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
    : makeActiveRecallNodeId(input.nodeType === 'section' ? 'sec' : input.nodeType, safeTitle);

  const firestoreNodeType: 'exam' | 'sub_exam' | 'category' =
    input.nodeType === 'section'
      ? 'category'
      : input.nodeType === 'sub_exam'
        ? 'sub_exam'
        : 'exam';

  const parentId = (input.parentId || ACTIVE_RECALL_ROOT_ID)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);

  const ref = doc(db, ACTIVE_RECALL_COLLECTION, cleanId);
  try {
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? existingSnap.data() : null;
    const lockedNodeType = existingData?.nodeType || firestoreNodeType;

    await setDoc(ref, {
      id: cleanId,
      nodeType: lockedNodeType,
      parentId,
      title: safeTitle,
      shortCode: (input.shortCode || safeTitle.slice(0, 8))
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .toUpperCase()
        .slice(0, 24),
      description: (input.description || '').trim().slice(0, 360),
      sectionTag: ACTIVE_RECALL_NODE_SECTION_TAG,
      isPublished: true,
      sortOrder: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 1))),
      mainsPrompts: [
        {
          kind: 'active_recall_node_v1',
          arNodePublished: input.isPublished !== false,
        },
      ],
      createdAt: existingData?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${ACTIVE_RECALL_COLLECTION}/${cleanId}`);
    return cleanId;
  }
}

export async function deleteActiveRecallTreeNodeCascade(
  nodeId: string,
  allNodes: ActiveRecallTreeNode[]
): Promise<number> {
  const cleanId = nodeId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!cleanId) return 0;

  const idsToDelete = new Set<string>([cleanId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const node of allNodes) {
      if (!idsToDelete.has(node.id) && idsToDelete.has(node.parentId)) {
        idsToDelete.add(node.id);
        expanded = true;
      }
    }
  }

  const list = Array.from(idsToDelete);
  try {
    const batch = writeBatch(db);
    list.forEach((id) => batch.delete(doc(db, ACTIVE_RECALL_COLLECTION, id)));
    await batch.commit();
    return list.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${ACTIVE_RECALL_COLLECTION}/${cleanId}`);
    return 0;
  }
}

export async function reorderActiveRecallTreeSiblings(orderedIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(orderedIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    uniqueIds.forEach((id, idx) => {
      batch.update(doc(db, ACTIVE_RECALL_COLLECTION, id), {
        sortOrder: idx + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ACTIVE_RECALL_COLLECTION);
  }
}

// ============================================================================
// Active Recall Games CRUD
// ============================================================================
export function parseActiveRecallPayload(
  game: Pick<ActiveRecallGame, 'payloadJson' | 'gameType'>
): ActiveRecallPayload | null {
  try {
    const parsed = JSON.parse(game.payloadJson) as ActiveRecallPayload;
    if (!parsed || typeof parsed !== 'object' || !('kind' in parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Deterministic client-side intersecting 2D crossword grid builder
 * so Admins editing words/clues visually always save a valid playable grid.
 */
export function buildClientCrosswordPayload(
  rawWords: Array<{ answer: string; clue: string; hint?: string }>,
  factNote?: string
): CrosswordPayload {
  const cleaned = rawWords
    .map((w) => ({
      answer: String(w.answer || '')
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 14),
      clue: String(w.clue || '').trim().slice(0, 240),
      hint: w.hint ? String(w.hint).trim().slice(0, 140) : undefined,
    }))
    .filter((w) => w.answer.length >= 2 && w.clue.length >= 3);

  const unique: typeof cleaned = [];
  const seenAns = new Set<string>();
  for (const item of cleaned) {
    if (!seenAns.has(item.answer)) {
      seenAns.add(item.answer);
      unique.push(item);
    }
  }

  unique.sort((a, b) => b.answer.length - a.answer.length);

  type Placed = {
    answer: string;
    clue: string;
    hint?: string;
    row: number;
    col: number;
    direction: 'across' | 'down';
  };

  const grid = new Map<string, string>();
  const placed: Placed[] = [];
  const keyOf = (r: number, c: number) => `${r},${c}`;

  const canPlace = (
    word: string,
    row: number,
    col: number,
    dir: 'across' | 'down',
    requireCross: boolean
  ): number => {
    const dr = dir === 'down' ? 1 : 0;
    const dc = dir === 'across' ? 1 : 0;
    if (grid.has(keyOf(row - dr, col - dc))) return -1;
    if (grid.has(keyOf(row + dr * word.length, col + dc * word.length))) return -1;

    let crosses = 0;
    for (let i = 0; i < word.length; i += 1) {
      const r = row + dr * i;
      const c = col + dc * i;
      const existing = grid.get(keyOf(r, c));
      if (existing) {
        if (existing !== word[i]) return -1;
        crosses += 1;
      } else {
        const perp1 = grid.get(keyOf(r + dc, c + dr));
        const perp2 = grid.get(keyOf(r - dc, c - dr));
        if (perp1 || perp2) return -1;
      }
    }
    if (requireCross && crosses === 0) return -1;
    return crosses;
  };

  const commitWord = (item: (typeof unique)[number], row: number, col: number, dir: 'across' | 'down') => {
    const dr = dir === 'down' ? 1 : 0;
    const dc = dir === 'across' ? 1 : 0;
    for (let i = 0; i < item.answer.length; i += 1) {
      grid.set(keyOf(row + dr * i, col + dc * i), item.answer[i]);
    }
    placed.push({ ...item, row, col, direction: dir });
  };

  if (unique.length > 0) {
    commitWord(unique[0], 0, 0, 'across');
  }

  for (let idx = 1; idx < unique.length; idx += 1) {
    const item = unique[idx];
    let best: { row: number; col: number; dir: 'across' | 'down'; score: number } | null = null;

    for (const p of placed) {
      const targetDir: 'across' | 'down' = p.direction === 'across' ? 'down' : 'across';
      for (let i = 0; i < item.answer.length; i += 1) {
        for (let j = 0; j < p.answer.length; j += 1) {
          if (item.answer[i] !== p.answer[j]) continue;
          const crossR = p.direction === 'down' ? p.row + j : p.row;
          const crossC = p.direction === 'across' ? p.col + j : p.col;
          const startR = targetDir === 'down' ? crossR - i : crossR;
          const startC = targetDir === 'across' ? crossC - i : crossC;
          const crosses = canPlace(item.answer, startR, startC, targetDir, true);
          if (crosses > 0 && (!best || crosses > best.score)) {
            best = { row: startR, col: startC, dir: targetDir, score: crosses };
          }
        }
      }
    }

    if (best) {
      commitWord(item, best.row, best.col, best.dir);
    } else {
      // Place cleanly below existing grid so no word is ever dropped
      let maxRow = 0;
      for (const k of grid.keys()) {
        const r = Number(k.split(',')[0]);
        if (r > maxRow) maxRow = r;
      }
      commitWord(item, maxRow + 2, 0, 'across');
    }
  }

  let minR = Infinity;
  let minC = Infinity;
  let maxR = -Infinity;
  let maxC = -Infinity;
  for (const k of grid.keys()) {
    const [r, c] = k.split(',').map(Number);
    if (r < minR) minR = r;
    if (c < minC) minC = c;
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }

  if (!Number.isFinite(minR)) {
    return { kind: 'crossword', rows: 5, cols: 5, entries: [], factNote: factNote || '' };
  }

  const shifted = placed.map((p) => ({
    ...p,
    row: p.row - minR,
    col: p.col - minC,
  }));

  shifted.sort((a, b) => a.row - b.row || a.col - b.col || (a.direction === 'across' ? -1 : 1));
  const numberByStart = new Map<string, number>();
  let nextNum = 1;
  const entries: CrosswordEntry[] = shifted.map((p) => {
    const startKey = `${p.row},${p.col}`;
    let num = numberByStart.get(startKey);
    if (!num) {
      num = nextNum;
      nextNum += 1;
      numberByStart.set(startKey, num);
    }
    return {
      number: num,
      direction: p.direction,
      answer: p.answer,
      clue: p.clue,
      row: p.row,
      col: p.col,
      ...(p.hint ? { hint: p.hint } : {}),
    };
  });

  return {
    kind: 'crossword',
    rows: Math.max(3, maxR - minR + 1),
    cols: Math.max(3, maxC - minC + 1),
    entries,
    factNote: (factNote || '').trim().slice(0, 320),
  };
}

export function subscribeToActiveRecallGames(
  includeDrafts: boolean,
  onData: (games: ActiveRecallGame[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, ACTIVE_RECALL_COLLECTION),
    where('parentId', '==', ACTIVE_RECALL_PARENT_ID),
    limit(250)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => decodeActiveRecallDoc(d.id, d.data() as Record<string, unknown>))
        .filter((game): game is ActiveRecallGame => Boolean(game))
        .filter((game) => includeDrafts || game.isPublished)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `${ACTIVE_RECALL_COLLECTION}?parentId=${ACTIVE_RECALL_PARENT_ID}`
        );
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function saveActiveRecallGame(
  game: Omit<ActiveRecallGame, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const cleanId = game.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!cleanId) {
    throw new Error('Invalid game ID.');
  }
  const ref = doc(db, ACTIVE_RECALL_COLLECTION, cleanId);
  const payloadStr =
    typeof game.payloadJson === 'string' ? game.payloadJson : JSON.stringify(game.payloadJson);
  if (payloadStr.length < 10 || payloadStr.length > 24000) {
    throw new Error('Game payload size is out of allowed bounds.');
  }

  try {
    const existingSnap = await getDoc(ref);
    const existingCreatedAt = existingSnap.exists()
      ? existingSnap.data()?.createdAt
      : undefined;
    const payload = buildActiveRecallUpscPayload(
      game,
      cleanId,
      payloadStr,
      existingCreatedAt
    );
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${ACTIVE_RECALL_COLLECTION}/${cleanId}`);
  }
}

export async function deleteActiveRecallGame(gameId: string): Promise<void> {
  const cleanId = gameId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) return;
  try {
    await deleteDoc(doc(db, ACTIVE_RECALL_COLLECTION, cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${ACTIVE_RECALL_COLLECTION}/${cleanId}`);
  }
}

export async function seedStarterActiveRecallGames(): Promise<number> {
  try {
    const [existingGamesSnap, existingNodesSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, ACTIVE_RECALL_COLLECTION),
          where('parentId', '==', ACTIVE_RECALL_PARENT_ID),
          limit(250)
        )
      ),
      getDocs(
        query(
          collection(db, ACTIVE_RECALL_COLLECTION),
          where('sectionTag', '==', ACTIVE_RECALL_NODE_SECTION_TAG),
          limit(300)
        )
      ),
    ]);

    const existingCreatedAtById = new Map<string, unknown>([
      ...existingGamesSnap.docs.map((d) => [d.id, d.data()?.createdAt] as const),
      ...existingNodesSnap.docs.map((d) => [d.id, d.data()?.createdAt] as const),
    ]);

    const batch = writeBatch(db);
    let written = 0;

    // 1. Seed multi-level Active Recall Tree (Exams -> Sub-Exams -> Sections)
    for (const node of DEFAULT_ACTIVE_RECALL_TREE) {
      const ref = doc(db, ACTIVE_RECALL_COLLECTION, node.id);
      const firestoreNodeType =
        node.nodeType === 'section'
          ? 'category'
          : node.nodeType === 'sub_exam'
            ? 'sub_exam'
            : 'exam';
      batch.set(ref, {
        id: node.id,
        nodeType: firestoreNodeType,
        parentId: node.parentId,
        title: node.title,
        shortCode: node.shortCode || node.title.slice(0, 8).toUpperCase(),
        description: node.description || '',
        sectionTag: ACTIVE_RECALL_NODE_SECTION_TAG,
        isPublished: true,
        sortOrder: node.sortOrder,
        mainsPrompts: [{ kind: 'active_recall_node_v1', arNodePublished: node.isPublished }],
        createdAt: existingCreatedAtById.get(node.id) ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 2. Seed starter Active Recall Games mapped to their exact Section nodes
    for (const item of SEED_ACTIVE_RECALL_GAMES) {
      const cleanId = item.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!cleanId) continue;
      const nodeId = item.nodeId || inferDefaultNodeIdForLegacyGame(item.examId, item.subject);
      const ref = doc(db, ACTIVE_RECALL_COLLECTION, cleanId);
      const data = buildActiveRecallUpscPayload(
        { ...item, nodeId },
        cleanId,
        item.payloadJson,
        existingCreatedAtById.get(cleanId)
      );
      batch.set(ref, data);
      written += 1;
    }

    await batch.commit();
    return written;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ACTIVE_RECALL_COLLECTION);
    return 0;
  }
}

// ============================================================================
// Local Active Recall Play History (feeds Progress Studio graphs cleanly)
// ============================================================================
const HISTORY_KEY_PREFIX = 'sv_active_recall_history_v1_';

function historyStorageKey(uid?: string | null): string {
  return `${HISTORY_KEY_PREFIX}${uid || 'guest'}`;
}

export function loadActiveRecallHistory(uid?: string | null): ActiveRecallPlayRecord[] {
  try {
    const raw =
      localStorage.getItem(historyStorageKey(uid)) ||
      (uid ? localStorage.getItem(historyStorageKey('guest')) : null);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ActiveRecallPlayRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r.gameId === 'string' && typeof r.scorePct === 'number')
      .sort((a, b) => b.completedAtMs - a.completedAtMs)
      .slice(0, 120);
  } catch {
    return [];
  }
}

export function saveActiveRecallPlayRecord(
  uid: string | null | undefined,
  record: Omit<ActiveRecallPlayRecord, 'id' | 'completedAtMs'>
): ActiveRecallPlayRecord[] {
  const existing = loadActiveRecallHistory(uid);
  const nextItem: ActiveRecallPlayRecord = {
    ...record,
    id: `ar_play_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    completedAtMs: Date.now(),
  };
  const updated = [nextItem, ...existing].slice(0, 120);
  try {
    localStorage.setItem(historyStorageKey(uid), JSON.stringify(updated));
    if (uid) {
      localStorage.setItem(historyStorageKey('guest'), JSON.stringify(updated));
    }
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

// ============================================================================
// Gemini AI Active Recall Studio API Helpers
// ============================================================================
export interface GenerateActiveRecallRequest {
  examId: string;
  examTitle: string;
  nodeId?: string;
  nodePathLabel?: string;
  subject: string;
  gameType: ActiveRecallGameType;
  difficulty: ActiveRecallDifficulty;
  itemCount: number;
  customRequirement: string;
  sourceNotes?: string;
  deepReasoning?: boolean;
}

export interface GeneratedActiveRecallDraft {
  examId: string;
  examTitle: string;
  nodeId?: string;
  nodePathLabel?: string;
  subject: string;
  title: string;
  description: string;
  notesSummary: string[];
  gameType: ActiveRecallGameType;
  difficulty: ActiveRecallDifficulty;
  estimatedMinutes: number;
  createdByBot: boolean;
  botPrompt: string;
  payloadJson: string;
  modelUsed?: string;
}

async function callAuthenticatedAdminApi<T>(path: string, body: unknown): Promise<T> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Please sign in as an admin first.');
  }
  const [token, appCheckHeaders] = await Promise.all([
    current.getIdToken(),
    getAppCheckTokenHeader(),
  ]);

  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...appCheckHeaders,
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Gemini AI request failed.');
  }
  return data;
}

export async function generateActiveRecallGameWithBot(
  params: GenerateActiveRecallRequest
): Promise<GeneratedActiveRecallDraft> {
  const data = await callAuthenticatedAdminApi<{
    ok?: boolean;
    draft?: GeneratedActiveRecallDraft;
  }>('/api/admin/active-recall/generate', params);

  if (!data.draft) {
    throw new Error('Could not generate Active Recall game.');
  }
  return data.draft;
}

export async function assistActiveRecallEditorWithAi(params: {
  mode: 'add_items' | 'enhance_all';
  examTitle: string;
  subject: string;
  gameType: ActiveRecallGameType;
  difficulty: ActiveRecallDifficulty;
  currentPayloadJson: string;
  currentNotesSummary?: string[];
  instruction?: string;
  addCount?: number;
}): Promise<{ payloadJson: string; notesSummary: string[]; message: string }> {
  const data = await callAuthenticatedAdminApi<{
    ok?: boolean;
    payloadJson?: string;
    notesSummary?: string[];
    message?: string;
  }>('/api/admin/active-recall/assist', params);

  if (!data.payloadJson) {
    throw new Error('Gemini AI could not update this Active Recall draft.');
  }
  return {
    payloadJson: data.payloadJson,
    notesSummary: Array.isArray(data.notesSummary) ? data.notesSummary : [],
    message: data.message || 'Updated with Gemini AI.',
  };
}

export interface SuggestedActiveRecallStructure {
  exam: { title: string; shortCode: string; description: string };
  subExams: Array<{
    title: string;
    shortCode: string;
    description: string;
    sections: Array<{ title: string; shortCode: string; description: string }>;
  }>;
}

export async function suggestActiveRecallTreeWithAi(params: {
  examName: string;
  extraInstructions?: string;
}): Promise<SuggestedActiveRecallStructure> {
  const data = await callAuthenticatedAdminApi<{
    ok?: boolean;
    structure?: SuggestedActiveRecallStructure;
  }>('/api/admin/active-recall/suggest-structure', params);

  if (!data.structure) {
    throw new Error('Gemini AI could not design the hierarchy structure.');
  }
  return data.structure;
}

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
import { SEED_ACTIVE_RECALL_GAMES } from '../data/seedActiveRecall';
import type {
  ActiveRecallDifficulty,
  ActiveRecallGame,
  ActiveRecallGameType,
  ActiveRecallPayload,
  ActiveRecallPlayRecord,
} from '../types/platform';
import { auth, db, getAppCheckTokenHeader, handleFirestoreError, OperationType } from './firebase';

export const ACTIVE_RECALL_COLLECTION = 'upscTree';
export const ACTIVE_RECALL_PARENT_ID = 'active_recall_vault';
export const ACTIVE_RECALL_SECTION_TAG = 'ACTIVE_RECALL';

interface ActiveRecallCarrierMeta {
  kind?: string;
  examId?: string;
  examTitle?: string;
  subject?: string;
  gameType?: ActiveRecallGameType;
  difficulty?: ActiveRecallDifficulty;
  arPublished?: boolean;
  createdByBot?: boolean;
  botPrompt?: string;
  payloadJson?: string;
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

  return {
    id: docId,
    examId: typeof meta.examId === 'string' ? meta.examId : 'upsc_cse',
    examTitle: typeof meta.examTitle === 'string' ? meta.examTitle : 'UPSC CSE',
    subject: typeof meta.subject === 'string' ? meta.subject : 'General Studies',
    title: typeof data.title === 'string' ? data.title : 'Active Recall Game',
    description: typeof data.description === 'string' ? data.description : '',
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
        subject: game.subject.trim().slice(0, 80),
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
    const existingSnap = await getDocs(
      query(
        collection(db, ACTIVE_RECALL_COLLECTION),
        where('parentId', '==', ACTIVE_RECALL_PARENT_ID),
        limit(250)
      )
    );
    const existingCreatedAtById = new Map<string, unknown>(
      existingSnap.docs.map((d) => [d.id, d.data()?.createdAt])
    );
    const batch = writeBatch(db);
    let written = 0;
    for (const item of SEED_ACTIVE_RECALL_GAMES) {
      const cleanId = item.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!cleanId) continue;
      const ref = doc(db, ACTIVE_RECALL_COLLECTION, cleanId);
      const data = buildActiveRecallUpscPayload(
        item,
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

export interface GenerateActiveRecallRequest {
  examId: string;
  examTitle: string;
  subject: string;
  gameType: ActiveRecallGameType;
  difficulty: ActiveRecallDifficulty;
  itemCount: number;
  customRequirement: string;
}

export interface GeneratedActiveRecallDraft {
  examId: string;
  examTitle: string;
  subject: string;
  title: string;
  description: string;
  gameType: ActiveRecallGameType;
  difficulty: ActiveRecallDifficulty;
  estimatedMinutes: number;
  createdByBot: boolean;
  botPrompt: string;
  payloadJson: string;
}

export async function generateActiveRecallGameWithBot(
  params: GenerateActiveRecallRequest
): Promise<GeneratedActiveRecallDraft> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Please sign in as an admin first.');
  }
  const [token, appCheckHeaders] = await Promise.all([
    current.getIdToken(),
    getAppCheckTokenHeader(),
  ]);

  const res = await fetch('/api/admin/active-recall/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...appCheckHeaders,
    },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    draft?: GeneratedActiveRecallDraft;
  };
  if (!res.ok || !data.draft) {
    throw new Error(data.error || 'Could not generate Active Recall game.');
  }
  return data.draft;
}

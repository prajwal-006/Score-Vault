import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { deriveSmartRevisionTag, extractTestNumberAndLabel } from './studyVault';
import type {
  ConfidenceTag,
  DoubtDrawerQuestionContext,
  ErrorNotebookEntry,
  GradedSolution,
  MistakeTwinQuestion,
  RevisionTag,
  UserProfile,
} from '../types/platform';

export const FREE_DAILY_DOUBT_LIMIT = 15;

export type DoubtSolverModelId = 'gemini-2.5-flash' | 'gemini-2.5-pro';

export interface StructuredDoubtBreakdown {
  coreConcept: string;
  whyChoiceFailed: string;
  eliminationShortcut: string;
  examLinkage: string;
}

export interface DailyDoubtQuotaStatus {
  today: string;
  usedToday: number;
  limit: number;
  remaining: number;
  unlimited: boolean;
  allowed: boolean;
}

function getLocalIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  return cleaned || `q_${Date.now()}`;
}

export function deriveUpscExamTag(examName: string): string {
  const cleaned = examName.trim();
  if (cleaned.length >= 1) return cleaned.slice(0, 40);
  return 'General Exam';
}

export function revisionTagToConfidenceTag(tag: RevisionTag): ConfidenceTag | 'untagged' {
  switch (tag) {
    case 'wild_guess':
      return 'guess';
    case 'silly_mistake':
    case 'important':
      return 'sure';
    case 'time_trap':
      return 'fifty_fifty';
    case 'lack_of_knowledge':
    default:
      return 'untagged';
  }
}

export function getDailyDoubtStatus(
  profile: UserProfile | null | undefined,
  isUnlimited: boolean
): DailyDoubtQuotaStatus {
  const today = getLocalIsoDate();
  const storageKey = `sv_doubt_usage_${today}`;
  let localCount = 0;
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    if (Number.isFinite(parsed) && parsed > 0) localCount = parsed;
  } catch {
    // ignore storage errors
  }

  const remoteCount =
    profile?.dailyDoubtUsage?.date === today && typeof profile.dailyDoubtUsage.count === 'number'
      ? Math.max(0, Math.floor(profile.dailyDoubtUsage.count))
      : 0;
  const usedToday = Math.max(remoteCount, localCount);

  if (isUnlimited) {
    return {
      today,
      usedToday,
      limit: FREE_DAILY_DOUBT_LIMIT,
      remaining: 999,
      unlimited: true,
      allowed: true,
    };
  }

  const remaining = Math.max(0, FREE_DAILY_DOUBT_LIMIT - usedToday);
  return {
    today,
    usedToday,
    limit: FREE_DAILY_DOUBT_LIMIT,
    remaining,
    unlimited: false,
    allowed: remaining > 0,
  };
}

/**
 * Records 1 UPSC Doubt Solver session in users/{uid} (and local cache) enforcing
 * the daily 15-session cap for free users. Follow-up turns 2..4 within the same
 * session do not consume additional daily sessions.
 */
export async function consumeDailyDoubtSession(params: {
  uid: string;
  profile: UserProfile | null | undefined;
  isUnlimited: boolean;
}): Promise<DailyDoubtQuotaStatus> {
  const current = getDailyDoubtStatus(params.profile, params.isUnlimited);
  if (!current.allowed) {
    return current;
  }

  const nextCount = Math.min(500, current.usedToday + 1);
  try {
    window.localStorage.setItem(`sv_doubt_usage_${current.today}`, String(nextCount));
  } catch {
    // ignore storage errors
  }

  try {
    await updateDoc(doc(db, 'users', params.uid), {
      dailyDoubtUsage: { date: current.today, count: nextCount },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal if profile doc is still initializing; local count still tracks today
  }

  const remaining = params.isUnlimited ? 999 : Math.max(0, FREE_DAILY_DOUBT_LIMIT - nextCount);
  return {
    today: current.today,
    usedToday: nextCount,
    limit: FREE_DAILY_DOUBT_LIMIT,
    remaining,
    unlimited: params.isUnlimited,
    allowed: params.isUnlimited || remaining > 0,
  };
}

/**
 * Appends clarified UPSC Doubt Solver notes onto users/{uid}/errorNotebook/{questionId},
 * creating the entry cleanly if the question wasn't previously in Error Notebook.
 */
export async function appendDoubtNoteToErrorNotebook(params: {
  uid: string;
  context: DoubtDrawerQuestionContext;
  noteSummary: string;
}): Promise<void> {
  const docId = sanitizeDocId(params.context.questionId);
  const ref = doc(db, 'users', params.uid, 'errorNotebook', docId);
  const cleanSummary = params.noteSummary.trim().slice(0, 1400);
  if (!cleanSummary) return;

  const snap = await getDoc(ref);
  if (snap.exists()) {
    const existing = snap.data() as Partial<ErrorNotebookEntry>;
    const prevNotes = typeof existing.doubtNotes === 'string' ? existing.doubtNotes.trim() : '';
    const merged = prevNotes
      ? `${prevNotes}\n---\n${cleanSummary}`.slice(-1950)
      : cleanSummary.slice(0, 1950);

    await updateDoc(ref, {
      doubtNotes: merged,
      updatedAt: serverTimestamp(),
    });
    return;
  }

  const opts = params.context.options.slice(0, 4).map((o) => String(o || 'Option').slice(0, 450));
  while (opts.length < 4) opts.push('N/A');

  const lastOutcome: ErrorNotebookEntry['lastOutcome'] =
    params.context.userSelectedOption === null || params.context.userSelectedOption === undefined
      ? 'skipped'
      : params.context.userSelectedOption === params.context.correctIndex
      ? 'guess_correct'
      : 'incorrect';

  await setDoc(ref, {
    id: docId,
    questionId: params.context.questionId.slice(0, 96),
    examTag: deriveUpscExamTag(params.context.examTag || 'UPSC'),
    topic: (params.context.subjectTag || 'General Studies').slice(0, 80),
    testTitle: (params.context.testTitle || 'UPSC Mock Test').slice(0, 140),
    prompt: params.context.questionStem.slice(0, 1800),
    ...(Array.isArray(params.context.statements) && params.context.statements.length > 0
      ? { statements: params.context.statements.slice(0, 5).map((st) => st.slice(0, 350)) }
      : {}),
    options: opts,
    correctIndex: Math.min(3, Math.max(0, params.context.correctIndex)),
    explanation: (
      params.context.explanation || 'Review standard UPSC reference notes.'
    ).slice(0, 1800),
    ...(params.context.shortcutTip
      ? { shortcutTip: params.context.shortcutTip.slice(0, 400) }
      : {}),
    confidenceTag: params.context.confidenceTag ?? 'untagged',
    wrongCount: 1,
    lastOutcome,
    mastered: false,
    doubtNotes: cleanSummary.slice(0, 1950),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

interface CachedTurnOneResult {
  modelUsed: string;
  breakdown: StructuredDoubtBreakdown;
}

const MAX_CLIENT_BREAKDOWN_CACHE = 60;
const turnOneBreakdownCache = new Map<string, CachedTurnOneResult>();

function makeTurnOneCacheKey(
  ctx: DoubtDrawerQuestionContext,
  model: DoubtSolverModelId
): string {
  return `${ctx.questionId}|${ctx.userSelectedOption ?? 'skip'}|${ctx.confidenceTag ?? 'untagged'}|${model}`;
}

export async function fetchDoubtDrawerResponse(params: {
  mode: 'initial_breakdown' | 'followup';
  model: DoubtSolverModelId;
  turnNumber: number;
  questionContext: DoubtDrawerQuestionContext;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  userMessage?: string;
  bypassCache?: boolean;
  signal?: AbortSignal;
}): Promise<{
  mode: 'initial_breakdown' | 'followup';
  modelUsed: string;
  breakdown?: StructuredDoubtBreakdown;
  reply?: string;
  fromCache?: boolean;
}> {
  const cacheKey =
    params.mode === 'initial_breakdown'
      ? makeTurnOneCacheKey(params.questionContext, params.model)
      : null;

  if (cacheKey && !params.bypassCache) {
    const cached = turnOneBreakdownCache.get(cacheKey);
    if (cached) {
      // Refresh LRU order
      turnOneBreakdownCache.delete(cacheKey);
      turnOneBreakdownCache.set(cacheKey, cached);
      return {
        mode: 'initial_breakdown',
        modelUsed: cached.modelUsed,
        breakdown: cached.breakdown,
        fromCache: true,
      };
    }
  }

  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  if (!token) {
    throw new Error('Please sign in to use the UPSC Doubt Solver.');
  }

  const { bypassCache: _bypass, signal, ...payload } = params;
  const res = await fetch('/api/ai/doubt-drawer', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not resolve your doubt right now.');
  }

  const result = (await res.json()) as {
    mode: 'initial_breakdown' | 'followup';
    modelUsed: string;
    breakdown?: StructuredDoubtBreakdown;
    reply?: string;
  };

  if (cacheKey && result.breakdown) {
    if (turnOneBreakdownCache.size >= MAX_CLIENT_BREAKDOWN_CACHE) {
      const oldestKey = turnOneBreakdownCache.keys().next().value;
      if (oldestKey !== undefined) turnOneBreakdownCache.delete(oldestKey);
    }
    turnOneBreakdownCache.set(cacheKey, {
      modelUsed: result.modelUsed || params.model,
      breakdown: result.breakdown,
    });
  }

  return result;
}

export async function streamDoubtDrawerFollowUp(params: {
  model: DoubtSolverModelId;
  turnNumber: number;
  questionContext: DoubtDrawerQuestionContext;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  userMessage: string;
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<{ reply: string; modelUsed: string }> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  if (!token) {
    throw new Error('Please sign in to use the UPSC Doubt Solver.');
  }

  const res = await fetch('/api/ai/doubt-drawer/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      mode: 'followup',
      model: params.model,
      turnNumber: params.turnNumber,
      questionContext: params.questionContext,
      history: params.history,
      userMessage: params.userMessage,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not resolve your follow-up right now.');
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { reply?: string; modelUsed?: string; error?: string };
    if (data.error) throw new Error(data.error);
    const reply = (data.reply || '').trim();
    if (!reply) throw new Error('Empty response received. Please retry.');
    params.onDelta(reply);
    return { reply, modelUsed: data.modelUsed || params.model };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullReply = '';
  let modelUsed: string = params.model;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const rawEvent = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      sepIdx = buffer.indexOf('\n\n');

      const dataLines = rawEvent
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim());
      if (dataLines.length === 0) continue;

      try {
        const parsed = JSON.parse(dataLines.join('\n')) as {
          delta?: string;
          done?: boolean;
          modelUsed?: string;
          error?: string;
        };
        if (parsed.error) {
          throw new Error(parsed.error);
        }
        if (parsed.delta) {
          fullReply += parsed.delta;
          params.onDelta(parsed.delta);
        }
        if (parsed.modelUsed) {
          modelUsed = parsed.modelUsed;
        }
      } catch (err) {
        if (err instanceof SyntaxError) continue;
        throw err;
      }
    }
  }

  const trimmed = fullReply.trim();
  if (!trimmed) {
    throw new Error('Empty response received. Please retry.');
  }
  return { reply: trimmed, modelUsed };
}

/**
 * Automatically saves every incorrect OR 'Guess'-tagged question into
 * users/{uid}/errorNotebook/{questionId} for synced revision & re-attempts.
 */
export async function saveMistakesToErrorNotebook(params: {
  uid: string;
  examName: string;
  testTitle: string;
  solutions: GradedSolution[];
  examId?: string;
  testId?: string;
  bookmarkedQuestionIds?: string[];
}): Promise<number> {
  const bookmarkedSet = new Set(params.bookmarkedQuestionIds ?? []);
  const candidates = params.solutions
    .filter(
      (s) =>
        s.outcome === 'incorrect' ||
        s.confidenceTag === 'guess' ||
        (s.timeSpentSeconds >= 90 && s.outcome !== 'correct') ||
        bookmarkedSet.has(s.id)
    )
    .slice(0, 60);

  if (candidates.length === 0) return 0;

  const examTag = deriveUpscExamTag(params.examName);
  const safeTestTitle = (params.testTitle || '').trim().slice(0, 140) || 'Mock Test';
  const { testNumber } = extractTestNumberAndLabel(safeTestTitle);
  const clampedTestNumber =
    testNumber !== null && testNumber >= 1 && testNumber <= 500 ? testNumber : null;
  const batch = writeBatch(db);

  candidates.forEach((sol) => {
    const docId = sanitizeDocId(sol.id);
    const ref = doc(db, 'users', params.uid, 'errorNotebook', docId);
    const lastOutcome: ErrorNotebookEntry['lastOutcome'] =
      sol.outcome === 'incorrect'
        ? 'incorrect'
        : sol.outcome === 'skipped'
        ? 'skipped'
        : 'guess_correct';
    const revisionTag = deriveSmartRevisionTag({
      outcome: sol.outcome,
      confidenceTag: sol.confidenceTag,
      timeSpentSeconds: sol.timeSpentSeconds,
    });
    const opts = sol.options.slice(0, 4).map((o) => String(o || 'Option').slice(0, 450));
    while (opts.length < 4) opts.push('N/A');
    const selectedOpt =
      typeof sol.selectedOption === 'number' && sol.selectedOption >= 0 && sol.selectedOption <= 3
        ? Math.floor(sol.selectedOption)
        : null;
    const spentSec = Math.min(7200, Math.max(0, Math.round(sol.timeSpentSeconds || 0)));
    const safeQuestionId = (sol.id || '').trim().slice(0, 96) || docId;
    const safeTopic = (sol.topic || '').trim().slice(0, 80) || 'General Studies';
    const rawPrompt = (sol.prompt || '').trim();
    const safePrompt = (
      rawPrompt.length >= 2 ? rawPrompt : rawPrompt ? `${rawPrompt}.` : 'Question prompt'
    ).slice(0, 1800);

    batch.set(
      ref,
      {
        id: docId,
        questionId: safeQuestionId,
        examTag,
        ...(params.examId ? { examId: params.examId.slice(0, 128) } : {}),
        ...(params.testId ? { testId: params.testId.slice(0, 128) } : {}),
        testNumber: clampedTestNumber,
        topic: safeTopic,
        testTitle: safeTestTitle,
        prompt: safePrompt,
        ...(Array.isArray(sol.statements) && sol.statements.length > 0
          ? { statements: sol.statements.slice(0, 5).map((st) => st.slice(0, 350)) }
          : {}),
        options: opts,
        correctIndex: Math.min(3, Math.max(0, Math.floor(sol.correctIndex || 0))),
        explanation: (sol.explanation || 'Review standard reference notes.').slice(0, 1800),
        ...(sol.shortcutTip ? { shortcutTip: sol.shortcutTip.slice(0, 400) } : {}),
        confidenceTag: sol.confidenceTag ?? 'untagged',
        revisionTag,
        isBookmarked: bookmarkedSet.has(sol.id),
        lastSelectedOption: selectedOpt,
        timeSpentSeconds: spentSec,
        wrongCount: 1,
        lastOutcome,
        mastered: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  });

  await batch.commit();
  return candidates.length;
}

export async function upsertPostTestQuestionToErrorNotebook(params: {
  uid: string;
  examName: string;
  testTitle: string;
  solution: GradedSolution;
  revisionTag: RevisionTag;
  examId?: string;
  testId?: string;
  isBookmarked?: boolean;
  mastered?: boolean;
  note?: string;
}): Promise<void> {
  const docId = sanitizeDocId(params.solution.id);
  const path = `users/${params.uid}/errorNotebook/${docId}`;
  const ref = doc(db, 'users', params.uid, 'errorNotebook', docId);
  const lastOutcome: ErrorNotebookEntry['lastOutcome'] =
    params.solution.outcome === 'incorrect'
      ? 'incorrect'
      : params.solution.outcome === 'skipped'
      ? 'skipped'
      : 'guess_correct';
  const confidenceTag = revisionTagToConfidenceTag(params.revisionTag);
  const safeTestTitle = (params.testTitle || '').trim().slice(0, 140) || 'Mock Test';
  const { testNumber } = extractTestNumberAndLabel(safeTestTitle);
  const clampedTestNumber =
    testNumber !== null && testNumber >= 1 && testNumber <= 500 ? testNumber : null;
  const selectedOpt =
    typeof params.solution.selectedOption === 'number' &&
    params.solution.selectedOption >= 0 &&
    params.solution.selectedOption <= 3
      ? Math.floor(params.solution.selectedOption)
      : null;
  const spentSec = Math.min(7200, Math.max(0, Math.round(params.solution.timeSpentSeconds || 0)));
  const safeQuestionId = (params.solution.id || '').trim().slice(0, 96) || docId;
  const safeTopic = (params.solution.topic || '').trim().slice(0, 80) || 'General Studies';
  const rawPrompt = (params.solution.prompt || '').trim();
  const safePrompt = (
    rawPrompt.length >= 2 ? rawPrompt : rawPrompt ? `${rawPrompt}.` : 'Question prompt'
  ).slice(0, 1800);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        examTag: deriveUpscExamTag(params.examName),
        ...(params.examId ? { examId: params.examId.slice(0, 128) } : {}),
        ...(params.testId ? { testId: params.testId.slice(0, 128) } : {}),
        testNumber: clampedTestNumber,
        testTitle: safeTestTitle,
        confidenceTag,
        revisionTag: params.revisionTag,
        ...(typeof params.isBookmarked === 'boolean' ? { isBookmarked: params.isBookmarked } : {}),
        ...(params.note !== undefined ? { note: params.note.trim().slice(0, 1000) } : {}),
        lastSelectedOption: selectedOpt,
        timeSpentSeconds: spentSec,
        mastered: typeof params.mastered === 'boolean' ? params.mastered : false,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const opts = params.solution.options
      .slice(0, 4)
      .map((o) => String(o || 'Option').slice(0, 450));
    while (opts.length < 4) opts.push('N/A');

    await setDoc(ref, {
      id: docId,
      questionId: safeQuestionId,
      examTag: deriveUpscExamTag(params.examName),
      ...(params.examId ? { examId: params.examId.slice(0, 128) } : {}),
      ...(params.testId ? { testId: params.testId.slice(0, 128) } : {}),
      testNumber: clampedTestNumber,
      topic: safeTopic,
      testTitle: safeTestTitle,
      prompt: safePrompt,
      ...(Array.isArray(params.solution.statements) && params.solution.statements.length > 0
        ? { statements: params.solution.statements.slice(0, 5).map((st) => st.slice(0, 350)) }
        : {}),
      options: opts,
      correctIndex: Math.min(3, Math.max(0, Math.floor(params.solution.correctIndex || 0))),
      explanation: (
        params.solution.explanation || 'Review standard reference notes.'
      ).slice(0, 1800),
      ...(params.solution.shortcutTip
        ? { shortcutTip: params.solution.shortcutTip.slice(0, 400) }
        : {}),
      confidenceTag,
      revisionTag: params.revisionTag,
      isBookmarked: params.isBookmarked ?? params.revisionTag === 'important',
      lastSelectedOption: selectedOpt,
      timeSpentSeconds: spentSec,
      ...(params.note !== undefined ? { note: params.note.trim().slice(0, 1000) } : {}),
      wrongCount: 1,
      lastOutcome,
      mastered: typeof params.mastered === 'boolean' ? params.mastered : false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateErrorNotebookRevisionTag(
  uid: string,
  entryId: string,
  revisionTag: RevisionTag
): Promise<void> {
  const cleanId = sanitizeDocId(entryId);
  const path = `users/${uid}/errorNotebook/${cleanId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'errorNotebook', cleanId), {
      confidenceTag: revisionTagToConfidenceTag(revisionTag),
      revisionTag,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setErrorNotebookBookmarked(
  uid: string,
  entryId: string,
  isBookmarked: boolean
): Promise<void> {
  const cleanId = sanitizeDocId(entryId);
  const path = `users/${uid}/errorNotebook/${cleanId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'errorNotebook', cleanId), {
      isBookmarked,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateErrorNotebookNote(
  uid: string,
  entryId: string,
  note: string
): Promise<void> {
  const cleanId = sanitizeDocId(entryId);
  const path = `users/${uid}/errorNotebook/${cleanId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'errorNotebook', cleanId), {
      note: note.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeToErrorNotebook(
  uid: string,
  onData: (entries: ErrorNotebookEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'users', uid, 'errorNotebook'),
    orderBy('updatedAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as ErrorNotebookEntry),
        id: d.id,
      }));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function setErrorNotebookMastered(
  uid: string,
  entryId: string,
  mastered: boolean
): Promise<void> {
  const cleanId = sanitizeDocId(entryId);
  const path = `users/${uid}/errorNotebook/${cleanId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'errorNotebook', cleanId), {
      mastered,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteErrorNotebookEntry(uid: string, entryId: string): Promise<void> {
  const cleanId = sanitizeDocId(entryId);
  const path = `users/${uid}/errorNotebook/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'errorNotebook', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteMultipleErrorNotebookEntries(
  uid: string,
  entryIds: string[]
): Promise<number> {
  const uniqueIds = Array.from(new Set(entryIds.map((id) => sanitizeDocId(id)).filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  let deleted = 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const chunk = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((docId) => {
        batch.delete(doc(db, 'users', uid, 'errorNotebook', docId));
      });
      await batch.commit();
      deleted += chunk.length;
    }
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/errorNotebook`);
  }
}

export async function fetchMistakeTwins(params: {
  prompt: string;
  topic: string;
  explanation?: string;
  examTag?: string;
  statements?: string[];
}): Promise<MistakeTwinQuestion[]> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  if (!token) {
    throw new Error('Please sign in to generate AI Mistake-Twin questions.');
  }

  const res = await fetch('/api/ai/mistake-twins', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not generate Mistake-Twin questions.');
  }

  const data = (await res.json()) as { twins?: MistakeTwinQuestion[] };
  return Array.isArray(data.twins) ? data.twins : [];
}

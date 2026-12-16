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
import { db, handleFirestoreError, OperationType } from './firebase';
import { deriveSmartRevisionTag, extractTestNumberAndLabel } from './studyVault';
import type {
  ConfidenceTag,
  ErrorNotebookEntry,
  GradedSolution,
  RevisionTag,
} from '../types/platform';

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

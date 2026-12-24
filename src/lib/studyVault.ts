import type {
  ConfidenceTag,
  ExamHallStyle,
  ExamMode,
  GradedResult,
  GradedSolution,
  MockTest,
  RevisionTag,
} from '../types/platform';

export interface SavedVaultQuestion {
  id: string;
  testId: string;
  testTitle: string;
  testNumber?: number | null;
  examId: string;
  examName: string;
  topic: string;
  prompt: string;
  statements?: string[];
  options: [string, string, string, string];
  correctIndex: number;
  lastSelectedOption: number | null;
  explanation: string;
  shortcutTip?: string;
  source: 'mistake' | 'bookmark';
  revisionTag?: RevisionTag;
  confidenceTag?: ConfidenceTag;
  timeSpentSeconds?: number;
  isBookmarked: boolean;
  isMistake: boolean;
  mastered: boolean;
  reviewCount?: number;
  nextReviewAt?: number;
  note?: string;
  savedAt: number;
}

export const REVISION_TAG_META: Record<
  RevisionTag,
  { label: string; shortLabel: string; description: string }
> = {
  wild_guess: {
    label: 'Wild Guess',
    shortLabel: 'Wild Guess',
    description: 'Guessed blindly or risked negative marks without elimination.',
  },
  lack_of_knowledge: {
    label: 'Lack of Knowledge',
    shortLabel: 'Knowledge Gap',
    description: 'Concept, fact, or formula was unfamiliar or forgotten.',
  },
  silly_mistake: {
    label: 'Silly Mistake',
    shortLabel: 'Silly Mistake',
    description: 'Knew the concept but misread "NOT", units, or marked wrong option.',
  },
  time_trap: {
    label: 'Time Trap',
    shortLabel: 'Time Trap',
    description: 'Spent 90s+ getting stuck on length or calculation.',
  },
  important: {
    label: 'Key Concept',
    shortLabel: 'Key Concept',
    description: 'High-yield question worth revisiting before the exam.',
  },
};

export function extractTestNumberAndLabel(testTitle: string): {
  testNumber: number | null;
  testLabel: string;
} {
  const cleanTitle = (testTitle || 'Mock Test').trim();
  const match =
    cleanTitle.match(/(?:mock\s*test|full\s*length\s*test|test|mock|paper|set)\s*#?\s*(\d{1,3})\b/i) ||
    cleanTitle.match(/#\s*(\d{1,3})\b/);
  if (match && match[1]) {
    const num = Number.parseInt(match[1], 10);
    if (Number.isFinite(num) && num > 0) {
      return {
        testNumber: num,
        testLabel: `Test #${num} · ${cleanTitle}`,
      };
    }
  }
  return {
    testNumber: null,
    testLabel: cleanTitle,
  };
}

export function deriveSmartRevisionTag(params: {
  outcome: 'correct' | 'incorrect' | 'skipped';
  confidenceTag?: ConfidenceTag | string;
  timeSpentSeconds?: number;
}): RevisionTag {
  if (params.confidenceTag === 'guess') return 'wild_guess';
  if ((params.timeSpentSeconds ?? 0) >= 90 && params.outcome !== 'correct') {
    return 'time_trap';
  }
  if (params.confidenceTag === 'sure' && params.outcome === 'incorrect') {
    return 'silly_mistake';
  }
  if (params.outcome === 'incorrect' || params.outcome === 'skipped') {
    return 'lack_of_knowledge';
  }
  return 'important';
}

export function computeNextReviewAt(reviewCount: number, mastered: boolean, now = Date.now()): number {
  const DAY = 24 * 60 * 60 * 1000;
  if (mastered) return now + 21 * DAY;
  if (reviewCount <= 0) return now;
  if (reviewCount === 1) return now + 1 * DAY;
  if (reviewCount === 2) return now + 3 * DAY;
  if (reviewCount === 3) return now + 7 * DAY;
  return now + 14 * DAY;
}

export interface ExamSessionDraft {
  testId: string;
  testTitle?: string;
  totalQuestions?: number;
  mode: ExamMode;
  hallStyle?: ExamHallStyle;
  examLanguage?: string;
  currentIndex: number;
  answers: Record<string, number>;
  confidenceTags?: Record<string, ConfidenceTag>;
  visitedIds?: string[];
  markedIds: string[];
  bookmarkedIds: string[];
  eliminated: Record<string, number[]>;
  questionTimes: Record<string, number>;
  elapsedSeconds: number;
  secondsLeft: number;
  startedAtMs?: number;
  examEndsAtMs?: number;
  tabSwitches: number;
  updatedAt: number;
}

export interface StudyGoalConfig {
  targetExamName: string;
  targetExamDateIso: string; // YYYY-MM-DD
  dailyQuestionGoal: number;
}

export interface ReportedQuestionIssue {
  id: string;
  testId: string;
  questionId: string;
  questionNumber: number;
  reason: string;
  details: string;
  createdAt: number;
  status?: 'open' | 'resolved';
}

function vaultKey(uid: string | null | undefined): string {
  return `prashna_study_vault_v1_${uid || 'guest'}`;
}

function draftPrefix(uid: string | null | undefined): string {
  return `prashna_exam_draft_v1_${uid || 'guest'}_`;
}

function draftKey(uid: string | null | undefined, testId: string, mode: ExamMode): string {
  return `${draftPrefix(uid)}${testId}_${mode}`;
}

function goalKey(uid: string | null | undefined): string {
  return `scorevault_study_goal_v1_${uid || 'guest'}`;
}

function issueReportKey(uid: string | null | undefined): string {
  return `scorevault_question_reports_v1_${uid || 'guest'}`;
}

function defaultTargetDateIso(daysAhead = 45): string {
  const dt = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadStudyGoal(uid: string | null | undefined): StudyGoalConfig {
  const fallback: StudyGoalConfig = {
    targetExamName: 'SBI Clerk 2026',
    targetExamDateIso: defaultTargetDateIso(45),
    dailyQuestionGoal: 25,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(goalKey(uid));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StudyGoalConfig>;
    return {
      targetExamName:
        typeof parsed.targetExamName === 'string' && parsed.targetExamName.trim()
          ? parsed.targetExamName.trim()
          : fallback.targetExamName,
      targetExamDateIso:
        typeof parsed.targetExamDateIso === 'string' && parsed.targetExamDateIso.trim()
          ? parsed.targetExamDateIso.trim()
          : fallback.targetExamDateIso,
      dailyQuestionGoal:
        typeof parsed.dailyQuestionGoal === 'number' && parsed.dailyQuestionGoal >= 5
          ? Math.min(300, Math.round(parsed.dailyQuestionGoal))
          : fallback.dailyQuestionGoal,
    };
  } catch {
    return fallback;
  }
}

export function saveStudyGoal(uid: string | null | undefined, config: StudyGoalConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(goalKey(uid), JSON.stringify(config));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

const ADMIN_ISSUE_REPORTS_KEY = 'sv_admin_error_flags_v1';

export function saveQuestionIssueReport(
  uid: string | null | undefined,
  report: Omit<ReportedQuestionIssue, 'id' | 'createdAt'>
): void {
  if (typeof window === 'undefined') return;
  const record: ReportedQuestionIssue = {
    ...report,
    id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    status: 'open',
  };
  try {
    const raw = window.localStorage.getItem(issueReportKey(uid));
    const list: ReportedQuestionIssue[] = raw ? JSON.parse(raw) : [];
    const next: ReportedQuestionIssue[] = [record, ...(Array.isArray(list) ? list : [])].slice(0, 100);
    window.localStorage.setItem(issueReportKey(uid), JSON.stringify(next));
  } catch {
    // Ignore storage quota errors gracefully
  }
  try {
    const rawAll = window.localStorage.getItem(ADMIN_ISSUE_REPORTS_KEY);
    const listAll: ReportedQuestionIssue[] = rawAll ? JSON.parse(rawAll) : [];
    const nextAll: ReportedQuestionIssue[] = [record, ...(Array.isArray(listAll) ? listAll : [])].slice(0, 250);
    window.localStorage.setItem(ADMIN_ISSUE_REPORTS_KEY, JSON.stringify(nextAll));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadAllQuestionIssueReports(): ReportedQuestionIssue[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ADMIN_ISSUE_REPORTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const seen = new Set<string>();
    const out: ReportedQuestionIssue[] = [];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item.id === 'string' && !seen.has(item.id)) {
          seen.add(item.id);
          out.push(item as ReportedQuestionIssue);
        }
      }
    }
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith('scorevault_question_reports_v1_')) continue;
      const uRaw = window.localStorage.getItem(k);
      const uList = uRaw ? JSON.parse(uRaw) : [];
      if (Array.isArray(uList)) {
        for (const item of uList) {
          if (item && typeof item.id === 'string' && !seen.has(item.id)) {
            seen.add(item.id);
            out.push(item as ReportedQuestionIssue);
          }
        }
      }
    }
    return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export function updateQuestionIssueReportStatus(
  reportId: string,
  status: 'open' | 'resolved'
): ReportedQuestionIssue[] {
  if (typeof window === 'undefined') return [];
  const all = loadAllQuestionIssueReports();
  const next = all.map((r) => (r.id === reportId ? { ...r, status } : r));
  try {
    window.localStorage.setItem(ADMIN_ISSUE_REPORTS_KEY, JSON.stringify(next.slice(0, 250)));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function loadStudyVault(uid: string | null | undefined): SavedVaultQuestion[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(vaultKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedVaultQuestion[]) : [];
  } catch {
    return [];
  }
}

export function saveStudyVault(uid: string | null | undefined, items: SavedVaultQuestion[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(vaultKey(uid), JSON.stringify(items.slice(0, 400)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function recordResultToStudyVault(params: {
  uid: string | null | undefined;
  test: MockTest;
  examName: string;
  result: GradedResult;
  bookmarkedQuestionIds?: string[];
}): SavedVaultQuestion[] {
  const existing = loadStudyVault(params.uid);
  const byId = new Map<string, SavedVaultQuestion>(existing.map((item) => [item.id, item]));
  const bookmarkedSet = new Set(params.bookmarkedQuestionIds ?? []);
  const now = Date.now();
  const { testNumber } = extractTestNumberAndLabel(params.test.title);

  params.result.solutions.forEach((sol) => {
    const isWrong = sol.outcome === 'incorrect';
    const isWildGuess = sol.confidenceTag === 'guess';
    const isTimeTrap = sol.timeSpentSeconds >= 90 && sol.outcome !== 'correct';
    const isBookmarked = bookmarkedSet.has(sol.id);
    const prev = byId.get(sol.id);

    if (isWrong || isWildGuess || isTimeTrap || isBookmarked || prev) {
      const smartTag = deriveSmartRevisionTag({
        outcome: sol.outcome,
        confidenceTag: sol.confidenceTag,
        timeSpentSeconds: sol.timeSpentSeconds,
      });
      const shouldResetMastery = isWrong || isWildGuess;
      byId.set(sol.id, {
        id: sol.id,
        testId: params.test.id,
        testTitle: params.test.title,
        testNumber,
        examId: params.test.examId,
        examName: params.examName,
        topic: sol.topic,
        prompt: sol.prompt,
        statements: sol.statements,
        options: sol.options,
        correctIndex: sol.correctIndex,
        lastSelectedOption: sol.selectedOption,
        explanation: sol.explanation,
        shortcutTip: sol.shortcutTip,
        source: isWrong || isWildGuess ? 'mistake' : prev?.source ?? 'bookmark',
        revisionTag: isWrong || !prev?.revisionTag ? smartTag : prev.revisionTag,
        confidenceTag: sol.confidenceTag,
        timeSpentSeconds: sol.timeSpentSeconds,
        isBookmarked: isBookmarked || Boolean(prev?.isBookmarked),
        isMistake: isWrong || isWildGuess || Boolean(prev?.isMistake),
        mastered: shouldResetMastery ? false : sol.outcome === 'correct' ? true : Boolean(prev?.mastered),
        reviewCount: prev?.reviewCount ?? 0,
        nextReviewAt: shouldResetMastery ? now : prev?.nextReviewAt ?? now,
        note: prev?.note,
        savedAt: now,
      });
    }
  });

  const merged = Array.from(byId.values()).sort((a, b) => b.savedAt - a.savedAt);
  saveStudyVault(params.uid, merged);
  return merged;
}

export function toggleBookmarkSolutionInVault(params: {
  uid: string | null | undefined;
  test: MockTest;
  examName: string;
  solution: GradedSolution;
  revisionTag?: RevisionTag;
}): SavedVaultQuestion[] {
  const existing = loadStudyVault(params.uid);
  const byId = new Map<string, SavedVaultQuestion>(existing.map((item) => [item.id, item]));
  const prev = byId.get(params.solution.id);
  const { testNumber } = extractTestNumberAndLabel(params.test.title);
  const now = Date.now();

  if (prev) {
    const nextBookmarked = !prev.isBookmarked;
    if (!nextBookmarked && !prev.isMistake && !prev.note?.trim()) {
      byId.delete(params.solution.id);
    } else {
      byId.set(params.solution.id, {
        ...prev,
        isBookmarked: nextBookmarked,
        revisionTag: params.revisionTag ?? prev.revisionTag,
        savedAt: now,
      });
    }
  } else {
    const smartTag =
      params.revisionTag ??
      deriveSmartRevisionTag({
        outcome: params.solution.outcome,
        confidenceTag: params.solution.confidenceTag,
        timeSpentSeconds: params.solution.timeSpentSeconds,
      });
    byId.set(params.solution.id, {
      id: params.solution.id,
      testId: params.test.id,
      testTitle: params.test.title,
      testNumber,
      examId: params.test.examId,
      examName: params.examName,
      topic: params.solution.topic,
      prompt: params.solution.prompt,
      statements: params.solution.statements,
      options: params.solution.options,
      correctIndex: params.solution.correctIndex,
      lastSelectedOption: params.solution.selectedOption,
      explanation: params.solution.explanation,
      shortcutTip: params.solution.shortcutTip,
      source: 'bookmark',
      revisionTag: smartTag,
      confidenceTag: params.solution.confidenceTag,
      timeSpentSeconds: params.solution.timeSpentSeconds,
      isBookmarked: true,
      isMistake: params.solution.outcome === 'incorrect' || params.solution.confidenceTag === 'guess',
      mastered: false,
      reviewCount: 0,
      nextReviewAt: now,
      savedAt: now,
    });
  }

  const nextList = Array.from(byId.values()).sort((a, b) => b.savedAt - a.savedAt);
  saveStudyVault(params.uid, nextList);
  return nextList;
}

export function setSolutionRevisionTagInVault(params: {
  uid: string | null | undefined;
  test: MockTest;
  examName: string;
  solution: GradedSolution;
  revisionTag: RevisionTag;
}): SavedVaultQuestion[] {
  const existing = loadStudyVault(params.uid);
  const byId = new Map<string, SavedVaultQuestion>(existing.map((item) => [item.id, item]));
  const prev = byId.get(params.solution.id);
  const { testNumber } = extractTestNumberAndLabel(params.test.title);
  const now = Date.now();

  if (prev) {
    byId.set(params.solution.id, {
      ...prev,
      revisionTag: params.revisionTag,
      isBookmarked: prev.isBookmarked || params.revisionTag === 'important',
      isMistake:
        prev.isMistake ||
        params.revisionTag === 'wild_guess' ||
        params.revisionTag === 'lack_of_knowledge' ||
        params.revisionTag === 'silly_mistake' ||
        params.revisionTag === 'time_trap',
      mastered: false,
      savedAt: now,
    });
  } else {
    byId.set(params.solution.id, {
      id: params.solution.id,
      testId: params.test.id,
      testTitle: params.test.title,
      testNumber,
      examId: params.test.examId,
      examName: params.examName,
      topic: params.solution.topic,
      prompt: params.solution.prompt,
      statements: params.solution.statements,
      options: params.solution.options,
      correctIndex: params.solution.correctIndex,
      lastSelectedOption: params.solution.selectedOption,
      explanation: params.solution.explanation,
      shortcutTip: params.solution.shortcutTip,
      source: params.revisionTag === 'important' ? 'bookmark' : 'mistake',
      revisionTag: params.revisionTag,
      confidenceTag: params.solution.confidenceTag,
      timeSpentSeconds: params.solution.timeSpentSeconds,
      isBookmarked: true,
      isMistake: params.revisionTag !== 'important',
      mastered: false,
      reviewCount: 0,
      nextReviewAt: now,
      savedAt: now,
    });
  }

  const nextList = Array.from(byId.values()).sort((a, b) => b.savedAt - a.savedAt);
  saveStudyVault(params.uid, nextList);
  return nextList;
}

export function saveSolutionNoteToVault(params: {
  uid: string | null | undefined;
  test: MockTest;
  examName: string;
  solution: GradedSolution;
  note: string;
}): SavedVaultQuestion[] {
  const existing = loadStudyVault(params.uid);
  const byId = new Map<string, SavedVaultQuestion>(existing.map((item) => [item.id, item]));
  const prev = byId.get(params.solution.id);
  const trimmed = params.note.trim();
  const { testNumber } = extractTestNumberAndLabel(params.test.title);
  const now = Date.now();

  if (prev) {
    byId.set(params.solution.id, {
      ...prev,
      note: trimmed || undefined,
      isBookmarked: trimmed ? true : prev.isBookmarked,
      savedAt: now,
    });
  } else if (trimmed) {
    byId.set(params.solution.id, {
      id: params.solution.id,
      testId: params.test.id,
      testTitle: params.test.title,
      testNumber,
      examId: params.test.examId,
      examName: params.examName,
      topic: params.solution.topic,
      prompt: params.solution.prompt,
      statements: params.solution.statements,
      options: params.solution.options,
      correctIndex: params.solution.correctIndex,
      lastSelectedOption: params.solution.selectedOption,
      explanation: params.solution.explanation,
      shortcutTip: params.solution.shortcutTip,
      source: 'bookmark',
      revisionTag: deriveSmartRevisionTag({
        outcome: params.solution.outcome,
        confidenceTag: params.solution.confidenceTag,
        timeSpentSeconds: params.solution.timeSpentSeconds,
      }),
      confidenceTag: params.solution.confidenceTag,
      timeSpentSeconds: params.solution.timeSpentSeconds,
      isBookmarked: true,
      isMistake: params.solution.outcome === 'incorrect',
      mastered: params.solution.outcome === 'correct',
      reviewCount: 0,
      nextReviewAt: now,
      note: trimmed,
      savedAt: now,
    });
  }

  const nextList = Array.from(byId.values()).sort((a, b) => b.savedAt - a.savedAt);
  saveStudyVault(params.uid, nextList);
  return nextList;
}

export function upsertCloudOverlayInVault(
  uid: string | null | undefined,
  overlay: SavedVaultQuestion
): SavedVaultQuestion[] {
  const existing = loadStudyVault(uid);
  const byId = new Map<string, SavedVaultQuestion>(existing.map((item) => [item.id, item]));
  byId.set(overlay.id, overlay);
  const next = Array.from(byId.values()).sort((a, b) => b.savedAt - a.savedAt);
  saveStudyVault(uid, next);
  return next;
}

export function updateVaultQuestionNote(
  uid: string | null | undefined,
  questionId: string,
  note: string,
  fallback?: Omit<SavedVaultQuestion, 'savedAt'>
): SavedVaultQuestion[] {
  const trimmed = note.trim();
  const existing = loadStudyVault(uid);
  const has = existing.some((item) => item.id === questionId);
  const now = Date.now();
  const list = has
    ? existing.map((item) =>
        item.id === questionId ? { ...item, note: trimmed || undefined, savedAt: now } : item
      )
    : fallback
    ? [{ ...fallback, note: trimmed || undefined, savedAt: now }, ...existing]
    : existing;
  saveStudyVault(uid, list);
  return list;
}

export function updateVaultQuestionRevisionTag(
  uid: string | null | undefined,
  questionId: string,
  revisionTag: RevisionTag,
  fallback?: Omit<SavedVaultQuestion, 'savedAt'>
): SavedVaultQuestion[] {
  const existing = loadStudyVault(uid);
  const has = existing.some((item) => item.id === questionId);
  const now = Date.now();
  const list = has
    ? existing.map((item) =>
        item.id === questionId
          ? {
              ...item,
              revisionTag,
              isBookmarked: item.isBookmarked || revisionTag === 'important',
              savedAt: now,
            }
          : item
      )
    : fallback
    ? [
        {
          ...fallback,
          revisionTag,
          isBookmarked: fallback.isBookmarked || revisionTag === 'important',
          savedAt: now,
        },
        ...existing,
      ]
    : existing;
  saveStudyVault(uid, list);
  return list;
}

export function toggleVaultQuestionBookmark(
  uid: string | null | undefined,
  questionId: string,
  fallback?: Omit<SavedVaultQuestion, 'savedAt'>
): SavedVaultQuestion[] {
  const existing = loadStudyVault(uid);
  const has = existing.some((item) => item.id === questionId);
  const now = Date.now();
  const list = has
    ? existing.map((item) =>
        item.id === questionId
          ? { ...item, isBookmarked: !item.isBookmarked, savedAt: now }
          : item
      )
    : fallback
    ? [{ ...fallback, isBookmarked: !fallback.isBookmarked, savedAt: now }, ...existing]
    : existing;
  saveStudyVault(uid, list);
  return list;
}

export function markVaultQuestionMastered(
  uid: string | null | undefined,
  questionId: string,
  mastered: boolean,
  fallback?: Omit<SavedVaultQuestion, 'savedAt'>
): SavedVaultQuestion[] {
  const existing = loadStudyVault(uid);
  const has = existing.some((item) => item.id === questionId);
  const now = Date.now();
  const list = has
    ? existing.map((item) => {
        if (item.id !== questionId) return item;
        const nextCount = (item.reviewCount ?? 0) + 1;
        return {
          ...item,
          mastered,
          reviewCount: nextCount,
          nextReviewAt: computeNextReviewAt(nextCount, mastered, now),
          savedAt: now,
        };
      })
    : fallback
    ? [
        {
          ...fallback,
          mastered,
          reviewCount: 1,
          nextReviewAt: computeNextReviewAt(1, mastered, now),
          savedAt: now,
        },
        ...existing,
      ]
    : existing;
  saveStudyVault(uid, list);
  return list;
}

export function markVaultQuestionReviewed(
  uid: string | null | undefined,
  questionId: string,
  fallback?: Omit<SavedVaultQuestion, 'savedAt'>
): SavedVaultQuestion[] {
  const existing = loadStudyVault(uid);
  const has = existing.some((item) => item.id === questionId);
  const now = Date.now();
  const list = has
    ? existing.map((item) => {
        if (item.id !== questionId) return item;
        const nextCount = (item.reviewCount ?? 0) + 1;
        return {
          ...item,
          reviewCount: nextCount,
          nextReviewAt: computeNextReviewAt(nextCount, Boolean(item.mastered), now),
          savedAt: now,
        };
      })
    : fallback
    ? [
        {
          ...fallback,
          reviewCount: 1,
          nextReviewAt: computeNextReviewAt(1, Boolean(fallback.mastered), now),
          savedAt: now,
        },
        ...existing,
      ]
    : existing;
  saveStudyVault(uid, list);
  return list;
}

export function removeVaultQuestion(
  uid: string | null | undefined,
  questionId: string
): SavedVaultQuestion[] {
  const list = loadStudyVault(uid).filter((item) => item.id !== questionId);
  saveStudyVault(uid, list);
  return list;
}

export function saveExamDraft(uid: string | null | undefined, draft: ExamSessionDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(draftKey(uid, draft.testId, draft.mode), JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadExamDraft(
  uid: string | null | undefined,
  testId: string,
  mode: ExamMode
): ExamSessionDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(draftKey(uid, testId, mode));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ExamSessionDraft;
    // Expire drafts older than 24 hours
    if (!parsed || Date.now() - (parsed.updatedAt || 0) > 24 * 60 * 60 * 1000) {
      window.localStorage.removeItem(draftKey(uid, testId, mode));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function listActiveExamDrafts(uid: string | null | undefined): ExamSessionDraft[] {
  if (typeof window === 'undefined') return [];
  const prefix = draftPrefix(uid);
  const results: ExamSessionDraft[] = [];
  const now = Date.now();
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as ExamSessionDraft;
        if (!parsed || !parsed.testId || now - (parsed.updatedAt || 0) > 24 * 60 * 60 * 1000) {
          continue;
        }
        const answeredCount = Object.keys(parsed.answers || {}).length;
        if (answeredCount > 0 || (parsed.elapsedSeconds || 0) >= 3) {
          results.push(parsed);
        }
      } catch {
        // Ignore malformed entries
      }
    }
  } catch {
    return [];
  }
  return results.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function clearExamDraft(
  uid: string | null | undefined,
  testId: string,
  mode: ExamMode
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(draftKey(uid, testId, mode));
  } catch {
    // Ignore
  }
}

export function clearAllExamDraftsForTest(
  uid: string | null | undefined,
  testId: string
): void {
  clearExamDraft(uid, testId, 'timed');
  clearExamDraft(uid, testId, 'practice');
}

const SUBMITTED_SESSIONS_KEY = 'sv_submitted_attempt_sessions_v1';
const LAST_RESULT_CACHE_KEY = 'sv_last_graded_result_v1';

export function markAttemptSessionLocked(sessionKey: string, attemptId: string): void {
  if (typeof window === 'undefined' || !sessionKey) return;
  try {
    const raw = window.sessionStorage.getItem(SUBMITTED_SESSIONS_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[sessionKey] = attemptId;
    window.sessionStorage.setItem(SUBMITTED_SESSIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getLockedAttemptIdForSession(sessionKey: string | undefined): string | null {
  if (typeof window === 'undefined' || !sessionKey) return null;
  try {
    const raw = window.sessionStorage.getItem(SUBMITTED_SESSIONS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[sessionKey] || null;
  } catch {
    return null;
  }
}

const RESULT_SNAPSHOT_INDEX_KEY = `${LAST_RESULT_CACHE_KEY}_idx`;
const MAX_PERSISTED_RESULT_SNAPSHOTS = 5;

export function cacheSubmittedResultSnapshot(
  attemptKey: string,
  snapshot: { test: MockTest; result: GradedResult }
): void {
  if (typeof window === 'undefined' || !attemptKey) return;
  const storageKey = `${LAST_RESULT_CACHE_KEY}_${attemptKey}`;
  const serialized = JSON.stringify(snapshot);
  try {
    window.sessionStorage.setItem(storageKey, serialized);
  } catch {
    // Ignore sessionStorage quota errors
  }
  try {
    const rawIdx = window.localStorage.getItem(RESULT_SNAPSHOT_INDEX_KEY);
    const parsedIdx = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
    const nextIdx = [attemptKey, ...parsedIdx.filter((k) => k !== attemptKey)];
    while (nextIdx.length > MAX_PERSISTED_RESULT_SNAPSHOTS) {
      const removed = nextIdx.pop();
      if (removed) window.localStorage.removeItem(`${LAST_RESULT_CACHE_KEY}_${removed}`);
    }
    window.localStorage.setItem(storageKey, serialized);
    window.localStorage.setItem(RESULT_SNAPSHOT_INDEX_KEY, JSON.stringify(nextIdx));
  } catch {
    // Ignore localStorage quota errors
  }
}

export function loadSubmittedResultSnapshot(
  attemptKey: string
): { test: MockTest; result: GradedResult } | null {
  if (typeof window === 'undefined' || !attemptKey) return null;
  const storageKey = `${LAST_RESULT_CACHE_KEY}_${attemptKey}`;
  try {
    const sessionRaw = window.sessionStorage.getItem(storageKey);
    if (sessionRaw) return JSON.parse(sessionRaw) as { test: MockTest; result: GradedResult };
  } catch {
    // Fall through to localStorage
  }
  try {
    const localRaw = window.localStorage.getItem(storageKey);
    if (localRaw) return JSON.parse(localRaw) as { test: MockTest; result: GradedResult };
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function buildSummaryResultFromAttempt(
  attempt: {
    id: string;
    score: number;
    maxScore: number;
    correctCount: number;
    incorrectCount: number;
    skippedCount: number;
    accuracyPct: number;
    percentile: number;
    durationSeconds: number;
  },
  test: MockTest
): GradedResult {
  const totalQ = Math.max(1, attempt.correctCount + attempt.incorrectCount + attempt.skippedCount);
  const attempted = Math.max(0, attempt.correctCount + attempt.incorrectCount);
  const positiveMarks = test.positiveMarks ?? 1;
  const negativeMarks = test.negativeMarks ?? 0;
  const maxScore = attempt.maxScore || Number((totalQ * positiveMarks).toFixed(2));
  const expectedCutoff = Number((test.expectedCutoff ?? maxScore * 0.6).toFixed(2));
  const avgTimePerQuestion = attempted > 0 ? Math.round(attempt.durationSeconds / attempted) : 0;

  return {
    attemptId: attempt.id,
    score: attempt.score,
    maxScore,
    positiveMarks,
    negativeMarks,
    expectedCutoff,
    clearedCutoff: attempt.score >= expectedCutoff,
    correctCount: attempt.correctCount,
    incorrectCount: attempt.incorrectCount,
    skippedCount: attempt.skippedCount,
    accuracyPct: attempt.accuracyPct,
    durationSeconds: attempt.durationSeconds,
    avgTimePerQuestion,
    topperAvgTimePerQuestion: Math.max(15, Math.round(avgTimePerQuestion * 0.78)),
    avgTimeCorrect: avgTimePerQuestion,
    avgTimeIncorrect: avgTimePerQuestion,
    tabSwitches: 0,
    timeTraps: [],
    rank: Math.max(1, Math.round((100 - Math.min(99, attempt.percentile)) * 10)),
    totalCandidates: 1000,
    percentile: attempt.percentile,
    averageScore: Number((maxScore * 0.52).toFixed(2)),
    topperScore: Number(Math.max(attempt.score, maxScore * 0.9).toFixed(2)),
    usesLiveBenchmarks: false,
    topicPerformance: [],
    weakAreas: [],
    solutions: [],
  };
}

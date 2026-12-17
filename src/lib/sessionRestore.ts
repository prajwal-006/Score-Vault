import type {
  AppRoute,
  Exam,
  ExamMode,
  MockTest,
  UserLastSessionState,
} from '../types/platform';
import { listActiveExamDrafts, type ExamSessionDraft } from './studyVault';

export interface SessionResumeSnapshot {
  lastVisitedRoute: string;
  activeExamId?: string;
  inProgressAttemptId?: string;
  inProgressMode?: ExamMode;
  activeTestTitle?: string;
  activeMode?: ExamMode;
  answeredCount?: number;
  remainingSeconds?: number;
  lastActiveAt: number;
}

const SESSION_KEY_PREFIX = 'sv_session_resume_v2_';

function storageKey(uid: string | null | undefined): string {
  return `${SESSION_KEY_PREFIX}${uid || 'guest'}`;
}

export function serializeRoute(route: AppRoute): string {
  switch (route.view) {
    case 'home':
      return '/home';
    case 'exam':
      return `/exam/${route.examId}${route.initialTab ? `?tab=${route.initialTab}` : ''}`;
    case 'runner':
      return `/runner/${route.testId}?mode=${route.mode}`;
    case 'blitz':
      return `/blitz/${route.testId}`;
    case 'analysis':
      return `/analysis/${route.testId}`;
    case 'passes':
      return '/passes';
    case 'history':
      return '/history';
    case 'revision':
      return '/revision';
    case 'progress':
      return '/progress';
    case 'active_recall':
      return route.examId
        ? `/active-recall/${encodeURIComponent(route.examId)}`
        : '/active-recall';
    case 'planner':
      return '/planner';
    case 'faq':
      return '/faq';
    case 'feedback':
      return '/feedback';
    case 'settings':
      return '/settings';
    case 'profile':
      return '/profile';
    case 'refer':
      return '/refer';
    case 'legal':
      return `/legal/${route.section || 'terms'}`;
    case 'admin':
      return '/admin';
    default:
      return '/home';
  }
}

export function saveResumeSnapshot(
  uid: string | null | undefined,
  partial: Partial<SessionResumeSnapshot>
): SessionResumeSnapshot {
  const existing = loadResumeSnapshot(uid);
  const modeVal =
    partial.inProgressMode ?? partial.activeMode ?? existing?.inProgressMode ?? existing?.activeMode;
  const merged: SessionResumeSnapshot = {
    lastVisitedRoute: partial.lastVisitedRoute ?? existing?.lastVisitedRoute ?? '/home',
    activeExamId: partial.activeExamId !== undefined ? partial.activeExamId : existing?.activeExamId,
    inProgressAttemptId:
      partial.inProgressAttemptId !== undefined
        ? partial.inProgressAttemptId
        : existing?.inProgressAttemptId,
    inProgressMode: modeVal,
    activeMode: modeVal,
    activeTestTitle:
      partial.activeTestTitle !== undefined ? partial.activeTestTitle : existing?.activeTestTitle,
    answeredCount:
      partial.answeredCount !== undefined ? partial.answeredCount : existing?.answeredCount,
    remainingSeconds:
      partial.remainingSeconds !== undefined
        ? partial.remainingSeconds
        : existing?.remainingSeconds,
    lastActiveAt: Date.now(),
  };

  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(merged));
    if (uid) {
      localStorage.setItem(storageKey('guest'), JSON.stringify(merged));
    }
  } catch {
    // Ignore storage quota errors
  }

  return merged;
}

export function loadResumeSnapshot(uid: string | null | undefined): SessionResumeSnapshot | null {
  try {
    const raw =
      localStorage.getItem(storageKey(uid)) ||
      (uid ? localStorage.getItem(storageKey('guest')) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionResumeSnapshot;
    if (!parsed || typeof parsed !== 'object' || !parsed.lastVisitedRoute) return null;
    if (Date.now() - (parsed.lastActiveAt || 0) > 14 * 24 * 60 * 60 * 1000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearInProgressResume(uid: string | null | undefined): void {
  const existing = loadResumeSnapshot(uid);
  if (!existing) return;
  saveResumeSnapshot(uid, {
    inProgressAttemptId: '',
    activeTestTitle: '',
    answeredCount: 0,
    remainingSeconds: 0,
  });
}

export interface ResolvedResumeTarget {
  kind: 'in_progress_test' | 'recent_exam';
  title: string;
  subtitle: string;
  testId?: string;
  examId?: string;
  mode?: ExamMode;
  answeredCount?: number;
  remainingSeconds?: number;
  updatedAt: number;
}

export function resolveResumeTarget(params: {
  uid: string | null | undefined;
  remote?: UserLastSessionState | null;
  local?: SessionResumeSnapshot | null;
  exams: Exam[];
  tests: MockTest[];
}): ResolvedResumeTarget | null {
  const { uid, remote, local, exams, tests } = params;
  const drafts: ExamSessionDraft[] = listActiveExamDrafts(uid);
  if (drafts.length > 0) {
    const latestDraft = drafts[0];
    const matchedTest = tests.find((t) => t.id === latestDraft.testId);
    if (matchedTest) {
      const answeredCount = Object.values(latestDraft.answers || {}).filter(
        (v) => v !== null && v !== undefined
      ).length;
      const minsLeft = Math.max(1, Math.ceil((latestDraft.secondsLeft || 0) / 60));
      return {
        kind: 'in_progress_test',
        title: matchedTest.title,
        subtitle: `${answeredCount}/${matchedTest.questionCount} answered • ~${minsLeft} min remaining`,
        testId: matchedTest.id,
        examId: matchedTest.examId,
        mode: latestDraft.mode || 'timed',
        answeredCount,
        remainingSeconds: latestDraft.secondsLeft,
        updatedAt: latestDraft.updatedAt,
      };
    }
  }

  const localSnap = local !== undefined ? local : loadResumeSnapshot(uid);
  const chosen: Partial<SessionResumeSnapshot> | null =
    localSnap && remote
      ? (localSnap.lastActiveAt || 0) >= (remote.lastActiveAt || 0)
        ? localSnap
        : remote
      : localSnap || remote || null;

  if (!chosen) return null;

  if (chosen.inProgressAttemptId) {
    const matchedTest = tests.find((t) => t.id === chosen.inProgressAttemptId);
    if (matchedTest) {
      return {
        kind: 'in_progress_test',
        title: chosen.activeTestTitle || matchedTest.title,
        subtitle:
          chosen.answeredCount && chosen.answeredCount > 0
            ? `${chosen.answeredCount} questions saved • Resume right where you left off`
            : 'In-progress mock test ready to resume',
        testId: matchedTest.id,
        examId: matchedTest.examId,
        mode: chosen.inProgressMode || chosen.activeMode || 'timed',
        answeredCount: chosen.answeredCount,
        remainingSeconds: chosen.remainingSeconds,
        updatedAt: chosen.lastActiveAt || Date.now(),
      };
    }
  }

  if (chosen.activeExamId) {
    const matchedExam = exams.find((e) => e.id === chosen.activeExamId);
    if (matchedExam) {
      return {
        kind: 'recent_exam',
        title: matchedExam.name,
        subtitle: 'Pick up right inside your last visited exam series',
        examId: matchedExam.id,
        updatedAt: chosen.lastActiveAt || Date.now(),
      };
    }
  }

  return null;
}

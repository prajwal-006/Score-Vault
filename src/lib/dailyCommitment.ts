import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import type {
  ActiveRecallGame,
  ActiveRecallPlayRecord,
  TestAttempt,
  UpscTreeNode,
  UserProfile,
} from '../types/platform';
import { db } from './firebase';

export interface DailyCommitmentSettings {
  dailyTestTarget: number; // 1..5
  dailyRecallTarget: number; // 1..5
  studySlotLabel: string; // e.g. '08:00 AM'
  pledgedTestId?: string;
  pledgedTestTitle?: string;
  pledgedForDate?: string; // YYYY-MM-DD
}

export type DayDisciplineStatus =
  | 'both'
  | 'test_only'
  | 'recall_only'
  | 'missed'
  | 'today_pending';

export interface DisciplineDayEntry {
  dateKey: string; // YYYY-MM-DD
  weekdayShort: string; // Mon, Tue...
  dayNumber: number;
  testsCount: number;
  recallsCount: number;
  status: DayDisciplineStatus;
  isToday: boolean;
}

export interface DailyCommitmentSnapshot {
  todayKey: string;
  settings: DailyCommitmentSettings;
  todayTestsDone: number;
  todayRecallsDone: number;
  dailyTestTarget: number;
  dailyRecallTarget: number;
  testGoalDone: boolean;
  recallGoalDone: boolean;
  allTodayDone: boolean;
  streakDays: number;
  longestStreakDays: number;
  streakAtRisk: boolean;
  activeDaysLast30: number;
  bothDoneDaysLast30: number;
  consistencyPct30: number;
  last7Days: DisciplineDayEntry[];
  last30Days: DisciplineDayEntry[];
}

export interface RecallReviewStatus {
  game: ActiveRecallGame;
  status: 'due' | 'fresh' | 'mastered';
  lastScorePct: number | null;
  lastPlayedAtMs: number | null;
  daysUntilDue: number; // <= 0 means due now
  intervalDays: number;
  label: string;
}

export interface RecallReviewQueue {
  dueToday: RecallReviewStatus[];
  fresh: RecallReviewStatus[];
  mastered: RecallReviewStatus[];
  statusByGameId: Map<string, RecallReviewStatus>;
  nextRecommendedGame: ActiveRecallGame | null;
}

export const DEFAULT_COMMITMENT_SETTINGS: DailyCommitmentSettings = {
  dailyTestTarget: 1,
  dailyRecallTarget: 1,
  studySlotLabel: '08:00 AM',
};

export const STUDY_SLOT_OPTIONS = [
  '06:00 AM',
  '07:30 AM',
  '09:00 AM',
  '02:00 PM',
  '06:00 PM',
  '09:00 PM',
];

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTomorrowDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return toLocalDateKey(d);
}

function settingsStorageKey(userId?: string | null): string {
  return `sv_daily_commitment_v1_${userId || 'guest'}`;
}

export function loadDailyCommitmentSettings(
  userId?: string | null
): DailyCommitmentSettings {
  try {
    const raw = window.localStorage.getItem(settingsStorageKey(userId));
    if (!raw) return DEFAULT_COMMITMENT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<DailyCommitmentSettings>;
    return {
      dailyTestTarget: Math.max(1, Math.min(5, Math.round(Number(parsed.dailyTestTarget) || 1))),
      dailyRecallTarget: Math.max(1, Math.min(5, Math.round(Number(parsed.dailyRecallTarget) || 1))),
      studySlotLabel:
        typeof parsed.studySlotLabel === 'string' && parsed.studySlotLabel.trim()
          ? parsed.studySlotLabel.trim().slice(0, 20)
          : DEFAULT_COMMITMENT_SETTINGS.studySlotLabel,
      pledgedTestId:
        typeof parsed.pledgedTestId === 'string' ? parsed.pledgedTestId.slice(0, 128) : undefined,
      pledgedTestTitle:
        typeof parsed.pledgedTestTitle === 'string'
          ? parsed.pledgedTestTitle.slice(0, 140)
          : undefined,
      pledgedForDate:
        typeof parsed.pledgedForDate === 'string'
          ? parsed.pledgedForDate.slice(0, 10)
          : undefined,
    };
  } catch {
    return DEFAULT_COMMITMENT_SETTINGS;
  }
}

export function saveDailyCommitmentSettings(
  userId: string | null | undefined,
  next: DailyCommitmentSettings
): DailyCommitmentSettings {
  const clean: DailyCommitmentSettings = {
    dailyTestTarget: Math.max(1, Math.min(5, Math.round(Number(next.dailyTestTarget) || 1))),
    dailyRecallTarget: Math.max(1, Math.min(5, Math.round(Number(next.dailyRecallTarget) || 1))),
    studySlotLabel:
      (next.studySlotLabel || DEFAULT_COMMITMENT_SETTINGS.studySlotLabel).trim().slice(0, 20),
    ...(next.pledgedTestId ? { pledgedTestId: next.pledgedTestId.slice(0, 128) } : {}),
    ...(next.pledgedTestTitle ? { pledgedTestTitle: next.pledgedTestTitle.slice(0, 140) } : {}),
    ...(next.pledgedForDate ? { pledgedForDate: next.pledgedForDate.slice(0, 10) } : {}),
  };
  try {
    window.localStorage.setItem(settingsStorageKey(userId), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function lockTomorrowTestCommitment(
  userId: string | null | undefined,
  testId: string,
  testTitle: string
): DailyCommitmentSettings {
  const current = loadDailyCommitmentSettings(userId);
  return saveDailyCommitmentSettings(userId, {
    ...current,
    pledgedTestId: testId,
    pledgedTestTitle: testTitle,
    pledgedForDate: getTomorrowDateKey(),
  });
}

export function clearPledgedTestCommitment(
  userId: string | null | undefined
): DailyCommitmentSettings {
  const current = loadDailyCommitmentSettings(userId);
  return saveDailyCommitmentSettings(userId, {
    dailyTestTarget: current.dailyTestTarget,
    dailyRecallTarget: current.dailyRecallTarget,
    studySlotLabel: current.studySlotLabel,
  });
}

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Computes a unified daily commitment & streak snapshot combining BOTH
 * Test Series attempts and Active Recall completions.
 */
export function computeDailyCommitmentSnapshot(
  attempts: TestAttempt[],
  recallHistory: ActiveRecallPlayRecord[],
  userId?: string | null,
  profile?: UserProfile | null,
  overrideSettings?: DailyCommitmentSettings
): DailyCommitmentSnapshot {
  const settings = overrideSettings ?? loadDailyCommitmentSettings(userId);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = toLocalDateKey(today);

  const testsByDay = new Map<string, number>();
  for (const a of attempts) {
    const dt = a.completedAt?.toDate?.();
    if (!dt) continue;
    const key = toLocalDateKey(dt);
    testsByDay.set(key, (testsByDay.get(key) || 0) + 1);
  }

  const recallsByDay = new Map<string, number>();
  for (const r of recallHistory) {
    if (!r.completedAtMs || !Number.isFinite(r.completedAtMs)) continue;
    const key = toLocalDateKey(new Date(r.completedAtMs));
    recallsByDay.set(key, (recallsByDay.get(key) || 0) + 1);
  }

  const activeDayKeys = new Set<string>([...testsByDay.keys(), ...recallsByDay.keys()]);

  // Current streak (counting today or yesterday as anchor)
  const cursor = new Date(today);
  let streakDays = 0;
  const hasTodayActivity = activeDayKeys.has(todayKey);
  if (!hasTodayActivity) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDayKeys.has(toLocalDateKey(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Longest streak across all recorded history
  const sortedActiveKeys = Array.from(activeDayKeys).sort();
  let longestComputed = streakDays;
  let run = 0;
  let prevMs: number | null = null;
  for (const key of sortedActiveKeys) {
    const [y, m, d] = key.split('-').map(Number);
    const ms = new Date(y, m - 1, d).getTime();
    if (prevMs !== null && Math.round((ms - prevMs) / 86_400_000) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestComputed) longestComputed = run;
    prevMs = ms;
  }
  const longestStreakDays = Math.max(
    longestComputed,
    Number(profile?.longestStreakDays) || 0
  );

  // Build last 30 days ledger
  const last30Days: DisciplineDayEntry[] = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const dateKey = toLocalDateKey(d);
    const testsCount = testsByDay.get(dateKey) || 0;
    const recallsCount = recallsByDay.get(dateKey) || 0;
    const isToday = offset === 0;

    let status: DayDisciplineStatus = 'missed';
    if (testsCount > 0 && recallsCount > 0) status = 'both';
    else if (testsCount > 0) status = 'test_only';
    else if (recallsCount > 0) status = 'recall_only';
    else if (isToday) status = 'today_pending';

    last30Days.push({
      dateKey,
      weekdayShort: WEEKDAYS_SHORT[d.getDay()],
      dayNumber: d.getDate(),
      testsCount,
      recallsCount,
      status,
      isToday,
    });
  }

  const last7Days = last30Days.slice(-7);
  const activeDaysLast30 = last30Days.filter(
    (d) => d.testsCount > 0 || d.recallsCount > 0
  ).length;
  const bothDoneDaysLast30 = last30Days.filter((d) => d.status === 'both').length;
  const consistencyPct30 = Math.round((activeDaysLast30 / 30) * 100);

  const todayTestsDone = testsByDay.get(todayKey) || 0;
  const todayRecallsDone = recallsByDay.get(todayKey) || 0;
  const testGoalDone = todayTestsDone >= settings.dailyTestTarget;
  const recallGoalDone = todayRecallsDone >= settings.dailyRecallTarget;
  const allTodayDone = testGoalDone && recallGoalDone;
  const streakAtRisk = streakDays > 0 && !hasTodayActivity;

  return {
    todayKey,
    settings,
    todayTestsDone,
    todayRecallsDone,
    dailyTestTarget: settings.dailyTestTarget,
    dailyRecallTarget: settings.dailyRecallTarget,
    testGoalDone,
    recallGoalDone,
    allTodayDone,
    streakDays,
    longestStreakDays,
    streakAtRisk,
    activeDaysLast30,
    bothDoneDaysLast30,
    consistencyPct30,
    last7Days,
    last30Days,
  };
}

/**
 * Spaced-repetition scheduler for Active Recall games:
 * - Score < 70%  -> review in 1 day
 * - Score 70-89% -> review in 3 days
 * - Score >= 90% -> review in 7 days
 * - Never played -> fresh (ready to start)
 */
export function computeRecallReviewQueue(
  games: ActiveRecallGame[],
  recallHistory: ActiveRecallPlayRecord[]
): RecallReviewQueue {
  const latestByGame = new Map<string, ActiveRecallPlayRecord>();
  for (const rec of recallHistory) {
    const existing = latestByGame.get(rec.gameId);
    if (!existing || rec.completedAtMs > existing.completedAtMs) {
      latestByGame.set(rec.gameId, rec);
    }
  }

  const now = Date.now();
  const dueToday: RecallReviewStatus[] = [];
  const fresh: RecallReviewStatus[] = [];
  const mastered: RecallReviewStatus[] = [];
  const statusByGameId = new Map<string, RecallReviewStatus>();

  for (const game of games) {
    const latest = latestByGame.get(game.id);
    if (!latest) {
      const item: RecallReviewStatus = {
        game,
        status: 'fresh',
        lastScorePct: null,
        lastPlayedAtMs: null,
        daysUntilDue: 0,
        intervalDays: 0,
        label: 'Not started',
      };
      fresh.push(item);
      statusByGameId.set(game.id, item);
      continue;
    }

    const score = Math.max(0, Math.min(100, Math.round(latest.scorePct)));
    const intervalDays = score < 70 ? 1 : score < 90 ? 3 : 7;
    const elapsedDays = (now - latest.completedAtMs) / 86_400_000;
    const remaining = Math.ceil(intervalDays - elapsedDays);

    if (remaining <= 0) {
      const overdue = Math.abs(remaining);
      const item: RecallReviewStatus = {
        game,
        status: 'due',
        lastScorePct: score,
        lastPlayedAtMs: latest.completedAtMs,
        daysUntilDue: remaining,
        intervalDays,
        label:
          overdue >= 2
            ? `Due (${overdue}d overdue) · Last ${score}%`
            : `Due today · Last ${score}%`,
      };
      dueToday.push(item);
      statusByGameId.set(game.id, item);
    } else {
      const item: RecallReviewStatus = {
        game,
        status: 'mastered',
        lastScorePct: score,
        lastPlayedAtMs: latest.completedAtMs,
        daysUntilDue: remaining,
        intervalDays,
        label: `Locked ${score}% · Review in ${remaining}d`,
      };
      mastered.push(item);
      statusByGameId.set(game.id, item);
    }
  }

  // Sort due items: lowest score first, then oldest review first
  dueToday.sort(
    (a, b) =>
      (a.lastScorePct ?? 100) - (b.lastScorePct ?? 100) ||
      (a.lastPlayedAtMs ?? 0) - (b.lastPlayedAtMs ?? 0)
  );

  const nextRecommendedGame =
    dueToday[0]?.game ?? fresh[0]?.game ?? mastered[0]?.game ?? null;

  return {
    dueToday,
    fresh,
    mastered,
    statusByGameId,
    nextRecommendedGame,
  };
}

/**
 * Finds the best next unattempted test node inside a tree (or globally),
 * honoring a student's pledged test if it exists and hasn't been done today.
 */
export function pickNextPendingTestNode(
  nodes: UpscTreeNode[],
  attempts: TestAttempt[],
  options?: {
    scopeNodeId?: string;
    pledgedTestId?: string;
    pledgedForDate?: string;
    isAdmin?: boolean;
  }
): UpscTreeNode | null {
  const visibleNodes = nodes.filter((n) => options?.isAdmin || n.isPublished !== false);
  const testNodes = visibleNodes.filter(
    (n) => n.nodeType === 'test' && (n.questions?.length || 0) > 0
  );
  if (testNodes.length === 0) return null;

  const todayKey = toLocalDateKey();
  const completedTodayIds = new Set<string>();
  const completedEverIds = new Set<string>();
  for (const a of attempts) {
    completedEverIds.add(a.testId);
    const dt = a.completedAt?.toDate?.();
    if (dt && toLocalDateKey(dt) === todayKey) {
      completedTodayIds.add(a.testId);
    }
  }

  // If scoped to a specific branch, collect only descendant test nodes
  let pool = testNodes;
  if (options?.scopeNodeId) {
    const childrenMap = new Map<string, UpscTreeNode[]>();
    for (const n of visibleNodes) {
      const list = childrenMap.get(n.parentId) || [];
      list.push(n);
      childrenMap.set(n.parentId, list);
    }
    const scoped: UpscTreeNode[] = [];
    const visited = new Set<string>();
    const queue = [options.scopeNodeId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      const kids = (childrenMap.get(id) || []).sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
      );
      for (const k of kids) {
        if (k.nodeType === 'test' && (k.questions?.length || 0) > 0) {
          scoped.push(k);
        } else {
          queue.push(k.id);
        }
      }
    }
    if (scoped.length > 0) pool = scoped;
  }

  // 1. Honor pledged test if due today (or earlier) and not already completed today
  if (
    options?.pledgedTestId &&
    (!options.pledgedForDate || options.pledgedForDate <= todayKey) &&
    !completedTodayIds.has(options.pledgedTestId)
  ) {
    const pledged = pool.find((t) => t.id === options.pledgedTestId);
    if (pledged) return pledged;
  }

  // 2. First unattempted test in sorted order
  const sortedPool = [...pool].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
  );
  const unattempted = sortedPool.find((t) => !completedEverIds.has(t.id));
  if (unattempted) return unattempted;

  // 3. Otherwise any test not taken today
  const notToday = sortedPool.find((t) => !completedTodayIds.has(t.id));
  return notToday ?? sortedPool[0] ?? null;
}

/**
 * Persists daily streak & quest progress to /users/{uid} using ONLY fields
 * strictly permitted by firestore.rules Action 1 (no extra rules changes needed).
 */
export async function syncDailyCommitmentToProfile(
  userId: string | null | undefined,
  snapshot: DailyCommitmentSnapshot,
  profile?: UserProfile | null
): Promise<void> {
  if (!userId || !profile) return;
  const target = Math.max(1, snapshot.dailyTestTarget + snapshot.dailyRecallTarget);
  const solved = Math.min(100, snapshot.todayTestsDone + snapshot.todayRecallsDone);
  const longest = Math.max(snapshot.longestStreakDays, snapshot.streakDays);

  // Skip no-op writes to conserve Firestore write quota
  if (
    profile.currentStreakDays === snapshot.streakDays &&
    profile.longestStreakDays === longest &&
    profile.lastActiveDate === snapshot.todayKey &&
    profile.dailyQuestProgress?.date === snapshot.todayKey &&
    profile.dailyQuestProgress?.solved === solved &&
    profile.dailyQuestProgress?.target === target
  ) {
    return;
  }

  try {
    await updateDoc(doc(db, 'users', userId), {
      currentStreakDays: Math.max(0, Math.min(3650, Math.round(snapshot.streakDays))),
      longestStreakDays: Math.max(0, Math.min(3650, Math.round(longest))),
      lastActiveDate: snapshot.todayKey,
      dailyQuestProgress: {
        date: snapshot.todayKey,
        solved,
        target,
      },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking background sync — ignore transient permission/offline issues
  }
}

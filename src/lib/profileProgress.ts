import {
  EXAM_CATEGORY_LABELS,
  type Exam,
  type MockTest,
  type TestAttempt,
  type UpscTreeNode,
} from '../types/platform';

export interface CourseProgressRow {
  key: string;
  title: string;
  takenCount: number;
  totalCount: number;
  remainingCount: number;
  isComplete: boolean;
  lastAttemptMs: number;
}

export interface CourseProgressSummary {
  totalTaken: number;
  totalAvailable: number;
  overallRemaining: number;
  courses: CourseProgressRow[];
}

export interface StreakDayStamp {
  dayKey: string;
  weekdayShort: string;
  dayNum: number;
  studied: boolean;
  isToday: boolean;
}

export interface StudyStreakSummary {
  currentStreakDays: number;
  longestStreakDays: number;
  totalActiveDays: number;
  studiedToday: boolean;
  last7Days: StreakDayStamp[];
  milestoneStartDays: number;
  nextMilestoneDays: number;
  daysToNextMilestone: number;
}

export interface AccountabilityPrefs {
  weeklyGoalTests: number;
  targetExamName: string;
  targetExamDate: string; // YYYY-MM-DD or ''
  pledgeSignedAt: string | null; // ISO date string YYYY-MM-DD or null
}

const STREAK_MILESTONES = [3, 7, 14, 21, 30, 60, 100, 180, 365];
const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractAttemptDate(attempt: TestAttempt): Date | null {
  const raw = attempt.completedAt as unknown;
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (typeof raw === 'object' && raw !== null && 'toDate' in raw && typeof (raw as { toDate: () => Date }).toDate === 'function') {
    const dt = (raw as { toDate: () => Date }).toDate();
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const dt = new Date(raw);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  if (typeof raw === 'string') {
    const dt = new Date(raw);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  return null;
}

function normalizeCourseKey(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function resolveUpscRootTitle(node: UpscTreeNode, nodesById: Map<string, UpscTreeNode>): string {
  let cursor: UpscTreeNode | undefined = node;
  const visited = new Set<string>();
  let topNonBoard: UpscTreeNode = node;

  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    if (cursor.nodeType !== 'board') {
      topNonBoard = cursor;
    }
    if (!cursor.parentId) break;
    const parent = nodesById.get(cursor.parentId);
    if (!parent || parent.nodeType === 'board') break;
    cursor = parent;
  }

  return topNonBoard.title?.trim() || 'General Exams';
}

function resolveLegacyRootTitle(examId: string, examsById: Map<string, Exam>, fallbackCategory?: string): string {
  let cursor = examsById.get(examId);
  const visited = new Set<string>();
  let topExam: Exam | undefined = cursor;

  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    topExam = cursor;
    if (!cursor.parentId) break;
    const parent = examsById.get(cursor.parentId);
    if (!parent) break;
    cursor = parent;
  }

  if (topExam?.name?.trim()) return topExam.name.trim();
  if (fallbackCategory && fallbackCategory in EXAM_CATEGORY_LABELS) {
    return EXAM_CATEGORY_LABELS[fallbackCategory as keyof typeof EXAM_CATEGORY_LABELS];
  }
  if (fallbackCategory?.trim()) return fallbackCategory.trim();
  return 'Other Exams';
}

function hasAnyLoadedContent(nodes: UpscTreeNode[]): boolean {
  return nodes.some(
    (n) =>
      n.nodeType === 'test' &&
      ((Array.isArray(n.questions) && n.questions.length > 0) ||
        (Array.isArray(n.mainsPrompts) && n.mainsPrompts.length > 0))
  );
}

function isPlayableUpscNode(node: UpscTreeNode, requireContent: boolean): boolean {
  if (node.nodeType !== 'test') return false;
  if (node.isPublished === false) return false;
  if (!requireContent) return true;
  const hasQuestions = Array.isArray(node.questions) && node.questions.length > 0;
  const hasMains = Array.isArray(node.mainsPrompts) && node.mainsPrompts.length > 0;
  return hasQuestions || hasMains;
}

export function computeCourseTestProgress(
  userAttempts: TestAttempt[],
  exams: Exam[] = [],
  tests: MockTest[] = [],
  upscNodes: UpscTreeNode[] = []
): CourseProgressSummary {
  const nodesById = new Map(upscNodes.map((n) => [n.id, n]));
  const examsById = new Map(exams.map((e) => [e.id, e]));
  const requireContent = hasAnyLoadedContent(upscNodes);

  const buckets = new Map<
    string,
    { title: string; allTestIds: Set<string>; takenTestIds: Set<string>; lastAttemptMs: number }
  >();
  const testIdToBucketKey = new Map<string, string>();

  const ensureBucket = (rawTitle: string) => {
    const cleanTitle = rawTitle.trim() || 'General Exams';
    const key = normalizeCourseKey(cleanTitle);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        title: cleanTitle,
        allTestIds: new Set<string>(),
        takenTestIds: new Set<string>(),
        lastAttemptMs: 0,
      };
      buckets.set(key, bucket);
    }
    return { key, bucket };
  };

  // 1) Count published tests from hierarchical course tree
  for (const node of upscNodes) {
    if (!isPlayableUpscNode(node, requireContent)) continue;
    const title = resolveUpscRootTitle(node, nodesById);
    const { key, bucket } = ensureBucket(title);
    bucket.allTestIds.add(node.id);
    testIdToBucketKey.set(node.id, key);
  }

  // 2) Count published legacy mock tests not already represented in upscNodes
  for (const test of tests) {
    if (!test.isPublished) continue;
    if (testIdToBucketKey.has(test.id)) continue;
    const title = resolveLegacyRootTitle(test.examId, examsById, test.category);
    const { key, bucket } = ensureBucket(title);
    bucket.allTestIds.add(test.id);
    testIdToBucketKey.set(test.id, key);
  }

  // 3) Map user attempts (unique testIds per course) — never drop attempts missing from current catalog
  for (const attempt of userAttempts) {
    if (!attempt.testId) continue;
    const dt = extractAttemptDate(attempt);
    const attemptMs = dt ? dt.getTime() : 0;

    let key = testIdToBucketKey.get(attempt.testId);
    if (!key) {
      const node = nodesById.get(attempt.testId);
      const fallbackTitle = node
        ? resolveUpscRootTitle(node, nodesById)
        : attempt.examId && examsById.has(attempt.examId)
        ? resolveLegacyRootTitle(attempt.examId, examsById)
        : attempt.examName?.trim() || 'Practice & Sprints';
      const ensured = ensureBucket(fallbackTitle);
      key = ensured.key;
      ensured.bucket.allTestIds.add(attempt.testId);
      testIdToBucketKey.set(attempt.testId, key);
    }

    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.takenTestIds.add(attempt.testId);
    if (attemptMs > bucket.lastAttemptMs) {
      bucket.lastAttemptMs = attemptMs;
    }
  }

  const courses: CourseProgressRow[] = Array.from(buckets.entries())
    .map(([key, bucket]) => {
      const totalCount = Math.max(bucket.allTestIds.size, bucket.takenTestIds.size);
      const takenCount = bucket.takenTestIds.size;
      const remainingCount = Math.max(0, totalCount - takenCount);
      return {
        key,
        title: bucket.title,
        takenCount,
        totalCount,
        remainingCount,
        isComplete: totalCount > 0 && takenCount >= totalCount,
        lastAttemptMs: bucket.lastAttemptMs,
      };
    })
    .filter((row) => row.totalCount > 0)
    .sort((a, b) => {
      if ((a.takenCount > 0) !== (b.takenCount > 0)) {
        return a.takenCount > 0 ? -1 : 1;
      }
      if (a.takenCount !== b.takenCount) return b.takenCount - a.takenCount;
      if (a.lastAttemptMs !== b.lastAttemptMs) return b.lastAttemptMs - a.lastAttemptMs;
      return a.title.localeCompare(b.title);
    });

  const totalTaken = courses.reduce((sum, c) => sum + c.takenCount, 0);
  const totalAvailable = courses.reduce((sum, c) => sum + c.totalCount, 0);

  return {
    totalTaken,
    totalAvailable,
    overallRemaining: Math.max(0, totalAvailable - totalTaken),
    courses,
  };
}

export function computeStudyStreakSummary(userAttempts: TestAttempt[]): StudyStreakSummary {
  const activeDayKeys = new Set<string>();
  for (const a of userAttempts) {
    const dt = extractAttemptDate(a);
    if (dt) activeDayKeys.add(toDayKey(dt));
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = toDayKey(today);
  const studiedToday = activeDayKeys.has(todayKey);

  // Current consecutive streak (ending today or yesterday)
  let currentStreakDays = 0;
  const cursor = new Date(today);
  if (!activeDayKeys.has(toDayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDayKeys.has(toDayKey(cursor))) {
    currentStreakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // All-time longest consecutive streak
  let longestStreakDays = 0;
  if (activeDayKeys.size > 0) {
    const sortedDates = Array.from(activeDayKeys)
      .sort()
      .map((key) => {
        const [y, m, d] = key.split('-').map(Number);
        return new Date(y, (m || 1) - 1, d || 1).getTime();
      });
    let run = 1;
    longestStreakDays = 1;
    for (let i = 1; i < sortedDates.length; i += 1) {
      const diffDays = Math.round((sortedDates[i] - sortedDates[i - 1]) / 86_400_000);
      if (diffDays === 1) {
        run += 1;
        if (run > longestStreakDays) longestStreakDays = run;
      } else if (diffDays > 1) {
        run = 1;
      }
    }
  }

  // Trailing 7 calendar days ending today
  const last7Days: StreakDayStamp[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const key = toDayKey(d);
    last7Days.push({
      dayKey: key,
      weekdayShort: WEEKDAY_INITIALS[d.getDay()],
      dayNum: d.getDate(),
      studied: activeDayKeys.has(key),
      isToday: offset === 0,
    });
  }

  let nextMilestoneDays = STREAK_MILESTONES[STREAK_MILESTONES.length - 1];
  let milestoneStartDays = 0;
  for (let i = 0; i < STREAK_MILESTONES.length; i += 1) {
    if (currentStreakDays < STREAK_MILESTONES[i]) {
      nextMilestoneDays = STREAK_MILESTONES[i];
      milestoneStartDays = i === 0 ? 0 : STREAK_MILESTONES[i - 1];
      break;
    }
  }

  return {
    currentStreakDays,
    longestStreakDays: Math.max(longestStreakDays, currentStreakDays),
    totalActiveDays: activeDayKeys.size,
    studiedToday,
    last7Days,
    milestoneStartDays,
    nextMilestoneDays,
    daysToNextMilestone: Math.max(0, nextMilestoneDays - currentStreakDays),
  };
}

export function countTestsThisWeek(userAttempts: TestAttempt[]): number {
  const now = new Date();
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  const dayOffset = (now.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
  monday.setDate(now.getDate() - dayOffset);
  const mondayMs = monday.getTime();

  let count = 0;
  for (const a of userAttempts) {
    const dt = extractAttemptDate(a);
    if (dt && dt.getTime() >= mondayMs) {
      count += 1;
    }
  }
  return count;
}

export function getDaysUntilSunday(): number {
  const now = new Date();
  const day = now.getDay(); // 0 = Sun, 1 = Mon .. 6 = Sat
  return day === 0 ? 0 : 7 - day;
}

const DEFAULT_ACCOUNTABILITY: AccountabilityPrefs = {
  weeklyGoalTests: 5,
  targetExamName: '',
  targetExamDate: '',
  pledgeSignedAt: null,
};

const VALID_WEEKLY_GOALS = new Set([2, 3, 5, 7, 10]);

export function loadAccountabilityPrefs(uid?: string | null): AccountabilityPrefs {
  if (!uid || typeof window === 'undefined') return { ...DEFAULT_ACCOUNTABILITY };
  try {
    const raw = window.localStorage.getItem(`sv_accountability_${uid}`);
    if (!raw) return { ...DEFAULT_ACCOUNTABILITY };
    const parsed = JSON.parse(raw) as Partial<AccountabilityPrefs>;
    const goal = Number(parsed.weeklyGoalTests);
    return {
      weeklyGoalTests: VALID_WEEKLY_GOALS.has(goal) ? goal : DEFAULT_ACCOUNTABILITY.weeklyGoalTests,
      targetExamName: typeof parsed.targetExamName === 'string' ? parsed.targetExamName.slice(0, 48) : '',
      targetExamDate:
        typeof parsed.targetExamDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.targetExamDate)
          ? parsed.targetExamDate
          : '',
      pledgeSignedAt:
        typeof parsed.pledgeSignedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.pledgeSignedAt)
          ? parsed.pledgeSignedAt
          : null,
    };
  } catch {
    return { ...DEFAULT_ACCOUNTABILITY };
  }
}

export function saveAccountabilityPrefs(uid: string | null | undefined, prefs: AccountabilityPrefs): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`sv_accountability_${uid}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function getTodayIsoDate(): string {
  return toDayKey(new Date());
}

export function getDaysUntilDate(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  target.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

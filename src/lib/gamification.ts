import type {
  Exam,
  GradedResult,
  MockTest,
  SiteSettings,
  TestAttempt,
  TrackMoverStyle,
} from '../types/platform';

export interface ResolvedGamificationConfig {
  enabled: boolean;
  trackMoverStyle: TrackMoverStyle;
  trackTitle: string;
  pointsPerTestCompletion: number;
  pointsPassBonus: number;
  pointsPerCorrectAnswer: number;
  minPassPercentage: number;
  advanceWithoutPassing: boolean;
  pointsPerLevel: number;
  totalTrackLevels: number;
  pointsToCashEnabled: boolean;
  pointsPerCashUnit: number;
  rupeesPerCashUnit: number;
  minPointsToConvert: number;
  maxMonthlyCashoutInr: number;
}

export interface MoverMeta {
  id: TrackMoverStyle;
  name: string;
  tagline: string;
  accentHex: string;
}

export const TRACK_MOVERS: MoverMeta[] = [
  {
    id: 'vault_cruiser',
    name: 'Score Vault Speed Cruiser',
    tagline: 'Sleek indigo & gold racing coupe that zooms along the circuit',
    accentHex: '#4F46E5',
  },
  {
    id: 'scholar_rocket',
    name: 'Rank Booster Rocket',
    tagline: 'Ceramic-white & indigo booster jet accelerating to top ranks',
    accentHex: '#0D9488',
  },
  {
    id: 'golden_compass',
    name: 'Merit Compass Rover',
    tagline: 'Precision brass-gold astrolabe glider navigating every milestone',
    accentHex: '#D97706',
  },
  {
    id: 'phoenix_glider',
    name: 'Apex Paper Glider',
    tagline: 'Folded origami jet soaring smoothly with a teal wind trail',
    accentHex: '#0284C7',
  },
];

export function getMoverMeta(style: TrackMoverStyle | string | undefined): MoverMeta {
  return TRACK_MOVERS.find((m) => m.id === style) || TRACK_MOVERS[0];
}

export function resolveGamificationConfig(
  siteSettings?: Partial<SiteSettings> | null
): ResolvedGamificationConfig {
  const moverRaw = siteSettings?.trackMoverStyle;
  const trackMoverStyle: TrackMoverStyle =
    moverRaw === 'scholar_rocket' ||
    moverRaw === 'golden_compass' ||
    moverRaw === 'phoenix_glider'
      ? moverRaw
      : 'vault_cruiser';

  return {
    enabled: siteSettings?.gamificationEnabled !== false,
    trackMoverStyle,
    trackTitle: siteSettings?.trackTitle?.trim() || 'Score Vault Rank Circuit',
    pointsPerTestCompletion: Math.max(
      10,
      Math.min(500, Number(siteSettings?.pointsPerTestCompletion) || 60)
    ),
    pointsPassBonus: Math.max(0, Math.min(500, Number(siteSettings?.pointsPassBonus) || 40)),
    pointsPerCorrectAnswer: Math.max(
      0,
      Math.min(50, Number(siteSettings?.pointsPerCorrectAnswer) || 4)
    ),
    minPassPercentage: Math.max(
      10,
      Math.min(95, Number(siteSettings?.minPassPercentage) || 50)
    ),
    advanceWithoutPassing: siteSettings?.advanceWithoutPassing !== false,
    pointsPerLevel: Math.max(50, Math.min(2000, Number(siteSettings?.pointsPerLevel) || 150)),
    totalTrackLevels: Math.max(5, Math.min(20, Number(siteSettings?.totalTrackLevels) || 10)),
    pointsToCashEnabled: siteSettings?.pointsToCashEnabled !== false,
    pointsPerCashUnit: Math.max(
      1,
      Math.min(10000, Math.floor(Number(siteSettings?.pointsPerCashUnit) || 10))
    ),
    rupeesPerCashUnit: Math.max(
      1,
      Math.min(1000, Math.floor(Number(siteSettings?.rupeesPerCashUnit) || 1))
    ),
    minPointsToConvert: Math.max(
      1,
      Math.min(
        50000,
        Math.floor(
          Number(siteSettings?.minPointsToConvert) ||
            Math.max(1, Math.floor(Number(siteSettings?.pointsPerCashUnit) || 10))
        )
      )
    ),
    maxMonthlyCashoutInr: Math.max(
      10,
      Math.min(50000, Math.floor(Number(siteSettings?.maxMonthlyCashoutInr) || 1000))
    ),
  };
}

export interface PointsCashSummary {
  enabled: boolean;
  totalEarnedPoints: number;
  redeemedPoints: number;
  availablePoints: number;
  pointsPerCashUnit: number;
  rupeesPerCashUnit: number;
  minPointsToConvert: number;
  maxCashoutCapInr: number;
  alreadyCashedInr: number;
  remainingCapInr: number;
  convertibleUnits: number;
  convertiblePoints: number;
  convertibleRupees: number;
  remainderPoints: number;
  pointsNeededForNextUnit: number;
  progressToNextUnitPct: number;
  totalLifetimeWorthInr: number;
  canConvertNow: boolean;
}

export function computePointsCashSummary(
  totalEarnedPoints: number,
  redeemedPoints: number,
  alreadyCashedInr: number,
  siteSettings?: Partial<SiteSettings> | null
): PointsCashSummary {
  const cfg = resolveGamificationConfig(siteSettings);
  const safeEarned = Math.max(0, Math.floor(totalEarnedPoints || 0));
  const safeRedeemed = Math.max(0, Math.min(safeEarned, Math.floor(redeemedPoints || 0)));
  const safeCashedInr = Math.max(0, Math.floor(alreadyCashedInr || 0));
  const availablePoints = Math.max(0, safeEarned - safeRedeemed);
  const remainingCapInr = Math.max(0, cfg.maxMonthlyCashoutInr - safeCashedInr);

  const rawUnits = Math.floor(availablePoints / cfg.pointsPerCashUnit);
  const maxUnitsByCap = Math.floor(remainingCapInr / cfg.rupeesPerCashUnit);
  const convertibleUnits = Math.max(0, Math.min(rawUnits, maxUnitsByCap));
  const convertiblePoints = convertibleUnits * cfg.pointsPerCashUnit;
  const convertibleRupees = convertibleUnits * cfg.rupeesPerCashUnit;
  const remainderPoints = availablePoints % cfg.pointsPerCashUnit;
  const pointsNeededForNextUnit =
    remainderPoints === 0 && availablePoints === 0
      ? cfg.pointsPerCashUnit
      : remainderPoints === 0
      ? cfg.pointsPerCashUnit
      : cfg.pointsPerCashUnit - remainderPoints;
  const progressToNextUnitPct =
    availablePoints >= cfg.pointsPerCashUnit
      ? 100
      : Math.min(100, Math.round((remainderPoints / cfg.pointsPerCashUnit) * 100));

  const totalLifetimeWorthInr = Math.floor(
    (safeEarned / cfg.pointsPerCashUnit) * cfg.rupeesPerCashUnit
  );
  const canConvertNow =
    cfg.pointsToCashEnabled &&
    convertiblePoints >= cfg.minPointsToConvert &&
    convertibleRupees > 0 &&
    remainingCapInr >= cfg.rupeesPerCashUnit;

  return {
    enabled: cfg.pointsToCashEnabled,
    totalEarnedPoints: safeEarned,
    redeemedPoints: safeRedeemed,
    availablePoints,
    pointsPerCashUnit: cfg.pointsPerCashUnit,
    rupeesPerCashUnit: cfg.rupeesPerCashUnit,
    minPointsToConvert: cfg.minPointsToConvert,
    maxCashoutCapInr: cfg.maxMonthlyCashoutInr,
    alreadyCashedInr: safeCashedInr,
    remainingCapInr,
    convertibleUnits,
    convertiblePoints,
    convertibleRupees,
    remainderPoints,
    pointsNeededForNextUnit,
    progressToNextUnitPct,
    totalLifetimeWorthInr,
    canConvertNow,
  };
}

const RANK_TITLES = [
  'Aspirant',
  'Contender',
  'Tactician',
  'Analyst',
  'Strategist',
  'Ranker',
  'Merit Ranker',
  'Officer Track',
  'Grandmaster',
  'Topper',
  'Apex Topper',
  'Vault Legend',
];

export function getLevelTitle(level: number): string {
  const idx = Math.max(0, Math.min(RANK_TITLES.length - 1, level - 1));
  return RANK_TITLES[idx];
}

export interface MilestoneBadge {
  id: string;
  title: string;
  requirement: string;
  unlocked: boolean;
  iconKey: 'flag' | 'flame' | 'target' | 'award' | 'zap' | 'crown';
}

export interface GamificationProfile {
  config: ResolvedGamificationConfig;
  totalXp: number;
  level: number;
  title: string;
  nextLevelTitle: string | null;
  currentLevelFloorXp: number;
  nextLevelXp: number | null;
  xpIntoLevel: number;
  xpNeededForNext: number;
  levelProgressPct: number;
  trackStage: number;
  totalTrackLevels: number;
  passedStageNumbers: number[];
  completedStageNumbers: number[];
  currentStreakDays: number;
  streakShields: number;
  dailyQuestionsSolved: number;
  dailyQuestionTarget: number;
  testsCompleted: number;
  uniqueTestsCleared: number;
  totalCorrectAnswers: number;
  avgAccuracyPct: number;
  badges: MilestoneBadge[];
  unlockedBadgeCount: number;
}

export interface TestXpBreakdown {
  baseXp: number;
  correctXp: number;
  accuracyBonusXp: number;
  cutoffBonusXp: number;
  totalEarnedXp: number;
  passedMinMarks: boolean;
  advancedTrack: boolean;
}

export function isAttemptPassed(
  attempt: Pick<TestAttempt, 'accuracyPct' | 'score'>,
  cfg: ResolvedGamificationConfig
): boolean {
  return (Number(attempt.accuracyPct) || 0) >= cfg.minPassPercentage;
}

export function calculateAttemptXp(
  attempt: TestAttempt,
  siteSettings?: Partial<SiteSettings> | null
): number {
  const cfg = resolveGamificationConfig(siteSettings);
  const base = cfg.pointsPerTestCompletion;
  const correctXp = Math.max(0, Number(attempt.correctCount) || 0) * cfg.pointsPerCorrectAnswer;
  const acc = Number(attempt.accuracyPct) || 0;
  const accBonus = acc >= 90 ? 60 : acc >= 80 ? 35 : acc >= 65 ? 15 : 0;
  const passBonus = acc >= cfg.minPassPercentage ? cfg.pointsPassBonus : 0;
  return base + correctXp + accBonus + passBonus;
}

export function calculateGradedResultXp(
  result: GradedResult,
  siteSettings?: Partial<SiteSettings> | null
): TestXpBreakdown {
  const cfg = resolveGamificationConfig(siteSettings);
  const baseXp = cfg.pointsPerTestCompletion;
  const correctXp = Math.max(0, result.correctCount) * cfg.pointsPerCorrectAnswer;
  const accuracyBonusXp =
    result.accuracyPct >= 90 ? 60 : result.accuracyPct >= 80 ? 35 : result.accuracyPct >= 65 ? 15 : 0;
  const passedMinMarks = result.clearedCutoff || result.accuracyPct >= cfg.minPassPercentage;
  const cutoffBonusXp = passedMinMarks ? cfg.pointsPassBonus : 0;
  const advancedTrack = cfg.advanceWithoutPassing || passedMinMarks;
  return {
    baseXp,
    correctXp,
    accuracyBonusXp,
    cutoffBonusXp,
    totalEarnedXp: baseXp + correctXp + accuracyBonusXp + cutoffBonusXp,
    passedMinMarks,
    advancedTrack,
  };
}

export function estimateTestRewardXp(
  test: MockTest,
  siteSettings?: Partial<SiteSettings> | null
): number {
  if (typeof test.xpReward === 'number' && test.xpReward > 0) return test.xpReward;
  const cfg = resolveGamificationConfig(siteSettings);
  const qCount = Math.max(5, test.questionCount || 15);
  return cfg.pointsPerTestCompletion + Math.round(qCount * cfg.pointsPerCorrectAnswer * 0.65);
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStreakDays(attempts: TestAttempt[]): number {
  if (attempts.length === 0) return 0;
  const activeDayKeys = new Set<string>();
  for (const a of attempts) {
    const dt = a.completedAt?.toDate?.();
    if (dt) activeDayKeys.add(toDayKey(dt));
  }
  if (activeDayKeys.size === 0) return 0;

  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);

  if (!activeDayKeys.has(toDayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!activeDayKeys.has(toDayKey(cursor))) return 0;
  }

  let streak = 0;
  while (activeDayKeys.has(toDayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computeGamificationProfile(
  attempts: TestAttempt[],
  siteSettings?: Partial<SiteSettings> | null
): GamificationProfile {
  const cfg = resolveGamificationConfig(siteSettings);
  const streakDays = computeStreakDays(attempts);
  const attemptsXp = attempts.reduce((sum, a) => sum + calculateAttemptXp(a, cfg), 0);
  const streakBonusXp = streakDays > 1 ? streakDays * 15 : 0;
  const totalXp = attemptsXp + streakBonusXp;

  const todayKey = toDayKey(new Date());
  const dailyQuestionsSolved = attempts.reduce((sum, a) => {
    const dt = a.completedAt?.toDate?.();
    if (!dt || toDayKey(dt) !== todayKey) return sum;
    return sum + (Number(a.correctCount) || 0) + (Number(a.incorrectCount) || 0);
  }, 0);
  const dailyQuestionTarget = 15;
  const streakShields = Math.min(3, 1 + Math.floor(streakDays / 7));

  const chronological = [...attempts].sort((a, b) => {
    const aMs = a.completedAt?.toMillis?.() ?? 0;
    const bMs = b.completedAt?.toMillis?.() ?? 0;
    return aMs - bMs;
  });

  const completedStageNumbers: number[] = [];
  const passedStageNumbers: number[] = [];
  let stageCursor = 1;

  for (const attempt of chronological) {
    const passed = isAttemptPassed(attempt, cfg);
    const shouldAdvance = cfg.advanceWithoutPassing || passed;
    if (!shouldAdvance) continue;

    if (stageCursor <= cfg.totalTrackLevels) {
      if (!completedStageNumbers.includes(stageCursor)) {
        completedStageNumbers.push(stageCursor);
      }
      if (passed && !passedStageNumbers.includes(stageCursor)) {
        passedStageNumbers.push(stageCursor);
      }
    }
    stageCursor = Math.min(cfg.totalTrackLevels, stageCursor + 1);
  }

  const trackStage = Math.max(1, Math.min(cfg.totalTrackLevels, stageCursor));
  const xpLevel = Math.floor(totalXp / cfg.pointsPerLevel) + 1;
  const level = Math.min(cfg.totalTrackLevels, Math.max(trackStage, xpLevel));
  const currentLevelFloorXp = Math.max(0, (xpLevel - 1) * cfg.pointsPerLevel);
  const nextLevelXp = level >= cfg.totalTrackLevels ? null : xpLevel * cfg.pointsPerLevel;
  const xpIntoLevel = Math.max(0, totalXp - currentLevelFloorXp);
  const xpNeededForNext = nextLevelXp !== null ? Math.max(0, nextLevelXp - totalXp) : 0;
  const levelProgressPct =
    nextLevelXp !== null
      ? Math.min(100, Math.max(0, Math.round((xpIntoLevel / Math.max(1, cfg.pointsPerLevel)) * 100)))
      : 100;

  const uniqueTests = new Set(attempts.map((a) => a.testId)).size;
  const totalCorrect = attempts.reduce((sum, a) => sum + (Number(a.correctCount) || 0), 0);
  const avgAcc =
    attempts.length > 0
      ? Math.round(
          attempts.reduce((sum, a) => sum + (Number(a.accuracyPct) || 0), 0) / attempts.length
        )
      : 0;
  const hasHighAccuracy = attempts.some((a) => (Number(a.accuracyPct) || 0) >= 85);
  const hasSpeedDemon = attempts.some((a) => {
    const answered = (Number(a.correctCount) || 0) + (Number(a.incorrectCount) || 0);
    return answered >= 5 && (Number(a.durationSeconds) || 9999) / answered <= 35;
  });
  const hasTopPercentile = attempts.some((a) => (Number(a.percentile) || 0) >= 90);

  const badges: MilestoneBadge[] = [
    {
      id: 'first_victory',
      title: 'First Step',
      requirement: 'Complete your 1st mock or sprint',
      unlocked: attempts.length >= 1,
      iconKey: 'flag',
    },
    {
      id: 'streak_7',
      title: '7-Day Streak',
      requirement: 'Practice 7 consecutive days',
      unlocked: streakDays >= 7,
      iconKey: 'flame',
    },
    {
      id: 'accuracy_sniper',
      title: 'Accuracy Sniper',
      requirement: 'Achieve 85%+ accuracy in a test',
      unlocked: hasHighAccuracy,
      iconKey: 'target',
    },
    {
      id: 'speed_demon',
      title: 'Speed Demon',
      requirement: 'Average under 35s/question in a test',
      unlocked: hasSpeedDemon,
      iconKey: 'zap',
    },
    {
      id: 'pyq_conqueror',
      title: 'PYQ Conqueror',
      requirement: 'Solve 50+ questions correctly',
      unlocked: totalCorrect >= 50,
      iconKey: 'award',
    },
    {
      id: 'top_ranker',
      title: 'Top 10% Ranker',
      requirement: 'Reach 90+ percentile in a mock',
      unlocked: hasTopPercentile,
      iconKey: 'crown',
    },
  ];

  return {
    config: cfg,
    totalXp,
    level,
    title: getLevelTitle(level),
    nextLevelTitle: level < cfg.totalTrackLevels ? getLevelTitle(level + 1) : null,
    currentLevelFloorXp,
    nextLevelXp,
    xpIntoLevel,
    xpNeededForNext,
    levelProgressPct,
    trackStage,
    totalTrackLevels: cfg.totalTrackLevels,
    passedStageNumbers,
    completedStageNumbers,
    currentStreakDays: streakDays,
    streakShields,
    dailyQuestionsSolved,
    dailyQuestionTarget,
    testsCompleted: attempts.length,
    uniqueTestsCleared: uniqueTests,
    totalCorrectAnswers: totalCorrect,
    avgAccuracyPct: avgAcc,
    badges,
    unlockedBadgeCount: badges.filter((b) => b.unlocked).length,
  };
}

/**
 * Recommends the next engaging mock test right after a learner finishes a test,
 * keeping them in a smooth stage-by-stage progression loop.
 */
export function getNextRecommendedTest(
  currentTest: MockTest,
  allTests: MockTest[],
  userAttempts: TestAttempt[],
  exams: Exam[]
): MockTest | null {
  const published = allTests.filter(
    (t) => t.isPublished && t.questionCount > 0 && t.id !== currentTest.id
  );
  if (published.length === 0) return null;

  const completedIds = new Set(userAttempts.map((a) => a.testId));
  completedIds.add(currentTest.id);

  const sameTrackSameType = published.find(
    (t) =>
      t.examId === currentTest.examId &&
      t.testType === currentTest.testType &&
      !completedIds.has(t.id)
  );
  if (sameTrackSameType) return sameTrackSameType;

  const sameTrackOtherType = published.find(
    (t) => t.examId === currentTest.examId && !completedIds.has(t.id)
  );
  if (sameTrackOtherType) return sameTrackOtherType;

  const curExam = exams.find((e) => e.id === currentTest.examId);
  if (curExam?.parentId) {
    const siblingIds = new Set(
      exams.filter((e) => e.parentId === curExam.parentId).map((e) => e.id)
    );
    const siblingNext = published.find((t) => siblingIds.has(t.examId) && !completedIds.has(t.id));
    if (siblingNext) return siblingNext;
  }

  const anyUnattempted = published.find((t) => !completedIds.has(t.id));
  if (anyUnattempted) return anyUnattempted;

  return published.find((t) => t.examId === currentTest.examId) ?? published[0];
}

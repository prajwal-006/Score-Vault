import type { SiteSettings } from '../types/platform';

/**
 * Balanced Refer & Earn Points System
 * -----------------------------------
 * - Equal two-sided reward: BOTH the existing user (referrer) and the new user
 *   (referee) earn the exact same points when a referral code is applied.
 * - Medium, grounded scale (default: 250 pts per referral, 10 pts = ₹1 -> ₹25 off).
 * - Zero high minimum threshold: even 10 pts (₹1) converts directly at checkout.
 * - Backward compatible with integer INR wallet fields on Firestore & server.ts.
 */
export const DEFAULT_REFERRAL_REWARD_POINTS = 250;
export const DEFAULT_POINTS_PER_CASH_UNIT = 10;
export const DEFAULT_RUPEES_PER_CASH_UNIT = 1;

export interface ReferralPointsConfig {
  enabled: boolean;
  /** Equal points earned by BOTH the referrer and the new user. */
  rewardPoints: number;
  /** Number of points required to equal `rupeesPerCashUnit`. */
  pointsPerCashUnit: number;
  /** Real money (₹) earned per `pointsPerCashUnit` points. */
  rupeesPerCashUnit: number;
  /** Minimum convertible points (1 unit so even a few points reduce pass price). */
  minConvertiblePoints: number;
  /** Whole-rupee wallet credit per referral derived from points & rate. */
  rewardRupees: number;
  /** Effective points credited per whole rupee (used for clean display & conversion). */
  effectivePointsPerRupee: number;
  /** Custom share text template. */
  shareMessage: string;
}

export function resolveReferralPointsConfig(
  siteSettings?: Partial<SiteSettings> | null
): ReferralPointsConfig {
  const enabled = siteSettings?.referralEnabled !== false;

  const rawPointsPerUnit = Number(siteSettings?.pointsPerCashUnit);
  const pointsPerCashUnit =
    Number.isFinite(rawPointsPerUnit) && rawPointsPerUnit >= 10
      ? Math.min(10000, Math.floor(rawPointsPerUnit))
      : DEFAULT_POINTS_PER_CASH_UNIT;

  const rawRupeesPerUnit = Number(siteSettings?.rupeesPerCashUnit);
  const rupeesPerCashUnit =
    Number.isFinite(rawRupeesPerUnit) && rawRupeesPerUnit >= 1
      ? Math.min(1000, Math.floor(rawRupeesPerUnit))
      : DEFAULT_RUPEES_PER_CASH_UNIT;

  // Prefer explicit referralRewardPoints; gracefully derive from legacy INR reward if absent
  let rewardPoints: number;
  if (
    typeof siteSettings?.referralRewardPoints === 'number' &&
    Number.isFinite(siteSettings.referralRewardPoints) &&
    siteSettings.referralRewardPoints >= 0
  ) {
    rewardPoints = Math.min(100000, Math.floor(siteSettings.referralRewardPoints));
  } else if (
    typeof siteSettings?.referralReferrerRewardInr === 'number' &&
    Number.isFinite(siteSettings.referralReferrerRewardInr) &&
    siteSettings.referralReferrerRewardInr >= 0
  ) {
    const legacyInr = Math.floor(siteSettings.referralReferrerRewardInr);
    rewardPoints = Math.round((legacyInr * pointsPerCashUnit) / rupeesPerCashUnit);
  } else {
    rewardPoints = DEFAULT_REFERRAL_REWARD_POINTS;
  }

  const rewardRupees = Math.max(
    0,
    Math.min(5000, Math.floor((rewardPoints / pointsPerCashUnit) * rupeesPerCashUnit))
  );

  const effectivePointsPerRupee = pointsPerCashUnit / rupeesPerCashUnit;

  return {
    enabled,
    rewardPoints,
    pointsPerCashUnit,
    rupeesPerCashUnit,
    minConvertiblePoints: pointsPerCashUnit,
    rewardRupees,
    effectivePointsPerRupee,
    shareMessage:
      siteSettings?.referralShareMessage?.trim() ||
      `Prepare for competitive exams on ${siteSettings?.siteTitle || 'Score Vault'} with realistic CBT mocks and study notes!`,
  };
}

/** Converts an INR wallet amount (₹) into its exact equivalent Referral Points. */
export function inrToPoints(
  amountInr: number,
  siteSettings?: Partial<SiteSettings> | null
): number {
  const safeInr = Math.max(0, Math.floor(Number(amountInr) || 0));
  if (safeInr === 0) return 0;
  const cfg = resolveReferralPointsConfig(siteSettings);
  return Math.round((safeInr * cfg.pointsPerCashUnit) / cfg.rupeesPerCashUnit);
}

/** Converts Referral Points into the redeemable whole-rupee (₹) pass discount. */
export function pointsToInr(
  points: number,
  siteSettings?: Partial<SiteSettings> | null
): number {
  const safePts = Math.max(0, Math.floor(Number(points) || 0));
  if (safePts === 0) return 0;
  const cfg = resolveReferralPointsConfig(siteSettings);
  return Math.floor((safePts / cfg.pointsPerCashUnit) * cfg.rupeesPerCashUnit);
}

/** Clean conversion label, e.g. "10 pts = ₹1". */
export function formatConversionRate(
  siteSettings?: Partial<SiteSettings> | null
): string {
  const cfg = resolveReferralPointsConfig(siteSettings);
  return `${cfg.pointsPerCashUnit.toLocaleString('en-IN')} pts = ₹${cfg.rupeesPerCashUnit.toLocaleString('en-IN')}`;
}

/** Returns quick real-money reference tiers for display (scaled to the active rate). */
export function getConversionExamples(
  siteSettings?: Partial<SiteSettings> | null
): Array<{ points: number; rupees: number }> {
  const cfg = resolveReferralPointsConfig(siteSettings);
  const unitPts = cfg.pointsPerCashUnit;
  const unitRs = cfg.rupeesPerCashUnit;
  const rawMultipliers = [1, 10, Math.max(1, Math.round(cfg.rewardPoints / unitPts)), 100];
  const unique = Array.from(new Set(rawMultipliers))
    .filter((m) => m > 0)
    .sort((a, b) => a - b);
  return unique.map((m) => ({
    points: m * unitPts,
    rupees: m * unitRs,
  }));
}

export function formatPoints(points: number): string {
  return `${Math.max(0, Math.floor(points || 0)).toLocaleString('en-IN')} pts`;
}

/**
 * Formats an invite share message that clearly highlights equal rewards
 * for both the inviter and the new learner.
 */
export function buildEqualReferralShareText(
  myCode: string,
  shareUrl: string,
  siteSettings?: Partial<SiteSettings> | null
): string {
  const cfg = resolveReferralPointsConfig(siteSettings);
  const rewardLine =
    cfg.rewardPoints > 0
      ? `Use my code ${myCode} and BOTH of us get ${formatPoints(cfg.rewardPoints)}${
          cfg.rewardRupees > 0 ? ` (₹${cfg.rewardRupees} off any pass)` : ''
        }!`
      : `Use my referral code ${myCode} when you join!`;
  return `${cfg.shareMessage}\n${rewardLine}${shareUrl ? `\n${shareUrl}` : ''}`;
}

import { useEffect, useMemo, useState } from 'react';
import { Award, Crown, Flame, Medal, Trophy } from 'lucide-react';
import {
  fetchTestLeaderboardScores,
  type PublicBenchmarkScore,
} from '../../lib/platformService';
import type { GradedResult, MockTest } from '../../types/platform';
import {
  RollingNumber,
  StaggerGridItem,
  WarmSandSkeleton,
} from '../MotionPrimitives';

interface AutopsyLeaderboardTabProps {
  test: MockTest;
  result: GradedResult;
  userId?: string | null;
  displayName?: string;
  isGuest: boolean;
  onSignInToSave: () => void;
}

interface TestRankedLearner {
  userId: string;
  handle: string;
  attemptsCount: number;
  bestScore: number;
  maxScore: number;
  bestPct: number;
  isCurrentUser: boolean;
}

function anonymizeUserHandle(uid: string): string {
  const code = uid.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0000';
  return `Aspirant #${code}`;
}

export default function AutopsyLeaderboardTab({
  test,
  result,
  userId,
  displayName,
  isGuest,
  onSignInToSave,
}: AutopsyLeaderboardTabProps) {
  const [scores, setScores] = useState<PublicBenchmarkScore[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchTestLeaderboardScores(test.id)
      .then((rows) => {
        if (!cancelled) setScores(rows);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [test.id]);

  const rankedList = useMemo<TestRankedLearner[]>(() => {
    const byUser = new Map<
      string,
      { attempts: number; bestScore: number; maxScore: number; bestPct: number }
    >();

    for (const row of scores) {
      if (row.testId !== test.id || !row.userId || row.maxScore <= 0) continue;
      const pct = Math.max(0, Math.min(100, (row.score / row.maxScore) * 100));
      const existing = byUser.get(row.userId);
      if (!existing) {
        byUser.set(row.userId, {
          attempts: 1,
          bestScore: row.score,
          maxScore: row.maxScore,
          bestPct: pct,
        });
      } else {
        existing.attempts += 1;
        if (row.score > existing.bestScore) {
          existing.bestScore = row.score;
          existing.maxScore = row.maxScore;
        }
        existing.bestPct = Math.max(existing.bestPct, pct);
      }
    }

    // Ensure the current test-taker's just-completed eligible attempt is reflected immediately
    if (result.maxScore > 0 && result.rewardsEligible !== false) {
      const currentKey = userId || '__guest_current__';
      const currentPct = Math.max(0, Math.min(100, (result.score / result.maxScore) * 100));
      const existing = byUser.get(currentKey);
      if (!existing) {
        byUser.set(currentKey, {
          attempts: 1,
          bestScore: result.score,
          maxScore: result.maxScore,
          bestPct: currentPct,
        });
      } else if (result.score > existing.bestScore) {
        existing.bestScore = result.score;
        existing.maxScore = result.maxScore;
        existing.bestPct = Math.max(existing.bestPct, currentPct);
      }
    }

    const list: TestRankedLearner[] = Array.from(byUser.entries()).map(([uid, agg]) => {
      const isMe = Boolean((userId && uid === userId) || uid === '__guest_current__');
      const firstName = displayName?.trim().split(' ')[0];
      return {
        userId: uid,
        handle: isMe
          ? `${firstName || 'You'} (You)`
          : anonymizeUserHandle(uid),
        attemptsCount: agg.attempts,
        bestScore: Math.round(agg.bestScore * 100) / 100,
        maxScore: Math.round(agg.maxScore * 100) / 100,
        bestPct: Math.round(agg.bestPct * 10) / 10,
        isCurrentUser: isMe,
      };
    });

    return list.sort((a, b) => {
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
      if (b.bestPct !== a.bestPct) return b.bestPct - a.bestPct;
      return b.attemptsCount - a.attemptsCount;
    });
  }, [scores, test.id, result.score, result.maxScore, result.rewardsEligible, userId, displayName]);

  const myIndex = rankedList.findIndex((r) => r.isCurrentUser);
  const myEntry = myIndex >= 0 ? rankedList[myIndex] : null;
  const topThree = rankedList.slice(0, 3);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
          Loading rankings for {test.title}...
        </p>
        <WarmSandSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header scoped strictly to this test */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#CA8A04] dark:text-[#FACC15]">
            <Trophy className="w-4 h-4" />
            Test-Specific Leaderboard
          </p>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white mt-0.5">
            {test.title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Standings computed exclusively from verified attempts on this mock test.
          </p>
        </div>

        <div className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
          {rankedList.length} {rankedList.length === 1 ? 'Candidate' : 'Candidates'} Ranked
        </div>
      </div>

      {/* Personal Rank Banner */}
      {myEntry ? (
        <div className="rounded-2xl bg-[#0F172A] text-white border border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center font-mono text-xl font-black tabular-nums shrink-0">
              <RollingNumber value={myIndex + 1} prefix="#" />
            </div>
            <div>
              <p className="text-xs text-[#FACC15] font-bold uppercase tracking-wider">
                Your Rank in This Test
              </p>
              <p className="text-base font-bold">
                <RollingNumber
                  value={myEntry.bestScore}
                  decimals={Number.isInteger(myEntry.bestScore) ? 0 : 2}
                />{' '}
                / {myEntry.maxScore} (
                <RollingNumber value={myEntry.bestPct} decimals={1} suffix="%" />) ·{' '}
                {myEntry.attemptsCount} {myEntry.attemptsCount === 1 ? 'Attempt' : 'Attempts'}
              </p>
            </div>
          </div>

          {isGuest && (
            <button
              type="button"
              onClick={onSignInToSave}
              className="px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
            >
              Sign In to Save Rank
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Flame className="w-5 h-5 text-[#CA8A04] dark:text-[#FACC15] shrink-0" />
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200">
              {result.rewardsEligible === false
                ? 'This attempt was flagged by fair-play telemetry and is excluded from public rankings.'
                : 'Sign in and complete this mock test to record your official rank on this leaderboard.'}
            </p>
          </div>
          {isGuest && (
            <button
              type="button"
              onClick={onSignInToSave}
              className="px-4 py-2 text-xs font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      )}

      {/* Top 3 Podium */}
      {topThree.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {topThree.map((entry, idx) => {
            const rank = idx + 1;
            const ringStyle =
              rank === 1
                ? 'border-amber-300 dark:border-amber-500/40 bg-amber-50/50 dark:bg-amber-500/10'
                : rank === 2
                ? 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60'
                : 'border-orange-200 dark:border-orange-500/30 bg-orange-50/40 dark:bg-orange-500/10';
            const Icon = rank === 1 ? Crown : rank === 2 ? Medal : Award;
            const iconColor =
              rank === 1
                ? 'text-amber-500'
                : rank === 2
                ? 'text-slate-500 dark:text-slate-300'
                : 'text-orange-500';

            return (
              <StaggerGridItem key={entry.userId} index={idx}>
                <div
                  className={`border rounded-2xl p-5 space-y-3 h-full ${ringStyle} ${
                    entry.isCurrentUser ? 'ring-2 ring-[#EAB308]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                      <Icon className={`w-4 h-4 ${iconColor}`} />
                      Rank #{rank}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {entry.attemptsCount} {entry.attemptsCount === 1 ? 'try' : 'tries'}
                    </span>
                  </div>
                  <p className="text-base font-bold text-[#0F172A] dark:text-white truncate">
                    {entry.handle}
                  </p>
                  <div className="flex items-baseline justify-between pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                    <span className="text-xs text-slate-500 dark:text-slate-400">Best Score</span>
                    <span className="font-mono text-lg font-extrabold text-[#0F172A] dark:text-[#FACC15] tabular-nums">
                      <RollingNumber
                        value={entry.bestScore}
                        decimals={Number.isInteger(entry.bestScore) ? 0 : 2}
                      />
                      /{entry.maxScore}{' '}
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        (<RollingNumber value={entry.bestPct} decimals={1} suffix="%" />)
                      </span>
                    </span>
                  </div>
                </div>
              </StaggerGridItem>
            );
          })}
        </div>
      )}

      {/* Full Rankings Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
            Rankings for This Test ({rankedList.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">Sorted by best score</span>
        </div>

        {rankedList.length === 0 ? (
          <div className="p-10 text-center space-y-2.5">
            <Trophy className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No ranked attempts recorded for this test yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sign in and submit this test to claim the #1 spot!
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold">Rank</th>
                  <th className="px-5 py-3 font-semibold">Learner</th>
                  <th className="px-5 py-3 font-semibold text-right">Attempts</th>
                  <th className="px-5 py-3 font-semibold text-right">Best Score</th>
                  <th className="px-5 py-3 font-semibold text-right">Score %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rankedList.slice(0, 50).map((row, idx) => (
                  <tr
                    key={row.userId}
                    className={
                      row.isCurrentUser
                        ? 'bg-[#FEFCE8] dark:bg-amber-500/10 font-semibold'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }
                  >
                    <td className="px-5 py-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                      #{idx + 1}
                    </td>
                    <td className="px-5 py-3 text-[#0F172A] dark:text-white">{row.handle}</td>
                    <td className="px-5 py-3 text-right font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                      {row.attemptsCount}
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      {row.bestScore}/{row.maxScore}
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-bold text-[#CA8A04] dark:text-[#FACC15] tabular-nums">
                      {row.bestPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

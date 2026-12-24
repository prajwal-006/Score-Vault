import { useEffect, useMemo, useState } from 'react';
import { Gift, Save, Users } from 'lucide-react';
import { saveSiteSettings } from '../../lib/platformService';
import {
  formatPoints,
  inrToPoints,
  resolveReferralPointsConfig,
} from '../../lib/referralPoints';
import {
  formatDateTimeShort,
  type ReferralRecord,
  type SiteSettings,
} from '../../types/platform';

interface AdminReferralsTabProps {
  siteSettings: SiteSettings;
  referrals: ReferralRecord[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function AdminReferralsTab({
  siteSettings,
  referrals,
  onNotify,
}: AdminReferralsTabProps) {
  const initialCfg = useMemo(() => resolveReferralPointsConfig(siteSettings), [siteSettings]);

  const [referralEnabled, setReferralEnabled] = useState(initialCfg.enabled);
  const [pointsToCashEnabled, setPointsToCashEnabled] = useState(
    siteSettings.pointsToCashEnabled !== false
  );
  const [rewardPoints, setRewardPoints] = useState<number>(initialCfg.rewardPoints);
  const [pointsPerCashUnit, setPointsPerCashUnit] = useState<number>(initialCfg.pointsPerCashUnit);
  const [rupeesPerCashUnit, setRupeesPerCashUnit] = useState<number>(initialCfg.rupeesPerCashUnit);
  const [shareMessage, setShareMessage] = useState<string>(siteSettings.referralShareMessage ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const cfg = resolveReferralPointsConfig(siteSettings);
    setReferralEnabled(cfg.enabled);
    setPointsToCashEnabled(siteSettings.pointsToCashEnabled !== false);
    setRewardPoints(cfg.rewardPoints);
    setPointsPerCashUnit(cfg.pointsPerCashUnit);
    setRupeesPerCashUnit(cfg.rupeesPerCashUnit);
    setShareMessage(siteSettings.referralShareMessage ?? '');
  }, [siteSettings]);

  const safePointsPerUnit = Math.max(1, Math.min(10000, Math.floor(Number(pointsPerCashUnit) || 10)));
  const safeRupeesPerUnit = Math.max(1, Math.min(1000, Math.floor(Number(rupeesPerCashUnit) || 1)));
  const safeRewardPoints = Math.max(0, Math.min(100000, Math.floor(Number(rewardPoints) || 0)));
  const previewRupeesEach = Math.max(
    0,
    Math.min(5000, Math.floor((safeRewardPoints / safePointsPerUnit) * safeRupeesPerUnit))
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        referralEnabled,
        pointsToCashEnabled,
        referralRewardPoints: safeRewardPoints,
        referralReferrerRewardInr: previewRupeesEach,
        referralFriendRewardInr: previewRupeesEach,
        pointsPerCashUnit: safePointsPerUnit,
        rupeesPerCashUnit: safeRupeesPerUnit,
        minPointsToConvert: safePointsPerUnit,
        referralShareMessage: shareMessage.trim(),
      });
      onNotify(`Saved · ${safePointsPerUnit} pts = ₹${safeRupeesPerUnit}`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to save.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const totalPtsIssued = useMemo(() => {
    let totalPts = 0;
    for (const r of referrals) {
      totalPts +=
        (r.referrerPoints || inrToPoints(r.referrerRewardInr || 0, siteSettings)) +
        (r.refereePoints || inrToPoints(r.refereeRewardInr || 0, siteSettings));
    }
    return totalPts;
  }, [referrals, siteSettings]);

  const topReferrers = useMemo(() => {
    const map = new Map<
      string,
      { name: string; code: string; count: number; earnedPts: number }
    >();
    for (const r of referrals) {
      const curr = map.get(r.referrerUid) ?? {
        name: r.referrerName,
        code: r.referralCode,
        count: 0,
        earnedPts: 0,
      };
      curr.count += 1;
      curr.earnedPts +=
        r.referrerPoints || inrToPoints(r.referrerRewardInr || 0, siteSettings);
      map.set(r.referrerUid, curr);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [referrals, siteSettings]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Refer &amp; Earn
        </h2>
        <span
          className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
            referralEnabled
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
          }`}
        >
          {referralEnabled ? 'Active' : 'Paused'}
        </span>
      </div>

      {/* KPI Strip — Rate shown once */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Referrals</p>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {referrals.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Issued</p>
          <p className="font-mono text-2xl font-bold text-[#059669] dark:text-emerald-400 mt-1 tabular-nums">
            {formatPoints(totalPtsIssued)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Rate</p>
          <p className="font-mono text-lg sm:text-2xl font-bold text-[#3B5BDB] dark:text-[#60A5FA] mt-1 tabular-nums">
            {safePointsPerUnit} pts = ₹{safeRupeesPerUnit}
          </p>
        </div>
      </div>

      {/* Unified Controls */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#3B5BDB] dark:text-[#60A5FA]" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                Referrals
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={referralEnabled}
              onClick={() => setReferralEnabled(!referralEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                referralEnabled ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  referralEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              Points-to-Money
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={pointsToCashEnabled}
              onClick={() => setPointsToCashEnabled(!pointsToCashEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                pointsToCashEnabled ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  pointsToCashEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reward / User (pts)
            </span>
            <input
              type="number"
              min={0}
              max={100000}
              required
              value={rewardPoints}
              onChange={(e) => setRewardPoints(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Points
            </span>
            <input
              type="number"
              min={1}
              max={10000}
              required
              value={pointsPerCashUnit}
              onChange={(e) => setPointsPerCashUnit(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Rupees (₹)
            </span>
            <input
              type="number"
              min={1}
              max={1000}
              required
              value={rupeesPerCashUnit}
              onChange={(e) => setRupeesPerCashUnit(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Share Message
          </span>
          <textarea
            rows={2}
            value={shareMessage}
            onChange={(e) => setShareMessage(e.target.value)}
            maxLength={250}
            placeholder="Optional invite message..."
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
          />
        </label>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#3B5BDB] hover:bg-[#2563EB] disabled:opacity-50 rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>

      {/* Top Referrers & Recent Claims */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Users className="w-4 h-4 text-[#3B5BDB] dark:text-[#60A5FA]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Top Referrers</h3>
          </div>
          {topReferrers.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No referrals yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {topReferrers.map((item) => (
                <div
                  key={item.code}
                  className="px-5 py-3 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{item.name}</p>
                    <p className="font-mono text-slate-400">{item.code}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-bold text-[#059669] dark:text-emerald-400">
                      {formatPoints(item.earnedPts)}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">{item.count} invites</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Recent Claims
            </h3>
          </div>
          {referrals.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No claims yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {referrals.slice(0, 20).map((r) => {
                const pts =
                  r.referrerPoints || inrToPoints(r.referrerRewardInr || 0, siteSettings);
                return (
                  <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {r.refereeName}
                        {r.refereeUsername ? (
                          <span className="ml-1 font-mono text-[11px] text-amber-700 dark:text-amber-300">
                            @{r.refereeUsername}
                          </span>
                        ) : null}{' '}
                        <span className="font-mono text-[#3B5BDB] dark:text-[#60A5FA]">
                          {r.referralCode}
                        </span>
                      </p>
                      <p className="text-slate-400">
                        {r.referrerName} · {formatDateTimeShort(r.createdAt)}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-[#059669] dark:text-emerald-400 shrink-0">
                      +{formatPoints(pts)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

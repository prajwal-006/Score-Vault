import { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Gift, Save, Users } from 'lucide-react';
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
  const [rewardPoints, setRewardPoints] = useState<number>(initialCfg.rewardPoints);
  const [pointsPerCashUnit, setPointsPerCashUnit] = useState<number>(initialCfg.pointsPerCashUnit);
  const [rupeesPerCashUnit, setRupeesPerCashUnit] = useState<number>(initialCfg.rupeesPerCashUnit);
  const [shareMessage, setShareMessage] = useState<string>(siteSettings.referralShareMessage ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const cfg = resolveReferralPointsConfig(siteSettings);
    setReferralEnabled(cfg.enabled);
    setRewardPoints(cfg.rewardPoints);
    setPointsPerCashUnit(cfg.pointsPerCashUnit);
    setRupeesPerCashUnit(cfg.rupeesPerCashUnit);
    setShareMessage(siteSettings.referralShareMessage ?? '');
  }, [siteSettings]);

  const safePointsPerUnit = Math.max(10, Math.min(10000, Math.floor(Number(pointsPerCashUnit) || 10)));
  const safeRupeesPerUnit = Math.max(1, Math.min(1000, Math.floor(Number(rupeesPerCashUnit) || 1)));
  const safeRewardPoints = Math.max(0, Math.min(100000, Math.floor(Number(rewardPoints) || 0)));
  const previewRupeesEach = Math.max(
    0,
    Math.min(5000, Math.floor((safeRewardPoints / safePointsPerUnit) * safeRupeesPerUnit))
  );
  const isWholeConversion = (safeRewardPoints * safeRupeesPerUnit) % safePointsPerUnit === 0;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        referralEnabled,
        referralRewardPoints: safeRewardPoints,
        referralReferrerRewardInr: previewRupeesEach,
        referralFriendRewardInr: previewRupeesEach,
        pointsPerCashUnit: safePointsPerUnit,
        rupeesPerCashUnit: safeRupeesPerUnit,
        minPointsToConvert: safePointsPerUnit,
        referralShareMessage: shareMessage.trim(),
      });
      onNotify(
        `Saved! Both users earn ${formatPoints(safeRewardPoints)} (₹${previewRupeesEach} off) · ${safePointsPerUnit} pts = ₹${safeRupeesPerUnit}.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to update Refer & Earn settings.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const totals = useMemo(() => {
    let totalInr = 0;
    let totalPts = 0;
    for (const r of referrals) {
      const pairInr = (r.referrerRewardInr || 0) + (r.refereeRewardInr || 0);
      totalInr += pairInr;
      const pairPts =
        (r.referrerPoints || inrToPoints(r.referrerRewardInr || 0, siteSettings)) +
        (r.refereePoints || inrToPoints(r.refereeRewardInr || 0, siteSettings));
      totalPts += pairPts;
    }
    return { totalInr, totalPts };
  }, [referrals, siteSettings]);

  const topReferrers = useMemo(() => {
    const map = new Map<
      string,
      { name: string; code: string; count: number; earnedInr: number; earnedPts: number }
    >();
    for (const r of referrals) {
      const curr = map.get(r.referrerUid) ?? {
        name: r.referrerName,
        code: r.referralCode,
        count: 0,
        earnedInr: 0,
        earnedPts: 0,
      };
      curr.count += 1;
      curr.earnedInr += r.referrerRewardInr || 0;
      curr.earnedPts +=
        r.referrerPoints || inrToPoints(r.referrerRewardInr || 0, siteSettings);
      map.set(r.referrerUid, curr);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [referrals, siteSettings]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Refer &amp; Earn Points Controls
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Equal two-sided rewards: both the existing user and the new user get the exact same points &amp; discount value.
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-lg text-xs font-bold ${
            referralEnabled
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
          }`}
        >
          {referralEnabled ? 'Live for All Signed-In Users' : 'Paused'}
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Successful Referrals</p>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {referrals.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Points Issued</p>
          <p className="font-mono text-2xl font-bold text-[#059669] dark:text-emerald-400 mt-1 tabular-nums">
            {formatPoints(totals.totalPts)}
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            = ₹{totals.totalInr.toLocaleString('en-IN')} discount value
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Equal Reward</p>
          <p className="font-mono text-2xl font-bold text-[#3B5BDB] dark:text-[#60A5FA] mt-1 tabular-nums">
            {formatPoints(safeRewardPoints)} each
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            ₹{previewRupeesEach} each · {safePointsPerUnit} pts = ₹{safeRupeesPerUnit}
          </p>
        </div>
      </div>

      {/* Equal Points & Conversion Settings Form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Gift className="w-5 h-5 text-[#3B5BDB] dark:text-[#60A5FA]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Enable Refer &amp; Earn Program
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Visible to all signed-in learners (free &amp; paid) in the Left Sidebar.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {referralEnabled ? 'ON' : 'OFF'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={referralEnabled}
              onClick={() => setReferralEnabled(!referralEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                referralEnabled ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
              title={referralEnabled ? 'Refer & Earn is enabled' : 'Refer & Earn is disabled'}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  referralEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Equal Points per Referral (Both Users)
            </label>
            <input
              type="number"
              min={0}
              max={100000}
              required
              value={rewardPoints}
              onChange={(e) => setRewardPoints(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Recommended: 250 pts (= ₹25 each)
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Points per Conversion Unit
            </label>
            <input
              type="number"
              min={10}
              max={10000}
              required
              value={pointsPerCashUnit}
              onChange={(e) => setPointsPerCashUnit(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Min 10 pts (also sets lowest redemption step)
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Rupees (₹) per Unit
            </label>
            <input
              type="number"
              min={1}
              max={1000}
              required
              value={rupeesPerCashUnit}
              onChange={(e) => setRupeesPerCashUnit(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Example: 10 pts = ₹1 off any pass
            </p>
          </div>
        </div>

        {/* Live Conversion Preview */}
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <ArrowRightLeft className="w-4 h-4 text-[#3B5BDB] dark:text-[#60A5FA]" />
            <span>
              Rate: <strong className="font-mono">{safePointsPerUnit} pts = ₹{safeRupeesPerUnit}</strong> · Old user gets{' '}
              <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                +{safeRewardPoints} pts (₹{previewRupeesEach})
              </strong>{' '}
              &amp; New user gets{' '}
              <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                +{safeRewardPoints} pts (₹{previewRupeesEach})
              </strong>
            </span>
          </span>
          {!isWholeConversion && (
            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              Rounded down to ₹{previewRupeesEach} whole rupees per referral
            </span>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Default Share Invite Message
          </label>
          <textarea
            rows={2}
            value={shareMessage}
            onChange={(e) => setShareMessage(e.target.value)}
            maxLength={250}
            placeholder="Message included when a student shares their referral link..."
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#3B5BDB]"
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#3B5BDB] hover:bg-[#2563EB] disabled:opacity-50 rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Refer & Earn Settings'}
          </button>
        </div>
      </form>

      {/* Top Referrers & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Users className="w-4 h-4 text-[#3B5BDB] dark:text-[#60A5FA]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Top Referrers</h3>
          </div>
          {topReferrers.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No referrals recorded yet.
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
                      {formatPoints(item.earnedPts)} (₹{item.earnedInr})
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">{item.count} invites</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Recent Referral Claims
            </h3>
          </div>
          {referrals.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Referral claims will appear here live as friends apply codes.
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
                        <span className="font-normal text-slate-500 dark:text-slate-400">used</span>{' '}
                        <span className="font-mono text-[#3B5BDB] dark:text-[#60A5FA]">
                          {r.referralCode}
                        </span>
                      </p>
                      <p className="text-slate-400">
                        Invited by {r.referrerName}
                        {r.referrerUsername ? ` (@${r.referrerUsername})` : ''} ·{' '}
                        {formatDateTimeShort(r.createdAt)}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-[#059669] dark:text-emerald-400 shrink-0 text-right">
                      +{formatPoints(pts)} ea
                      <span className="block text-[10px] font-normal text-slate-400">
                        ₹{r.referrerRewardInr} each
                      </span>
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

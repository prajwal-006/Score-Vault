import { useEffect, useMemo, useState } from 'react';
import { Gift, IndianRupee, Save, Users } from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../data/seedPlatform';
import { saveSiteSettings } from '../../lib/platformService';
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
  const [referralEnabled, setReferralEnabled] = useState(siteSettings.referralEnabled !== false);
  const [referrerReward, setReferrerReward] = useState<number>(
    siteSettings.referralReferrerRewardInr ??
      DEFAULT_SITE_SETTINGS.referralReferrerRewardInr ??
      30
  );
  const [friendReward, setFriendReward] = useState<number>(
    siteSettings.referralFriendRewardInr ??
      DEFAULT_SITE_SETTINGS.referralFriendRewardInr ??
      20
  );
  const [shareMessage, setShareMessage] = useState<string>(
    siteSettings.referralShareMessage ?? DEFAULT_SITE_SETTINGS.referralShareMessage ?? ''
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setReferralEnabled(siteSettings.referralEnabled !== false);
    setReferrerReward(
      siteSettings.referralReferrerRewardInr ??
        DEFAULT_SITE_SETTINGS.referralReferrerRewardInr ??
        30
    );
    setFriendReward(
      siteSettings.referralFriendRewardInr ??
        DEFAULT_SITE_SETTINGS.referralFriendRewardInr ??
        20
    );
    setShareMessage(
      siteSettings.referralShareMessage ?? DEFAULT_SITE_SETTINGS.referralShareMessage ?? ''
    );
  }, [siteSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        referralEnabled,
        referralReferrerRewardInr: Math.max(0, Math.min(5000, Math.floor(Number(referrerReward)))),
        referralFriendRewardInr: Math.max(0, Math.min(5000, Math.floor(Number(friendReward)))),
        referralShareMessage: shareMessage.trim(),
      });
      onNotify(
        `Refer & Earn updated live! Sharer earns ₹${Math.floor(Number(referrerReward))}, Friend gets ₹${Math.floor(Number(friendReward))}.`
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

  const totalPayoutInr = useMemo(
    () =>
      referrals.reduce(
        (sum, r) => sum + (r.referrerRewardInr || 0) + (r.refereeRewardInr || 0),
        0
      ),
    [referrals]
  );

  const topReferrers = useMemo(() => {
    const map = new Map<string, { name: string; code: string; count: number; earned: number }>();
    for (const r of referrals) {
      const curr = map.get(r.referrerUid) ?? {
        name: r.referrerName,
        code: r.referralCode,
        count: 0,
        earned: 0,
      };
      curr.count += 1;
      curr.earned += r.referrerRewardInr || 0;
      map.set(r.referrerUid, curr);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [referrals]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Refer &amp; Earn Controls
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Controls Refer &amp; Earn in the Left Sidebar, reward amounts, and WhatsApp/SMS invite text.
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-lg text-xs font-bold ${
            referralEnabled
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
          }`}
        >
          {referralEnabled ? 'Live in Sidebar' : 'Hidden from Sidebar'}
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Successful Referrals</p>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {referrals.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Wallet Credits Issued</p>
          <p className="font-mono text-2xl font-bold text-[#059669] dark:text-emerald-400 mt-1">
            ₹{totalPayoutInr}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Current Per-Share Payout</p>
          <p className="font-mono text-2xl font-bold text-[#1D4ED8] dark:text-blue-400 mt-1">
            ₹{referrerReward} / ₹{friendReward}
          </p>
        </div>
      </div>

      {/* Live Reward Settings Form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Gift className="w-5 h-5 text-[#1D4ED8] dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Enable Refer &amp; Earn in Left Sidebar
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Turn off to hide Refer &amp; Earn from the sidebar immediately.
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
              title={referralEnabled ? 'Refer a Friend is enabled' : 'Refer a Friend is disabled'}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  referralEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Referrer Earns per Friend (₹ / pts · Unlimited Friends)
            </label>
            <div className="relative">
              <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="number"
                min={0}
                max={5000}
                required
                value={referrerReward}
                onChange={(e) => setReferrerReward(Number(e.target.value))}
                className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              New User Registration Bonus (₹ / pts · On Sign-Up Only)
            </label>
            <div className="relative">
              <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="number"
                min={0}
                max={5000}
                required
                value={friendReward}
                onChange={(e) => setFriendReward(Number(e.target.value))}
                className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>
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
            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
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
            <Users className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" />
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
                      ₹{item.earned}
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
              {referrals.slice(0, 20).map((r) => (
                <div key={r.id} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {r.refereeName}
                      {r.refereeUsername ? (
                        <span className="ml-1 font-mono text-[11px] text-amber-700 dark:text-amber-300">
                          @{r.refereeUsername}
                        </span>
                      ) : null}{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">used</span>{' '}
                      <span className="font-mono text-[#1D4ED8] dark:text-blue-400">
                        {r.referralCode}
                      </span>
                    </p>
                    <p className="text-slate-400">
                      Referred by {r.referrerName}
                      {r.referrerUsername ? ` (@${r.referrerUsername})` : ''} ·{' '}
                      {formatDateTimeShort(r.createdAt)}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-[#059669] dark:text-emerald-400 shrink-0">
                    +₹{r.referrerRewardInr}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

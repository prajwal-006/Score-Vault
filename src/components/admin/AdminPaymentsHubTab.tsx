import { useState } from 'react';
import { Loader2, QrCode, ShieldCheck, Zap } from 'lucide-react';
import { saveSiteSettings } from '../../lib/platformService';
import type {
  AdminAccessContext,
  CouponCode,
  PricingPlan,
  ScoreVaultPaymentRecord,
  SiteSettings,
  UserProfile,
  UserSubscriptionRecord,
} from '../../types/platform';
import { AdminManualQrTab } from './AdminManualQrTab';
import { AdminPaymentsTab } from './AdminPaymentsTab';

interface AdminPaymentsHubTabProps {
  siteSettings: SiteSettings;
  adminAccess: AdminAccessContext;
  users: UserProfile[];
  pricingPlans: PricingPlan[];
  coupons: CouponCode[];
  payments: ScoreVaultPaymentRecord[];
  subscriptions: UserSubscriptionRecord[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type PaymentHubView = 'qr' | 'razorpay';

export function AdminPaymentsHubTab({
  siteSettings,
  adminAccess,
  users,
  pricingPlans,
  coupons,
  payments,
  subscriptions,
  onNotify,
}: AdminPaymentsHubTabProps) {
  const isRazorpayOn = siteSettings.razorpayEnabled !== false;
  const isManualQrOn = Boolean(siteSettings.manualQrModeEnabled);

  const [subView, setSubView] = useState<PaymentHubView>(
    !isRazorpayOn && isManualQrOn ? 'qr' : isManualQrOn ? 'qr' : 'razorpay'
  );
  const [savingGateway, setSavingGateway] = useState<'razorpay' | 'manual_qr' | null>(null);

  const handleToggleRazorpay = async () => {
    if (savingGateway) return;
    const nextRazorpay = !isRazorpayOn;
    // Fail-safe: switching Razorpay OFF keeps Manual QR working automatically
    const nextManualQr = nextRazorpay ? isManualQrOn : true;
    setSavingGateway('razorpay');
    try {
      await saveSiteSettings({
        ...siteSettings,
        razorpayEnabled: nextRazorpay,
        manualQrModeEnabled: nextManualQr,
      });
      if (!nextRazorpay && !isManualQrOn) {
        setSubView('qr');
        onNotify('Razorpay switched OFF. Manual QR automatically activated so checkouts keep working.');
      } else if (!nextRazorpay) {
        setSubView('qr');
        onNotify('Razorpay switched OFF. Manual QR stays active for all student checkouts.');
      } else {
        onNotify(
          nextManualQr
            ? 'Razorpay switched ON. Both Razorpay and Manual QR are now available.'
            : 'Razorpay switched ON.'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update Razorpay setting.', 'error');
    } finally {
      setSavingGateway(null);
    }
  };

  const handleToggleManualQr = async () => {
    if (savingGateway) return;
    const nextManualQr = !isManualQrOn;
    // Fail-safe: switching Manual QR OFF keeps Razorpay working automatically
    const nextRazorpay = nextManualQr ? isRazorpayOn : true;
    setSavingGateway('manual_qr');
    try {
      await saveSiteSettings({
        ...siteSettings,
        razorpayEnabled: nextRazorpay,
        manualQrModeEnabled: nextManualQr,
      });
      if (!nextManualQr && !isRazorpayOn) {
        setSubView('razorpay');
        onNotify('Manual QR switched OFF. Razorpay automatically activated so checkouts keep working.');
      } else if (!nextManualQr) {
        setSubView('razorpay');
        onNotify('Manual QR switched OFF. Razorpay stays active for all student checkouts.');
      } else {
        onNotify(
          nextRazorpay
            ? 'Manual QR switched ON. Both Manual QR and Razorpay are now available.'
            : 'Manual QR switched ON.'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update Manual QR setting.', 'error');
    } finally {
      setSavingGateway(null);
    }
  };

  const activeSummary =
    isRazorpayOn && isManualQrOn
      ? 'Both Active (Students can choose either)'
      : isManualQrOn
      ? 'Manual QR Active (Razorpay OFF)'
      : 'Razorpay Active (Manual QR OFF)';

  return (
    <div className="space-y-5">
      {/* Unified Payment Gateways Switchboard */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Payment Gateway Control (Razorpay &amp; Manual QR)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Switch off either option anytime — the other gateway stays active so student payments
              never stop.
            </p>
          </div>
          <span className="inline-flex items-center px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-800 dark:text-slate-200 shrink-0 self-start sm:self-center">
            {activeSummary}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Razorpay Switch */}
          <div
            className={`rounded-xl border p-4 flex items-center justify-between gap-3 transition-colors ${
              isRazorpayOn
                ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/45 dark:bg-emerald-500/5'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isRazorpayOn
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200/70 dark:bg-slate-800 text-slate-400'
                }`}
              >
                <Zap className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-950 dark:text-white">
                    Razorpay Checkout
                  </h3>
                  <span
                    className={`text-[11px] font-bold ${
                      isRazorpayOn
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isRazorpayOn ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Cards, NetBanking, UPI Intent &amp; AutoPay mandates
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isRazorpayOn}
              aria-label="Toggle Razorpay Checkout"
              disabled={savingGateway !== null}
              onClick={() => void handleToggleRazorpay()}
              className={`relative inline-flex h-7 w-13 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                isRazorpayOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              {savingGateway === 'razorpay' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mx-auto text-white" />
              ) : (
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    isRazorpayOn ? 'translate-x-7' : 'translate-x-1'
                  }`}
                />
              )}
            </button>
          </div>

          {/* Manual QR Switch */}
          <div
            className={`rounded-xl border p-4 flex items-center justify-between gap-3 transition-colors ${
              isManualQrOn
                ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/45 dark:bg-emerald-500/5'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isManualQrOn
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200/70 dark:bg-slate-800 text-slate-400'
                }`}
              >
                <QrCode className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-950 dark:text-white">
                    Manual QR &amp; UTR Verify
                  </h3>
                  <span
                    className={`text-[11px] font-bold ${
                      isManualQrOn
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isManualQrOn ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  UPI QR scan, UTR submission &amp; instant 1-tap approval
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isManualQrOn}
              aria-label="Toggle Manual QR Verification"
              disabled={savingGateway !== null}
              onClick={() => void handleToggleManualQr()}
              className={`relative inline-flex h-7 w-13 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                isManualQrOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              {savingGateway === 'manual_qr' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mx-auto text-white" />
              ) : (
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    isManualQrOn ? 'translate-x-7' : 'translate-x-1'
                  }`}
                />
              )}
            </button>
          </div>
        </div>

        {/* Sub-view Switcher inside the same page */}
        <div className="pt-1 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubView('qr')}
            className={`h-9 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              subView === 'qr'
                ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Manual QR Setup, UTR Queue &amp; Direct Grant</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('razorpay')}
            className={`h-9 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              subView === 'razorpay'
                ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Razorpay AutoPay &amp; Transactions ({payments.length})</span>
          </button>
        </div>
      </section>

      {subView === 'qr' ? (
        <AdminManualQrTab
          siteSettings={siteSettings}
          adminAccess={adminAccess}
          users={users}
          pricingPlans={pricingPlans}
          coupons={coupons}
          onNotify={onNotify}
          embeddedMode
        />
      ) : (
        <AdminPaymentsTab
          payments={payments}
          subscriptions={subscriptions}
          users={users}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

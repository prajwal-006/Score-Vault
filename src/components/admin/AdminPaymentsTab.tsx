import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Gift,
  IndianRupee,
  Loader2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Search,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  computeMonthlyMrrContributionINR,
  formatShortDate,
  formatSubscriptionStatusLabel,
} from '../../data/subscriptionPlans';
import {
  adminCancelSubscription,
  adminGrantManualAccessDays,
  adminPauseSubscription,
  adminRefundPayment,
  adminResumeSubscription,
  fetchPaymentAuditLogs,
  type PaymentAuditLogEntry,
} from '../../lib/billingService';
import type {
  ScoreVaultPaymentRecord,
  UserProfile,
  UserSubscriptionRecord,
} from '../../types/platform';

interface AdminPaymentsTabProps {
  payments: ScoreVaultPaymentRecord[];
  subscriptions?: UserSubscriptionRecord[];
  users?: UserProfile[];
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

type LedgerViewTab = 'subscriptions' | 'transactions';
type SubStatusFilter = 'all' | 'active' | 'pending' | 'paused' | 'cancelled';
type TxStatusFilter = 'all' | 'captured' | 'refunded' | 'autopay' | 'one_time';

function toMillis(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function formatDateTime(ms: number): string {
  if (!ms) return 'Just now';
  try {
    return new Date(ms).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const AdminPaymentsTab: React.FC<AdminPaymentsTabProps> = ({
  payments,
  subscriptions = [],
  users = [],
  onNotify,
}) => {
  const [activeView, setActiveView] = useState<LedgerViewTab>('subscriptions');
  const [auditLogs, setAuditLogs] = useState<PaymentAuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLoaded, setAuditLoaded] = useState(false);

  const loadAuditLogs = async () => {
    setAuditLoading(true);
    try {
      const entries = await fetchPaymentAuditLogs();
      setAuditLogs(entries);
      setAuditLoaded(true);
    } finally {
      setAuditLoading(false);
    }
  };
  const [search, setSearch] = useState('');
  const [subFilter, setSubFilter] = useState<SubStatusFilter>('all');
  const [txFilter, setTxFilter] = useState<TxStatusFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Cancel Subscription Modal State
  const [cancelTarget, setCancelTarget] = useState<UserSubscriptionRecord | null>(null);
  const [cancelMode, setCancelMode] = useState<'cycle_end' | 'immediate'>('cycle_end');

  // Refund Modal State
  const [refundTarget, setRefundTarget] = useState<ScoreVaultPaymentRecord | null>(null);
  const [refundAmountINR, setRefundAmountINR] = useState('');
  const [refundReason, setRefundReason] = useState('');

  // Manual Access Grant Modal State
  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantUserId, setGrantUserId] = useState('');
  const [grantDays, setGrantDays] = useState('30');
  const [grantPlanTitle, setGrantPlanTitle] = useState('Admin Complimentary Pro Access');
  const [grantReason, setGrantReason] = useState('');
  const [grantBusy, setGrantBusy] = useState(false);

  const notify = (text: string, tone: 'success' | 'error' = 'success') => {
    setStatusFeedback({ tone, text });
    onNotify?.(text, tone);
  };

  // =========================================================================
  // 4 Required KPI Metrics
  // =========================================================================
  const kpis = useMemo(() => {
    let activeAutoPaySubscribers = 0;
    let mrrINR = 0;
    let pendingMandates = 0;

    for (const sub of subscriptions) {
      if (
        sub.billingType === 'autopay' &&
        (sub.status === 'active' || sub.status === 'authenticated')
      ) {
        activeAutoPaySubscribers += 1;
        mrrINR += computeMonthlyMrrContributionINR(sub);
      }
      if (sub.status === 'pending' || sub.status === 'halted') {
        pendingMandates += 1;
      }
    }

    let totalRefundsINR = 0;
    let refundedCount = 0;
    for (const pay of payments) {
      if (pay.status === 'refunded' || pay.status === 'partially_refunded') {
        refundedCount += 1;
        const refundedInr =
          pay.refundedAmountPaise && pay.refundedAmountPaise > 0
            ? Math.round(pay.refundedAmountPaise / 100)
            : pay.amountINR;
        totalRefundsINR += refundedInr;
      }
    }

    return {
      activeAutoPaySubscribers,
      mrrINR,
      pendingMandates,
      totalRefundsINR,
      refundedCount,
    };
  }, [subscriptions, payments]);

  // =========================================================================
  // Filtered Subscriptions & Transactions
  // =========================================================================
  const filteredSubscriptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subscriptions.filter((sub) => {
      if (subFilter === 'active' && sub.status !== 'active' && sub.status !== 'authenticated') {
        return false;
      }
      if (subFilter === 'pending' && sub.status !== 'pending' && sub.status !== 'halted') {
        return false;
      }
      if (subFilter === 'paused' && sub.status !== 'paused') return false;
      if (
        subFilter === 'cancelled' &&
        sub.status !== 'cancelled' &&
        sub.status !== 'completed'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        sub.razorpaySubscriptionId.toLowerCase().includes(q) ||
        (sub.userEmail || '').toLowerCase().includes(q) ||
        (sub.userName || '').toLowerCase().includes(q) ||
        sub.userId.toLowerCase().includes(q) ||
        sub.planName.toLowerCase().includes(q)
      );
    });
  }, [subscriptions, subFilter, search]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (txFilter === 'refunded' && p.status !== 'refunded' && p.status !== 'partially_refunded') {
        return false;
      }
      if (
        txFilter === 'captured' &&
        p.status !== 'captured' &&
        p.status !== 'test_captured'
      ) {
        return false;
      }
      if (txFilter === 'autopay' && p.billingType !== 'autopay' && p.paymentType !== 'subscription') {
        return false;
      }
      if (txFilter === 'one_time' && (p.billingType === 'autopay' || p.paymentType === 'subscription')) {
        return false;
      }
      if (!q) return true;
      return (
        (p.paymentId || '').toLowerCase().includes(q) ||
        (p.razorpayPaymentId || '').toLowerCase().includes(q) ||
        (p.razorpaySubscriptionId || '').toLowerCase().includes(q) ||
        (p.userEmail || '').toLowerCase().includes(q) ||
        (p.username || '').toLowerCase().includes(q) ||
        (p.title || '').toLowerCase().includes(q) ||
        (p.uid || '').toLowerCase().includes(q)
      );
    });
  }, [payments, txFilter, search]);

  // =========================================================================
  // Admin Action Handlers
  // =========================================================================
  const handlePauseSub = async (sub: UserSubscriptionRecord) => {
    setBusyId(sub.id);
    try {
      const res = await adminPauseSubscription(sub.id);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to pause subscription.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleResumeSub = async (sub: UserSubscriptionRecord) => {
    setBusyId(sub.id);
    try {
      const res = await adminResumeSubscription(sub.id);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to resume subscription.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmCancelSub = async () => {
    if (!cancelTarget) return;
    setBusyId(cancelTarget.id);
    try {
      const res = await adminCancelSubscription(cancelTarget.id, cancelMode === 'cycle_end');
      notify(res.message);
      setCancelTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to cancel subscription.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const numInr = Number(refundAmountINR);
    if (!Number.isFinite(numInr) || numInr <= 0 || numInr > refundTarget.amountINR) {
      notify(`Enter a valid refund amount between ₹1 and ₹${refundTarget.amountINR}.`, 'error');
      return;
    }
    setBusyId(refundTarget.id);
    try {
      const res = await adminRefundPayment({
        paymentId: refundTarget.id,
        amountPaise: Math.round(numInr * 100),
        reason: refundReason.trim() || undefined,
      });
      notify(res.message);
      setRefundTarget(null);
      setRefundAmountINR('');
      setRefundReason('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Refund failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmManualGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUid = grantUserId.trim();
    const cleanDays = Math.floor(Number(grantDays) || 0);
    if (!cleanUid || cleanDays < 1 || cleanDays > 3650) {
      notify('Select a student (or enter UID) and valid days (1–3650).', 'error');
      return;
    }
    const matchedUser = users.find((u) => u.uid === cleanUid || u.email.toLowerCase() === cleanUid.toLowerCase());
    setGrantBusy(true);
    try {
      const res = await adminGrantManualAccessDays({
        userId: matchedUser?.uid || cleanUid,
        userEmail: matchedUser?.email || '',
        userName: matchedUser?.displayName || '',
        days: cleanDays,
        planTitle: grantPlanTitle.trim() || `Complimentary Access (${cleanDays}d)`,
        reason: grantReason.trim() || undefined,
      });
      notify(res.message);
      setGrantModalOpen(false);
      setGrantUserId('');
      setGrantReason('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to grant manual access.', 'error');
    } finally {
      setGrantBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
            Payments &amp; Subscriptions Control Panel
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage Razorpay AutoPay mandates, issue full or partial refunds, and grant complimentary
            access days.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setGrantModalOpen(true)}
          className="h-10 px-4 rounded-xl bg-[#4A7C59] hover:bg-[#3d674a] text-white text-xs font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 self-start sm:self-center"
        >
          <Gift className="w-4 h-4" />
          <span>Grant Manual Access Days</span>
        </button>
      </div>

      <p className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
        If a student pauses UPI AutoPay inside their UPI app (PhonePe, GPay, Paytm, etc.), only
        the student can resume it there — dashboard pause/resume applies only to subscriptions
        controlled via the Razorpay API.
      </p>

      {statusFeedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-3 ${
            statusFeedback.tone === 'error'
              ? 'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200'
              : 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <span>{statusFeedback.text}</span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 Required KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Active AutoPay Subscribers</span>
            <Users className="w-4 h-4 text-[#4A7C59] dark:text-emerald-400" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums">
            {kpis.activeAutoPaySubscribers.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Live UPI &amp; Card mandates
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Monthly Recurring Revenue</span>
            <IndianRupee className="w-4 h-4 text-[#4A7C59] dark:text-emerald-400" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-[#2E553A] dark:text-emerald-400 tabular-nums">
            ₹{kpis.mrrINR.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Normalized MRR (Quarterly / 3)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Pending / Retrying Mandates</span>
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">
            {kpis.pendingMandates.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            3-day grace &amp; halted renewals
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Total Refunds</span>
            <RotateCcw className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-rose-700 dark:text-rose-400 tabular-nums">
            ₹{kpis.totalRefundsINR.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {kpis.refundedCount} refunded {kpis.refundedCount === 1 ? 'payment' : 'payments'}
          </p>
        </div>
      </div>

      {/* Controls Bar: Table Switcher + Search + Status Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveView('subscriptions')}
              className={`h-8 px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeView === 'subscriptions'
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>Subscriptions ({subscriptions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView('transactions')}
              className={`h-8 px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeView === 'transactions'
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <IndianRupee className="w-3.5 h-3.5" />
              <span>Transactions ({payments.length})</span>
            </button>
          </div>

          {activeView === 'subscriptions' ? (
            <select
              value={subFilter}
              onChange={(e) => setSubFilter(e.target.value as SubStatusFilter)}
              aria-label="Filter subscription status"
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#4A7C59]"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="pending">Pending / Halted</option>
              <option value="paused">Paused</option>
              <option value="cancelled">Cancelled / Completed</option>
            </select>
          ) : (
            <select
              value={txFilter}
              onChange={(e) => setTxFilter(e.target.value as TxStatusFilter)}
              aria-label="Filter transaction type"
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#4A7C59]"
            >
              <option value="all">All Transactions</option>
              <option value="autopay">AutoPay Renewals</option>
              <option value="one_time">One-Time &amp; Grants</option>
              <option value="captured">Paid Only</option>
              <option value="refunded">Refunded Only</option>
            </select>
          )}
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search email, plan, sub_id, pay_id…"
            className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:border-[#4A7C59]"
          />
        </div>
      </div>

      {/* SUBSCRIPTIONS TABLE */}
      {activeView === 'subscriptions' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {filteredSubscriptions.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Repeat className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No subscriptions match your filter
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                AutoPay subscriptions and admin-granted access periods will appear here live.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Plan &amp; Mandate ID</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Period End</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Admin Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredSubscriptions.map((sub) => {
                    const isBusy = busyId === sub.id;
                    const canPause =
                      sub.status === 'active' ||
                      sub.status === 'authenticated' ||
                      sub.status === 'pending';
                    const canResume = sub.status === 'paused';
                    const canCancel =
                      sub.status !== 'cancelled' && sub.status !== 'completed';

                    return (
                      <tr
                        key={sub.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {sub.userName || sub.userEmail || sub.userId.slice(0, 12)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                            {sub.userEmail || sub.userId}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {sub.planName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {sub.razorpaySubscriptionId} ·{' '}
                            {sub.billingType === 'autopay' ? 'AutoPay' : 'Manual'}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              sub.status === 'active' || sub.status === 'authenticated'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : sub.status === 'pending' || sub.status === 'halted'
                                ? 'text-amber-700 dark:text-amber-400'
                                : sub.status === 'paused'
                                ? 'text-sky-700 dark:text-sky-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {formatSubscriptionStatusLabel(sub.status)}
                          </span>
                          {sub.cancelAtCycleEnd && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              Ends at cycle end
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                          {formatShortDate(sub.currentPeriodEnd)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                          {sub.amountINR > 0 ? `₹${sub.amountINR.toLocaleString('en-IN')}` : '₹0 (Grant)'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canPause && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handlePauseSub(sub)}
                                className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Pause className="w-3 h-3" />
                                )}
                                <span>Pause</span>
                              </button>
                            )}
                            {canResume && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleResumeSub(sub)}
                                className="h-7 px-2.5 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Play className="w-3 h-3" />
                                )}
                                <span>Resume</span>
                              </button>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setCancelTarget(sub);
                                  setCancelMode('cycle_end');
                                }}
                                className="h-7 px-2.5 rounded-lg border border-rose-200 dark:border-rose-500/30 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <XCircle className="w-3 h-3" />
                                <span>Cancel</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TRANSACTIONS TABLE */}
      {activeView === 'transactions' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {filteredPayments.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <IndianRupee className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No matching transactions found
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Captured Razorpay payments, AutoPay charges, and refunds will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Item &amp; Payment ID</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredPayments.map((pay) => {
                    const isBusy = busyId === pay.id;
                    const canRefund = pay.amountINR > 0 && pay.status !== 'refunded';
                    return (
                      <tr
                        key={pay.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          {formatDateTime(toMillis(pay.createdAt))}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {pay.username ? `@${pay.username}` : pay.userEmail || pay.uid.slice(0, 10)}
                          </p>
                          {pay.userEmail && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                              {pay.userEmail}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[230px]">
                            {pay.title}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {pay.razorpayPaymentId || pay.paymentId}
                            {pay.refundId ? ` · ${pay.refundId}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                          ₹{pay.amountINR.toLocaleString('en-IN')}
                          {pay.refundedAmountPaise ? (
                            <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                              -₹{Math.round(pay.refundedAmountPaise / 100)} refunded
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              pay.status === 'refunded'
                                ? 'text-rose-700 dark:text-rose-400'
                                : pay.status === 'partially_refunded'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {pay.status === 'refunded'
                              ? 'Refunded'
                              : pay.status === 'partially_refunded'
                              ? 'Partial Refund'
                              : pay.provider === 'admin_grant'
                              ? 'Manual Grant'
                              : 'Captured'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canRefund && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setRefundTarget(pay);
                                  setRefundAmountINR(String(pay.amountINR));
                                  setRefundReason('');
                                }}
                                className="h-7 px-2.5 rounded-lg border border-rose-200 dark:border-rose-500/30 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Refund</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Immutable Payment Audit Log */}
      <details
        onToggle={(e) => {
          if ((e.currentTarget as HTMLDetailsElement).open && !auditLoaded && !auditLoading) {
            void loadAuditLogs();
          }
        }}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
      >
        <summary className="px-5 py-3.5 flex items-center justify-between gap-2 cursor-pointer list-none hover:bg-slate-50/70 dark:hover:bg-slate-800/40 text-xs font-bold text-slate-900 dark:text-white">
          <span>Payment Admin Audit Log</span>
          <span className="font-mono text-[11px] font-semibold text-slate-500">
            {auditLoaded ? `${auditLogs.length} events` : 'Expand'}
          </span>
        </summary>
        <div className="px-5 pb-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Immutable trail of pauses, resumes, cancellations, refunds, and manual grants.
            </p>
            <button
              type="button"
              onClick={() => void loadAuditLogs()}
              disabled={auditLoading}
              className="text-[11px] font-bold text-[#4A7C59] dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
            >
              {auditLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          {auditLoading && auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">Loading audit log…</p>
          ) : auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No admin payment actions recorded yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs min-w-[540px]">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2">Time</th>
                    <th className="px-3 py-2">Admin</th>
                    <th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Target</th>
                    <th className="px-3 py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300 truncate max-w-[160px]">
                        {log.adminEmail || log.adminId}
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900 dark:text-white capitalize">
                        {log.action.replace('_', ' ')}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[160px]">
                        {log.targetType}:{log.targetId}
                      </td>
                      <td className="px-3 py-2 text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                        {log.reason || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </details>

      {/* MODAL 1: Cancel Subscription (Immediate vs Cycle End) */}
      {cancelTarget && (
        <div
          onClick={() => setCancelTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Cancel Subscription
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {cancelTarget.userEmail || cancelTarget.userId} · {cancelTarget.planName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="radio"
                  name="cancelMode"
                  checked={cancelMode === 'cycle_end'}
                  onChange={() => setCancelMode('cycle_end')}
                  className="mt-0.5"
                />
                <div className="text-xs">
                  <p className="font-bold text-slate-900 dark:text-white">
                    Cancel at End of Cycle (Recommended)
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Stops renewal; student retains access until{' '}
                    {formatShortDate(cancelTarget.currentPeriodEnd)}.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-rose-200 dark:border-rose-500/30 cursor-pointer">
                <input
                  type="radio"
                  name="cancelMode"
                  checked={cancelMode === 'immediate'}
                  onChange={() => setCancelMode('immediate')}
                  className="mt-0.5"
                />
                <div className="text-xs">
                  <p className="font-bold text-rose-700 dark:text-rose-300">
                    Cancel Immediately &amp; Revoke Access
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Terminates AutoPay mandate and immediately revokes premium access.
                  </p>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Keep Active
              </button>
              <button
                type="button"
                disabled={busyId === cancelTarget.id}
                onClick={() => void handleConfirmCancelSub()}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busyId === cancelTarget.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Cancellation</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Full / Partial Refund */}
      {refundTarget && (
        <div
          onClick={() => setRefundTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleConfirmRefund(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Issue Full or Partial Refund
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  {refundTarget.razorpayPaymentId || refundTarget.paymentId} · Paid ₹
                  {refundTarget.amountINR}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Refund Amount (INR · Max ₹{refundTarget.amountINR})
                </label>
                <input
                  type="number"
                  min={1}
                  max={refundTarget.amountINR}
                  required
                  value={refundAmountINR}
                  onChange={(e) => setRefundAmountINR(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono font-bold text-slate-950 dark:text-white tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Reason (Optional)
                </label>
                <input
                  type="text"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Duplicate charge / Student request"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Partial refunds and manual/comped grants preserve student access. Only a full
                refund of a paid transaction revokes access.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === refundTarget.id}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busyId === refundTarget.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Process Refund</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: Grant Manual Access Days (No Charge) */}
      {grantModalOpen && (
        <div
          onClick={() => setGrantModalOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleConfirmManualGrant(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Grant Manual Access Days
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Unlock All-Access mock tests for a student without charging Razorpay.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Student Email or UID
                </label>
                {users.length > 0 ? (
                  <select
                    required
                    value={grantUserId}
                    onChange={(e) => setGrantUserId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="">Select a registered student…</option>
                    {users.slice(0, 200).map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName || 'Student'} ({u.email || u.uid})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    value={grantUserId}
                    onChange={(e) => setGrantUserId(e.target.value)}
                    placeholder="Paste student UID"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Access Duration (Days)
                </label>
                <div className="flex items-center gap-1.5 mb-2">
                  {['7', '15', '30', '90', '180'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setGrantDays(d)}
                      className={`h-7 px-2.5 rounded-lg text-xs font-mono font-bold border cursor-pointer ${
                        grantDays === d
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-transparent'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={grantDays}
                  onChange={(e) => setGrantDays(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono font-bold text-slate-950 dark:text-white tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Pass Label
                </label>
                <input
                  type="text"
                  value={grantPlanTitle}
                  onChange={(e) => setGrantPlanTitle(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Internal Note (Optional)
                </label>
                <input
                  type="text"
                  value={grantReason}
                  onChange={(e) => setGrantReason(e.target.value)}
                  placeholder="e.g. Scholarship / Support extension"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={grantBusy}
                className="h-9 px-4 rounded-xl bg-[#4A7C59] hover:bg-[#3d674a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {grantBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Grant {grantDays}d Access</span>
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
};

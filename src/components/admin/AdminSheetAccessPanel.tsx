import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Copy,
  Loader2,
  Mail,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Sheet,
  Ticket,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminAccessOverview,
  formatDaysRemainingLabel,
  parseReminderDaysInput,
  runExpiryReminderCheckNow,
  saveMasterSheetConfig,
  sortByExpiryAsc,
  triggerSheetAutoSync,
  type AdminAccessOverviewResponse,
  type StudentAccessRow,
} from '../../lib/sheetAccessService';
import { formatIstDateTime } from '../../lib/istTime';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';

interface AdminSheetAccessPanelProps {
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const STATUS_BADGE: Record<StudentAccessRow['status'], { label: string; cls: string }> = {
  expires_today: {
    label: 'Expires Today',
    cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  },
  expiring_soon: {
    label: 'Expiring Soon',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  active: {
    label: 'Active',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  expired: {
    label: 'Expired',
    cls: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
  revoked: {
    label: 'Revoked',
    cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
  },
};

export function AdminSheetAccessPanel({ onNotify }: AdminSheetAccessPanelProps) {
  const [data, setData] = useState<AdminAccessOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [runningEmails, setRunningEmails] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [reminderDaysText, setReminderDaysText] = useState('7, 1, 0');
  const [autoEmailEnabled, setAutoEmailEnabled] = useState(true);
  const [emailCheckIntervalHours, setEmailCheckIntervalHours] = useState(6);
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'lte3' | 'lte7' | 'expired'>('all');
  const [copiedRenewal, setCopiedRenewal] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminAccessOverview();
      setData(res);
      setReminderDaysText(
        res.config.reminderDaysBefore?.length
          ? res.config.reminderDaysBefore.join(', ')
          : '7, 1, 0'
      );
      setAutoEmailEnabled(res.config.autoEmailEnabled !== false);
      setEmailCheckIntervalHours(res.config.emailCheckIntervalHours || 6);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not load Google Sheet access tracker.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleForceSync = async () => {
    setSyncing(true);
    try {
      const res = await triggerSheetAutoSync({ force: true });
      const aborted = res.abortedTabs?.length || 0;
      onNotify(
        aborted > 0
          ? `Header Lock skipped ${aborted} tab(s) due to mismatched headers. Existing access rows kept safe.`
          : `Synced ${res.studentAccessCount} student access row(s) and ${res.accessPassesCount} pass code(s) from Google Sheet.`,
        aborted > 0 ? 'error' : 'success'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Force sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveEmailSchedule = async () => {
    setSavingEmail(true);
    try {
      const days = parseReminderDaysInput(reminderDaysText);
      const saved = await saveMasterSheetConfig({
        reminderDaysBefore: days,
        autoEmailEnabled,
        emailCheckIntervalHours,
      });
      setReminderDaysText(saved.reminderDaysBefore.join(', '));
      onNotify(
        `Saved expiry email schedule (${days.join(', ')} day(s) before expiry, checked every ${emailCheckIntervalHours}h).`,
        'success'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save email frequency.', 'error');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleRunRemindersNow = async () => {
    setRunningEmails(true);
    try {
      const res = await runExpiryReminderCheckNow();
      onNotify(
        res.note ||
          `Reminder check finished: ${res.sentCount} sent, ${res.skippedCount} skipped, ${res.failedCount} failed.`,
        res.failedCount > 0 ? 'error' : 'success'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not run reminder check.', 'error');
    } finally {
      setRunningEmails(false);
    }
  };

  const handleCopyDeepLink = async (code: string) => {
    const url = `${window.location.origin}/?redeem=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(code);
      onNotify(`Copied QR / deep-link pass URL for ${code}.`, 'success');
      window.setTimeout(() => setCopiedCode(null), 2200);
    } catch {
      onNotify(`Link: ${url}`, 'success');
    }
  };

  const sortedStudents = sortByExpiryAsc(data?.studentAccess || []);
  const activePassesList = data?.accessPasses || [];

  const expiryCounts = {
    all: sortedStudents.length,
    lte3: sortedStudents.filter(
      (r) =>
        r.isActive &&
        (r.status === 'expires_today' || (r.status !== 'expired' && r.status !== 'revoked' && r.daysRemaining <= 3))
    ).length,
    lte7: sortedStudents.filter(
      (r) =>
        r.isActive &&
        (r.status === 'expires_today' ||
          r.status === 'expiring_soon' ||
          (r.status !== 'expired' && r.status !== 'revoked' && r.daysRemaining <= 7))
    ).length,
    expired: sortedStudents.filter((r) => r.status === 'expired' || r.status === 'revoked' || !r.isActive).length,
  };

  const filteredStudents = sortedStudents.filter((r) => {
    if (expiryFilter === 'lte3') {
      return (
        r.isActive &&
        (r.status === 'expires_today' || (r.status !== 'expired' && r.status !== 'revoked' && r.daysRemaining <= 3))
      );
    }
    if (expiryFilter === 'lte7') {
      return (
        r.isActive &&
        (r.status === 'expires_today' ||
          r.status === 'expiring_soon' ||
          (r.status !== 'expired' && r.status !== 'revoked' && r.daysRemaining <= 7))
      );
    }
    if (expiryFilter === 'expired') {
      return r.status === 'expired' || r.status === 'revoked' || !r.isActive;
    }
    return true;
  });

  const handleCopyRenewalList = async () => {
    if (filteredStudents.length === 0) {
      onNotify('No students in this group to copy.', 'error');
      return;
    }
    const labelMap = {
      all: 'All Students',
      lte3: 'Expiring ≤3 Days',
      lte7: 'Expiring ≤7 Days',
      expired: 'Expired / Revoked',
    };
    const lines = [
      `Score Vault Renewal List — ${labelMap[expiryFilter]} (${filteredStudents.length})`,
      ...filteredStudents.map(
        (r) =>
          `${r.studentName || 'Student'} | ${r.studentEmail} | ${r.scope} | Expires: ${r.expiresAt || '—'} | isActive: ${r.isActive ? 'Yes' : 'No'} | ${formatDaysRemainingLabel(r)}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedRenewal(true);
      onNotify(`Copied ${filteredStudents.length} renewal row(s).`, 'success');
      window.setTimeout(() => setCopiedRenewal(false), 2200);
    } catch {
      onNotify('Could not copy renewal list to clipboard.', 'error');
    }
  };

  return (
    <section className="space-y-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
            <Sheet className="w-4 h-4" />
            Google-Sheet-Driven Access &amp; Expiry Tracker (Soonest First)
          </div>
          <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white">
            Student Access, QR Pass Codes &amp; Auto Expiry Emails
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
            To grant a manual purchase, add a row to the <span className="font-semibold">Student_Access</span> Google Sheet tab. Set <span className="font-mono">isActive = No</span> or a past <span className="font-mono">expiresAt</span> to revoke instantly. Active courses always sort with the earliest expiry at the top.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleForceSync()}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Force Sync Sheet
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            <Sheet className="w-3.5 h-3.5" />
            Sheet Settings
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
          Loading Google Sheet access tracker...
        </div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-950/40">
              <p className="text-[10px] font-bold text-slate-500 uppercase">Active Access</p>
              <p className="text-xl font-black text-emerald-600">{data?.stats.totalActive ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-950/40">
              <p className="text-[10px] font-bold text-slate-500 uppercase">Expiring ≤7d</p>
              <p className="text-xl font-black text-amber-600">{data?.stats.expiringWithin7Days ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-950/40">
              <p className="text-[10px] font-bold text-slate-500 uppercase">Expires Today</p>
              <p className="text-xl font-black text-rose-600">{data?.stats.expiresToday ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-950/40">
              <p className="text-[10px] font-bold text-slate-500 uppercase">Expired / Revoked</p>
              <p className="text-xl font-black text-slate-600 dark:text-slate-300">
                {data?.stats.expiredOrRevoked ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-950/40">
              <p className="text-[10px] font-bold text-slate-500 uppercase">Active Pass Codes</p>
              <p className="text-xl font-black text-[#0F172A] dark:text-[#FACC15]">
                {data?.stats.activeCodes ?? 0}
              </p>
            </div>
          </div>

          {/* Admin-Configurable Automated Expiry Email Schedule */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Automated Expiry Reminder Email Frequency
                </p>
              </div>
              <span className="text-[10px] font-semibold text-slate-500">
                {data?.emailConfigured
                  ? 'Backend email sender ready'
                  : 'Using Apps Script daily trigger inside Google Sheet (configure SMTP/Resend env to send from server too)'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <label className="space-y-1">
                <span className="block text-[10px] font-bold text-slate-500 uppercase">
                  Days Before Expiry
                </span>
                <input
                  type="text"
                  value={reminderDaysText}
                  onChange={(e) => setReminderDaysText(e.target.value)}
                  placeholder="7, 1, 0"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[10px] font-bold text-slate-500 uppercase">
                  Check Cadence
                </span>
                <select
                  value={emailCheckIntervalHours}
                  onChange={(e) => setEmailCheckIntervalHours(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  <option value={1}>Every 1 hour</option>
                  <option value={6}>Every 6 hours</option>
                  <option value={12}>Every 12 hours</option>
                  <option value={24}>Once daily (24h)</option>
                </select>
              </label>
              <label className="h-9 inline-flex items-center gap-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoEmailEnabled}
                  onChange={(e) => setAutoEmailEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Auto-send ON
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingEmail}
                  onClick={() => void handleSaveEmailSchedule()}
                  className="h-9 flex-1 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[#0F172A] dark:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingEmail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save
                </button>
                <button
                  type="button"
                  disabled={runningEmails}
                  onClick={() => void handleRunRemindersNow()}
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {runningEmails ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Check Now
                </button>
              </div>
            </div>
            {data?.lastEmailRunAt && (
              <p className="text-[10px] text-slate-500">
                Last automated reminder check: {formatIstDateTime(data.lastEmailRunAt)} · Duplicate tags (`7D_SENT`, `1D_SENT`, `EXPIRED_SENT`) block repeat emails automatically.
              </p>
            )}
          </div>

          {/* Student_Access Table — Auto-Sorted Ascending by expiresAt */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-500" />
                Student_Access (Soonest Expiring First)
              </h4>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                  {(
                    [
                      { id: 'all', label: `All (${expiryCounts.all})` },
                      { id: 'lte3', label: `≤3 Days (${expiryCounts.lte3})` },
                      { id: 'lte7', label: `≤7 Days (${expiryCounts.lte7})` },
                      { id: 'expired', label: `Expired (${expiryCounts.expired})` },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setExpiryFilter(pill.id)}
                      className={`px-2.5 py-1 rounded-lg cursor-pointer whitespace-nowrap transition-colors ${
                        expiryFilter === pill.id
                          ? pill.id === 'lte3'
                            ? 'bg-rose-600 text-white'
                            : pill.id === 'lte7'
                            ? 'bg-amber-500 text-[#0F172A]'
                            : 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyRenewalList()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0F172A] dark:bg-slate-800 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  {copiedRenewal ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                  {copiedRenewal ? 'Copied!' : 'Copy Renewal List'}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs min-w-[680px]">
                <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3.5 py-2.5">Student</th>
                    <th className="px-3.5 py-2.5">Scope / Course</th>
                    <th className="px-3.5 py-2.5">isActive</th>
                    <th className="px-3.5 py-2.5">Expires At (IST) ↑</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5">Reminders Sent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        {sortedStudents.length === 0
                          ? 'No rows synced yet. Connect your Master Google Sheet with a Student_Access tab and click Force Sync Sheet.'
                          : 'No students match this expiry filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((row) => {
                      const badge = STATUS_BADGE[row.status];
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="px-3.5 py-2.5">
                            <p className="font-bold text-slate-900 dark:text-white truncate max-w-[180px]">
                              {row.studentName || 'Student'}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 truncate max-w-[200px]">
                              {row.studentEmail}
                            </p>
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-800 dark:text-slate-200">
                            {row.scope}
                            <span className="block text-[10px] font-normal text-slate-400">
                              {row.source === 'access_pass_code' ? 'Redeemed Pass Code' : 'Google Sheet'}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                                row.isActive
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              }`}
                            >
                              {row.isActive ? 'Yes' : 'No'}
                            </span>
                            {row.purchasedOn && (
                              <span className="block text-[10px] font-mono text-slate-400 mt-0.5">
                                {row.purchasedOn}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono font-bold text-slate-900 dark:text-white">
                            {row.expiresAt || '—'}
                            <span className="block text-[10px] font-sans font-semibold text-slate-500">
                              {formatDaysRemainingLabel(row)}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${badge.cls}`}>
                              {row.status === 'active' && <CheckCircle2 className="w-3 h-3" />}
                              {(row.status === 'expiring_soon' || row.status === 'expires_today') && (
                                <AlertTriangle className="w-3 h-3" />
                              )}
                              {(row.status === 'expired' || row.status === 'revoked') && (
                                <XCircle className="w-3 h-3" />
                              )}
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            {row.reminderSent.length === 0 ? (
                              <span className="text-[11px] text-slate-400">None yet</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {row.reminderSent.map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-bold"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Access_Passes QR & Batch Code Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Ticket className="w-3.5 h-3.5 text-emerald-500" />
                Access_Passes (QR / Deep-Link Batch Codes)
              </h4>
              <span className="text-[11px] font-semibold text-slate-500">
                {activePassesList.length} code(s)
              </span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3.5 py-2.5">Code</th>
                    <th className="px-3.5 py-2.5">Scope</th>
                    <th className="px-3.5 py-2.5">Usage (Atomic)</th>
                    <th className="px-3.5 py-2.5">Expires At (IST)</th>
                    <th className="px-3.5 py-2.5">State</th>
                    <th className="px-3.5 py-2.5 text-right">QR / Deep-Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activePassesList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No redeemable pass codes synced yet. Add codes inside the <span className="font-semibold">Access_Passes</span> Google Sheet tab.
                      </td>
                    </tr>
                  ) : (
                    activePassesList.map((p) => {
                      const usable = p.isActive && !p.isExpired && p.remainingUses > 0;
                      return (
                        <tr key={p.code} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="px-3.5 py-2.5 font-mono font-extrabold text-[#0F172A] dark:text-[#FACC15]">
                            {p.code}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-200">
                            {p.scope}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100">
                            {p.usedCount} / {p.maxUses}
                            <span className="block text-[10px] font-sans font-normal text-slate-500">
                              {p.remainingUses} left
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {p.expiresAt || '—'}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                usable
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {usable
                                ? 'Active'
                                : p.isExpired
                                ? 'Expired'
                                : p.remainingUses <= 0
                                ? 'Maxed Out'
                                : 'Inactive'}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => void handleCopyDeepLink(p.code)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] cursor-pointer"
                            >
                              {copiedCode === p.code ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <QrCode className="w-3 h-3" />
                              )}
                              {copiedCode === p.code ? 'Copied!' : 'Copy Link'}
                              <Copy className="w-2.5 h-2.5 opacity-60" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <GoogleSheetsSyncModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSynced={() => void loadOverview()}
        onNotify={onNotify}
      />
    </section>
  );
}

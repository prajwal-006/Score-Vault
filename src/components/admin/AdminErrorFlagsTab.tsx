import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Download,
  ExternalLink,
  Flag,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  loadAllQuestionIssueReports,
  updateQuestionIssueReportStatus,
  type ReportedQuestionIssue,
} from '../../lib/studyVault';
import {
  subscribeToSupportQueries,
  updateSupportQueryTicket,
} from '../../lib/supportQueriesService';
import { fetchSyncStatusOverview } from '../../lib/sheetAccessService';
import { buildExactSheetUrl } from '../../lib/googleProductLinks';
import { auth, getAppCheckTokenHeader } from '../../lib/firebase';
import {
  buildMonitorCopyReport,
  clearResolvedLocalMonitorEvents,
  diagnoseLikelyReason,
  exportMonitorAlertsCsv,
  formatMonitorActorLabel,
  loadLocalMonitorEvents,
  updateLocalMonitorEventStatus,
  type MonitorActor,
  type MonitorAlertRecord,
  type MonitorCategory,
  type MonitorRole,
  type MonitorSeverity,
  type MonitorStatus,
} from '../../lib/errorMonitor';
import { formatIstTimestampExact, getTodayIsoIST } from '../../lib/istTime';
import type { MockTest, SupportQueryTicket, UpscTreeNode } from '../../types/platform';
import { DoubleConfirmModal, useDoubleConfirm } from './DoubleConfirmModal';

interface AdminErrorFlagsTabProps {
  adminEmail: string;
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type UnifiedSource = 'monitor' | 'question_report' | 'support_query';

interface UnifiedRow {
  rowKey: string;
  origin: UnifiedSource;
  rawAlert?: MonitorAlertRecord;
  rawReportId?: string;
  rawTicket?: SupportQueryTicket;
  severity: MonitorSeverity;
  category: MonitorCategory;
  errorCode: string;
  summary: string;
  likelyReason: string;
  dateIST: string;
  actor?: MonitorActor;
  actorLabel: string;
  affected: {
    exam?: string;
    testId?: string;
    questionId?: string;
    questionNumber?: number;
    rowNumber?: number;
    tabName?: string;
  };
  role: MonitorRole;
  count: number;
  firstSeenIST: string;
  lastSeenIST: string;
  lastSeenMs: number;
  status: MonitorStatus;
  context?: MonitorAlertRecord['context'];
  contactInfo?: string;
}

type QuickFilter = 'all' | 'critical' | 'warning' | 'unresolved' | 'today';
type SortKey = 'severity' | 'lastSeen' | 'count';

const SEVERITY_RANK: Record<MonitorSeverity, number> = {
  CRITICAL: 0,
  WARNING: 1,
  INFO: 2,
};

const SEVERITY_BADGE: Record<MonitorSeverity, string> = {
  CRITICAL: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70',
  WARNING: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60',
  INFO: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200 border border-sky-200 dark:border-sky-800/60',
};

const STATUS_BADGE: Record<MonitorStatus, string> = {
  open: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  investigating: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  resolved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  ignored: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

async function getAdminHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin sign-in required.');
  const idToken = await user.getIdToken();
  const appCheck = await getAppCheckTokenHeader();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
    ...appCheck,
  };
}

export function AdminErrorFlagsTab({
  adminEmail,
  tests,
  upscNodes,
  onNotify,
}: AdminErrorFlagsTabProps) {
  const [serverAlerts, setServerAlerts] = useState<MonitorAlertRecord[]>([]);
  const [localAlerts, setLocalAlerts] = useState<MonitorAlertRecord[]>(() =>
    loadLocalMonitorEvents()
  );
  const [localReports, setLocalReports] = useState<ReportedQuestionIssue[]>(() =>
    loadAllQuestionIssueReports()
  );
  const [queries, setQueries] = useState<SupportQueryTicket[]>([]);
  const [sheetSources, setSheetSources] = useState<
    Array<{ label: string; examKey: string; sheetUrlOrId: string }>
  >([]);

  const [loading, setLoading] = useState(true);
  const [auditing, setAuditing] = useState(false);
  const [serverNowIST, setServerNowIST] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('unresolved');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MonitorCategory>('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('severity');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [inspectRow, setInspectRow] = useState<UnifiedRow | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { doubleConfirmRequest, requestDoubleConfirm, closeDoubleConfirm } = useDoubleConfirm();

  const loadServerAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAdminHeaders();
      const resp = await fetch('/api/admin/monitoring/flags', { headers });
      if (resp.ok) {
        const json = (await resp.json()) as {
          ok: boolean;
          alerts?: MonitorAlertRecord[];
          serverNowIST?: string;
        };
        if (json.ok) {
          setServerAlerts(json.alerts || []);
          setServerNowIST(json.serverNowIST || '');
        }
      }
    } catch {
      // Fallback gracefully to local alerts if offline
    } finally {
      setLocalAlerts(loadLocalMonitorEvents());
      setLocalReports(loadAllQuestionIssueReports());
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadServerAlerts();
    const unsub = subscribeToSupportQueries((items) => setQueries(items));
    void fetchSyncStatusOverview()
      .then((res) => setSheetSources(res.examSources || []))
      .catch(() => {});
    return () => unsub();
  }, [loadServerAlerts]);

  const handleRunAuditNow = async () => {
    setAuditing(true);
    try {
      const headers = await getAdminHeaders();
      const resp = await fetch('/api/admin/monitoring/audit-now', {
        method: 'POST',
        headers,
      });
      if (!resp.ok) throw new Error('Could not run Sheet health audit.');
      const json = (await resp.json()) as { audited: number; auditedAtIST: string };
      onNotify(
        `Health audit completed at ${json.auditedAtIST} — ${json.audited} Sheet finding(s) processed.`,
        'success'
      );
      await loadServerAlerts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Audit failed.', 'error');
    } finally {
      setAuditing(false);
    }
  };

  // Merge server alerts + local runtime alerts (deduplicated by fingerprint), student reports & tickets
  const allRows = useMemo<UnifiedRow[]>(() => {
    const mergedAlertsMap = new Map<string, MonitorAlertRecord>();
    for (const a of localAlerts) {
      mergedAlertsMap.set(a.fingerprint, a);
    }
    for (const a of serverAlerts) {
      const prev = mergedAlertsMap.get(a.fingerprint);
      if (!prev || a.lastSeenMs >= prev.lastSeenMs || a.occurrenceCount >= prev.occurrenceCount) {
        mergedAlertsMap.set(a.fingerprint, a);
      }
    }

    const fromMonitor: UnifiedRow[] = Array.from(mergedAlertsMap.values()).map((a) => ({
      rowKey: `mon_${a.fingerprint}`,
      origin: 'monitor',
      rawAlert: a,
      severity: a.severity,
      category: a.category,
      errorCode: a.errorCode,
      summary: a.summary,
      likelyReason:
        a.likelyReason || diagnoseLikelyReason(a.errorCode, a.summary, a.context),
      dateIST: a.dateIST || String(a.lastSeenIST || '').slice(0, 10),
      actor: a.actor,
      actorLabel: formatMonitorActorLabel(a.actor, a.role),
      affected: a.affected || {},
      role: a.actor?.role || a.role,
      count: a.occurrenceCount || 1,
      firstSeenIST: a.firstSeenIST,
      lastSeenIST: a.lastSeenIST,
      lastSeenMs: a.lastSeenMs || 0,
      status: a.status,
      context: a.context,
    }));

    const fromReports: UnifiedRow[] = localReports.map((r) => {
      const ts = r.createdAt || Date.now();
      const ist = formatIstTimestampExact(ts);
      return {
        rowKey: `rep_${r.id}`,
        origin: 'question_report',
        rawReportId: r.id,
        severity: 'WARNING',
        category: 'Sheet',
        errorCode: 'QUESTION_REPORT',
        summary: `${r.reason || 'Question Issue'}${r.details ? ` — ${r.details}` : ''}`,
        likelyReason: diagnoseLikelyReason('QUESTION_REPORT', r.reason || ''),
        dateIST: ist.slice(0, 10),
        actorLabel: 'Student',
        affected: {
          testId: r.testId,
          questionId: r.questionId,
          questionNumber: r.questionNumber,
        },
        role: 'Student',
        count: 1,
        firstSeenIST: ist,
        lastSeenIST: ist,
        lastSeenMs: ts,
        status: r.status === 'resolved' ? 'resolved' : 'open',
      };
    });

    const fromTickets: UnifiedRow[] = queries
      .filter(
        (q) =>
          q.category === 'test_technical' ||
          q.category === 'other' ||
          q.message.toLowerCase().includes('question')
      )
      .map((q) => {
        const testMatch = q.message.match(/test[_a-zA-Z0-9-]+/i);
        const qNumMatch = q.message.match(/\bQ\.?\s*(\d{1,3})\b/i);
        const ts =
          typeof q.createdAt === 'number'
            ? q.createdAt
            : q.createdAt && typeof (q.createdAt as { toMillis?: () => number }).toMillis === 'function'
            ? (q.createdAt as { toMillis: () => number }).toMillis()
            : Date.now();
        const ist = formatIstTimestampExact(ts);
        const errCode = q.category === 'test_technical' ? 'EXAM_BUG_TICKET' : 'STUDENT_FLAG';
        return {
          rowKey: `sq_${q.id}`,
          origin: 'support_query',
          rawTicket: q,
          severity: q.category === 'test_technical' ? 'CRITICAL' : 'WARNING',
          category: q.category === 'test_technical' ? 'Frontend' : 'User',
          errorCode: errCode,
          summary: q.message,
          likelyReason: diagnoseLikelyReason(errCode, q.message),
          dateIST: ist.slice(0, 10),
          actor: {
            role: 'Student',
            email: q.contactInfo && q.contactInfo.includes('@') ? q.contactInfo : undefined,
            uid: q.userId || undefined,
          },
          actorLabel: q.contactInfo || (q.userId ? `UID:${q.userId.slice(0, 8)}` : 'Student'),
          affected: {
            testId: testMatch ? testMatch[0] : undefined,
            questionNumber: qNumMatch ? Number(qNumMatch[1]) : undefined,
          },
          role: 'Student',
          count: 1,
          firstSeenIST: ist,
          lastSeenIST: ist,
          lastSeenMs: ts,
          status: q.status === 'resolved' ? 'resolved' : 'open',
          contactInfo: q.contactInfo,
        };
      });

    return [...fromMonitor, ...fromReports, ...fromTickets];
  }, [serverAlerts, localAlerts, localReports, queries]);

  const todayIso = useMemo(() => getTodayIsoIST(), []);

  const counts = useMemo(() => {
    const unresolved = allRows.filter((r) => r.status === 'open' || r.status === 'investigating').length;
    const critical = allRows.filter((r) => r.severity === 'CRITICAL' && r.status !== 'resolved' && r.status !== 'ignored').length;
    const warning = allRows.filter((r) => r.severity === 'WARNING' && r.status !== 'resolved' && r.status !== 'ignored').length;
    const today = allRows.filter((r) => r.lastSeenIST.startsWith(todayIso)).length;
    return { all: allRows.length, critical, warning, unresolved, today };
  }, [allRows, todayIso]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allRows.filter((r) => {
      if (quickFilter === 'critical' && r.severity !== 'CRITICAL') return false;
      if (quickFilter === 'warning' && r.severity !== 'WARNING') return false;
      if (quickFilter === 'unresolved' && (r.status === 'resolved' || r.status === 'ignored')) return false;
      if (quickFilter === 'today' && !r.lastSeenIST.startsWith(todayIso)) return false;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (q) {
        const hay = `${r.summary} ${r.likelyReason} ${r.errorCode} ${r.category} ${r.actorLabel} ${r.actor?.email || ''} ${r.actor?.username || ''} ${r.actor?.uid || ''} ${r.affected.exam || ''} ${r.affected.testId || ''} ${r.affected.tabName || ''} ${r.role} ${r.dateIST}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortKey === 'count') {
        if (b.count !== a.count) return b.count - a.count;
      } else if (sortKey === 'lastSeen') {
        if (b.lastSeenMs !== a.lastSeenMs) return b.lastSeenMs - a.lastSeenMs;
      } else {
        const sDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
        if (sDiff !== 0) return sDiff;
      }
      return b.lastSeenMs - a.lastSeenMs;
    });
  }, [allRows, quickFilter, categoryFilter, search, sortKey, todayIso]);

  const formatAffected = (a: UnifiedRow['affected']) =>
    [
      a.tabName,
      a.exam,
      a.testId,
      a.questionNumber ? `Q${a.questionNumber}` : '',
      a.rowNumber ? `Row ${a.rowNumber}` : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'General';

  const resolveDeepLink = (row: UnifiedRow) => {
    const tid = row.affected.testId || '';
    const treeNode = tid
      ? upscNodes.find(
          (n) => n.nodeType === 'test' && (n.id === tid || n.title.toLowerCase().includes(tid.toLowerCase()))
        )
      : undefined;
    const mockMatch = tid ? tests.find((t) => t.id === tid) : undefined;
    const questions = treeNode?.questions || [];
    const qIdx = row.affected.questionId
      ? questions.findIndex((q) => q.id === row.affected.questionId)
      : row.affected.questionNumber && row.affected.questionNumber > 0
      ? row.affected.questionNumber - 1
      : -1;
    const question = qIdx >= 0 ? questions[qIdx] : undefined;
    const sheetMatch =
      sheetSources.find(
        (s) =>
          (row.affected.tabName || row.affected.exam || '').toLowerCase().includes(s.examKey.toLowerCase()) ||
          (treeNode?.title || '').toLowerCase().includes(s.examKey.toLowerCase())
      ) || sheetSources[0];
    const sheetHref = sheetMatch?.sheetUrlOrId
      ? buildExactSheetUrl(sheetMatch.sheetUrlOrId)
      : '';
    const qNum = qIdx >= 0 ? qIdx + 1 : row.affected.questionNumber;
    return {
      testTitle: treeNode?.title || mockMatch?.title || tid || row.affected.tabName || 'System Alert',
      sectionName:
        (question as { sectionName?: string } | undefined)?.sectionName ||
        treeNode?.sectionTag ||
        row.affected.tabName ||
        'General',
      questionNumber: qNum || 0,
      rowNumber: row.affected.rowNumber || 0,
      questionPrompt: question?.prompt || '',
      sheetLabel: sheetMatch?.label || 'Connected Google Sheet',
      sheetHref,
      searchKey: [tid || row.affected.tabName, qNum ? `Q${qNum}` : '', row.affected.rowNumber ? `Row ${row.affected.rowNumber}` : '']
        .filter(Boolean)
        .join(' ') || row.errorCode,
    };
  };

  const handleSetStatus = async (row: UnifiedRow, next: MonitorStatus) => {
    if (row.origin === 'monitor' && row.rawAlert) {
      const fp = row.rawAlert.fingerprint;
      setLocalAlerts(updateLocalMonitorEventStatus(fp, next));
      setServerAlerts((prev) =>
        prev.map((a) => (a.fingerprint === fp ? { ...a, status: next } : a))
      );
      try {
        const headers = await getAdminHeaders();
        await fetch('/api/admin/monitoring/status', {
          method: 'POST',
          headers,
          body: JSON.stringify({ fingerprint: fp, status: next }),
        });
      } catch {
        // local update already reflected
      }
      onNotify(`Alert marked ${next}.`, 'success');
      return;
    }

    if (row.origin === 'question_report' && row.rawReportId) {
      const mapped = next === 'resolved' || next === 'ignored' ? 'resolved' : 'open';
      setLocalReports(updateQuestionIssueReportStatus(row.rawReportId, mapped));
      onNotify(`Report marked ${mapped}.`, 'success');
      return;
    }

    if (row.origin === 'support_query' && row.rawTicket) {
      const mapped = next === 'resolved' || next === 'ignored' ? 'resolved' : 'open';
      try {
        await updateSupportQueryTicket(row.rawTicket.id, {
          status: mapped,
          adminNote: `Updated to ${next} by ${adminEmail}`,
          resolvedBy: adminEmail,
        });
        onNotify(`Ticket marked ${mapped}.`, 'success');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not update ticket.', 'error');
      }
    }
  };

  const handleCopyReport = async (row: UnifiedRow) => {
    const text = row.rawAlert
      ? buildMonitorCopyReport(row.rawAlert)
      : [
          `[${row.severity}] ${row.category} — ${row.errorCode}`,
          `Summary: ${row.summary}`,
          `Likely Reason: ${row.likelyReason}`,
          `Who Faced It: ${row.actorLabel}${row.actor?.email ? ` (${row.actor.email})` : ''} | Role: ${row.role}`,
          `Affected: ${formatAffected(row.affected)}`,
          `Count: ${row.count} | Status: ${row.status.toUpperCase()}`,
          `Date (IST): ${row.dateIST}`,
          `First Seen: ${row.firstSeenIST}`,
          `Last Seen: ${row.lastSeenIST}`,
          row.contactInfo ? `Contact: ${row.contactInfo}` : '',
        ]
          .filter(Boolean)
          .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(row.rowKey);
      onNotify('Copied structured error report (IST-timestamped).', 'success');
      window.setTimeout(() => setCopiedId(null), 2200);
    } catch {
      onNotify('Clipboard unavailable.', 'error');
    }
  };

  const handleCopyKey = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedId(key);
      onNotify(`Copied "${key}" — press Ctrl+F in your Google Sheet to jump straight to this row.`, 'success');
      window.setTimeout(() => setCopiedId(null), 2200);
    } catch {
      onNotify('Clipboard unavailable.', 'error');
    }
  };

  const inspectTarget = inspectRow ? resolveDeepLink(inspectRow) : null;

  const handleExportCsv = () => {
    try {
      const csv = exportMonitorAlertsCsv(
        filteredRows.map((r) => ({
          severity: r.severity,
          category: r.category,
          errorCode: r.errorCode,
          summary: r.summary,
          likelyReason: r.likelyReason,
          actorLabel: r.actorLabel,
          actorEmail: r.actor?.email,
          actorUid: r.actor?.uid,
          role: r.role,
          affectedLabel: formatAffected(r.affected),
          count: r.count,
          dateIST: r.dateIST,
          firstSeenIST: r.firstSeenIST,
          lastSeenIST: r.lastSeenIST,
          status: r.status,
          device: r.context?.deviceLabel || r.context?.userAgent,
          path: r.context?.url,
          online: r.context?.online === undefined ? '' : r.context.online ? 'Yes' : 'No',
        }))
      );
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scorevault-auditor-${todayIso}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`Exported ${filteredRows.length} audit log row(s) to CSV.`, 'success');
    } catch {
      onNotify('Could not export CSV.', 'error');
    }
  };

  const handleClearResolved = async () => {
    try {
      setLocalAlerts(clearResolvedLocalMonitorEvents());
      setServerAlerts((prev) =>
        prev.filter((a) => a.status !== 'resolved' && a.status !== 'ignored')
      );
      try {
        const headers = await getAdminHeaders();
        await fetch('/api/admin/monitoring/clear-resolved', {
          method: 'POST',
          headers,
        });
      } catch {
        // local cleanup already done
      }
      onNotify('Cleared resolved and ignored audit entries.', 'success');
    } catch {
      onNotify('Could not clear resolved entries.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* 4-Card Auditor Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sv-card-coral p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-rose-800 dark:text-rose-200">
            Critical Open
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-rose-700 dark:text-rose-300 tabular-nums">
            {counts.critical}
          </p>
        </div>
        <div className="sv-card-amber p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-900 dark:text-amber-200">
            Warnings Open
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-800 dark:text-[#FACC15] tabular-nums">
            {counts.warning}
          </p>
        </div>
        <div className="sv-card-indigo p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-900 dark:text-indigo-200">
            Total Unresolved
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-indigo-800 dark:text-indigo-300 tabular-nums">
            {counts.unresolved}
          </p>
        </div>
        <div className="sv-card-teal p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-900 dark:text-emerald-200">
            Logged Today (IST)
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums">
            {counts.today}
          </p>
        </div>
      </div>

      <div className="sv-card p-5 space-y-4">
        {/* Header & Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
              <Flag className="w-4 h-4 text-rose-500" />
              System Auditor &amp; Error Flags
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Tracks every runtime crash, network fault, Drive/Sheet issue &amp; user flag with <strong>exact IST date/time</strong>, <strong>who faced it (@username)</strong>, <strong>short likely reason</strong>, and device context — crash-proof with offline fallback.
              {serverNowIST && (
                <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                  ({serverNowIST})
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={auditing}
              onClick={() => void handleRunAuditNow()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {auditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              Run Audit
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-soft)] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() =>
                requestDoubleConfirm({
                  title: 'Resolved Error Logs',
                  message: 'This will permanently clear all resolved and ignored audit entries from local and server error history.',
                  confirmLabel: 'Yes, Clear Logs (2/2)',
                  onConfirm: () => handleClearResolved(),
                })
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-soft)] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Resolved
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadServerAlerts()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-soft)] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Filter Bar + Search + Category */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--sv-surface-soft)] border border-[var(--sv-border)] text-[11px] font-bold">
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'critical', label: `Critical (${counts.critical})` },
                { id: 'warning', label: `Warning (${counts.warning})` },
                { id: 'unresolved', label: `Unresolved (${counts.unresolved})` },
                { id: 'today', label: `Today (${counts.today})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setQuickFilter(pill.id)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer whitespace-nowrap transition-colors ${
                  quickFilter === pill.id
                    ? pill.id === 'critical'
                      ? 'bg-rose-600 text-white'
                      : pill.id === 'warning'
                      ? 'bg-amber-500 text-[#0F172A]'
                      : 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | MonitorCategory)}
              aria-label="Filter by category"
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="all">All Categories</option>
              <option value="Frontend">Frontend</option>
              <option value="Network">Network</option>
              <option value="Backend">Backend</option>
              <option value="Sheet">Sheet</option>
              <option value="User">User</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user, reason, code..."
                className="h-9 pl-8 pr-3 w-52 sm:w-64 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] text-xs text-[var(--sv-ink)]"
              />
            </div>
          </div>
        </div>

        {/* Sortable, Deduplicated Table */}
        <div className="overflow-x-auto rounded-xl border border-[var(--sv-border)]">
          <table className="w-full text-left text-xs min-w-[1040px]">
            <thead className="bg-[var(--sv-surface-soft)] text-[10px] font-bold uppercase tracking-wide text-slate-500 border-b border-[var(--sv-border)]">
              <tr>
                <th className="w-8 px-2 py-2.5" />
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => setSortKey('severity')}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-white"
                  >
                    Severity <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-3 py-2.5 min-w-[260px]">Issue &amp; Likely Reason</th>
                <th className="px-3 py-2.5 min-w-[150px]">Who Faced It</th>
                <th className="px-3 py-2.5">Affected</th>
                <th className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => setSortKey('count')}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-white"
                  >
                    Count <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => setSortKey('lastSeen')}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-white"
                  >
                    Last Seen (IST) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center space-y-1">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      All clear.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isOpen = expandedKey === row.rowKey;
                  return (
                    <React.Fragment key={row.rowKey}>
                      <tr
                        onClick={() => setExpandedKey(isOpen ? null : row.rowKey)}
                        className="hover:bg-[var(--sv-surface-soft)]/70 cursor-pointer transition-colors"
                      >
                        <td className="px-2 py-2.5 text-slate-400">
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${SEVERITY_BADGE[row.severity]}`}
                          >
                            {row.severity === 'CRITICAL' && <XCircle className="w-3 h-3" />}
                            {row.severity === 'WARNING' && <AlertTriangle className="w-3 h-3" />}
                            {row.severity === 'INFO' && <Info className="w-3 h-3" />}
                            {row.severity}
                          </span>
                          <p className="text-[10px] font-semibold text-slate-500 mt-1">
                            {row.category}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-slate-900 dark:text-white line-clamp-2">
                            {row.summary}
                          </p>
                          <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300 mt-0.5 line-clamp-2">
                            Reason: {row.likelyReason}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                            {row.errorCode}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-white max-w-[160px] truncate">
                            <User className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{row.actorLabel}</span>
                          </p>
                          <p className="text-[10px] text-slate-500 truncate max-w-[160px]">
                            {row.actor?.email && row.actor.email !== row.actorLabel
                              ? row.actor.email
                              : row.role}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          {formatAffected(row.affected)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-extrabold tabular-nums text-slate-900 dark:text-white">
                          {row.count}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          <p>{row.lastSeenIST}</p>
                          <p className="text-[10px] text-slate-500">
                            First: {row.firstSeenIST}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold capitalize ${STATUS_BADGE[row.status]}`}
                          >
                            {row.status}
                          </span>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-[var(--sv-surface-soft)]/70">
                          <td colSpan={8} className="px-4 py-4 space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
                              <div className="sv-card p-3 space-y-1">
                                <p className="font-bold uppercase text-[10px] text-slate-500">
                                  Who Faced It
                                </p>
                                <p>
                                  <span className="text-slate-500">User:</span>{' '}
                                  <strong>{row.actorLabel}</strong> ({row.role})
                                </p>
                                {row.actor?.email && (
                                  <p className="break-all">
                                    <span className="text-slate-500">Email:</span>{' '}
                                    <strong className="font-mono">{row.actor.email}</strong>
                                  </p>
                                )}
                                {row.actor?.uid && (
                                  <p className="break-all">
                                    <span className="text-slate-500">UID:</span>{' '}
                                    <strong className="font-mono">{row.actor.uid}</strong>
                                  </p>
                                )}
                                {row.contactInfo && (
                                  <p>
                                    <span className="text-slate-500">Contact:</span>{' '}
                                    <strong className="font-mono">{row.contactInfo}</strong>
                                  </p>
                                )}
                              </div>
                              <div className="sv-card p-3 space-y-1 md:col-span-2">
                                <p className="font-bold uppercase text-[10px] text-slate-500">
                                  Diagnostics &amp; Context
                                </p>
                                <p>
                                  <span className="text-slate-500">Likely Reason:</span>{' '}
                                  <strong className="text-amber-800 dark:text-amber-300">{row.likelyReason}</strong>
                                </p>
                                <p className="flex flex-wrap gap-x-4 gap-y-0.5">
                                  <span>
                                    <span className="text-slate-500">Date:</span>{' '}
                                    <strong className="font-mono">{row.dateIST || '—'}</strong>
                                  </span>
                                  <span>
                                    <span className="text-slate-500">HTTP:</span>{' '}
                                    <strong className="font-mono">{row.context?.httpStatus ?? '—'}</strong>
                                  </span>
                                  <span>
                                    <span className="text-slate-500">Online:</span>{' '}
                                    <strong>{row.context?.online === undefined ? '—' : row.context.online ? 'Yes' : 'No'}</strong>
                                  </span>
                                  {row.context?.actionContext && (
                                    <span>
                                      <span className="text-slate-500">Action:</span>{' '}
                                      <strong>{row.context.actionContext}</strong>
                                    </span>
                                  )}
                                </p>
                                {row.context?.url && (
                                  <p className="font-mono text-[11px] break-all text-slate-700 dark:text-slate-200">
                                    Path: {row.context.url}
                                  </p>
                                )}
                                {(row.context?.deviceLabel || row.context?.userAgent) && (
                                  <p className="text-slate-600 dark:text-slate-400 truncate">
                                    Device: {row.context.deviceLabel || row.context.userAgent}
                                  </p>
                                )}
                                {row.context?.extra && (
                                  <p className="font-mono text-slate-600 dark:text-slate-300 break-words">
                                    {row.context.extra}
                                  </p>
                                )}
                              </div>
                            </div>

                            {row.context?.stack && (
                              <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-200 p-3 text-[11px] font-mono overflow-x-auto max-h-40 whitespace-pre-wrap">
                                {row.context.stack}
                              </pre>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setInspectRow(row)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
                              >
                                <Wrench className="w-3.5 h-3.5" />
                                Fix Flagged
                              </button>
                              {row.status !== 'resolved' ? (
                                <button
                                  type="button"
                                  onClick={() => void handleSetStatus(row, 'resolved')}
                                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Mark Resolved
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleSetStatus(row, 'open')}
                                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Reopen
                                </button>
                              )}
                              {row.status === 'open' && row.origin === 'monitor' && (
                                <button
                                  type="button"
                                  onClick={() => void handleSetStatus(row, 'investigating')}
                                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer"
                                >
                                  Investigating
                                </button>
                              )}
                              {row.status !== 'ignored' && (
                                <button
                                  type="button"
                                  onClick={() => void handleSetStatus(row, 'ignored')}
                                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  Ignore
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleCopyReport(row)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0F172A] dark:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                              >
                                {copiedId === row.rowKey ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <ClipboardCopy className="w-3.5 h-3.5" />
                                )}
                                {copiedId === row.rowKey ? 'Copied!' : 'Copy Error Report'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Owner alerts trigger only on <strong>new CRITICAL</strong> errors or bursts of <strong>≥3 occurrences in 10 minutes</strong> (30-min cooldown per issue). Scheduled Sheet &amp; Drive auditing runs via <code className="font-mono">auditSheetAndDriveHealth()</code> inside the Google Apps Script template (Admin → Sync Status → Sheets &amp; Drive), mirroring rolling rows to the <code className="font-mono">Error_Flags</code> tab.
        </p>
      </div>

      {/* Deep-Link Jump Inspector */}
      {inspectRow && inspectTarget && (
        <div className="sv-card border-2 border-[#0F172A] dark:border-[#FACC15] p-5 space-y-3 shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase text-amber-600 dark:text-[#FACC15]">
                Deep-Link Target
              </p>
              <h4 className="text-sm font-extrabold text-[#0F172A] dark:text-white mt-0.5">
                {inspectTarget.testTitle} · {inspectTarget.sectionName}
                {inspectTarget.questionNumber > 0 ? ` · Q${inspectTarget.questionNumber}` : ''}
                {inspectTarget.rowNumber > 0 ? ` · Row ${inspectTarget.rowNumber}` : ''}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setInspectRow(null)}
              aria-label="Close inspector"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {inspectTarget.questionPrompt ? (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
              {inspectTarget.questionPrompt}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Use the search key below inside your connected Google Sheet or logs to jump straight to this issue.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleCopyKey(inspectTarget.searchKey)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0F172A] dark:bg-slate-800 text-white text-xs font-bold cursor-pointer"
            >
              {copiedId === inspectTarget.searchKey ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <ClipboardCopy className="w-3.5 h-3.5" />
              )}
              Copy Row Search Key ({inspectTarget.searchKey})
            </button>
            {inspectTarget.sheetHref && (
              <a
                href={inspectTarget.sheetHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open {inspectTarget.sheetLabel}
              </a>
            )}
          </div>
        </div>
      )}
      <DoubleConfirmModal request={doubleConfirmRequest} onClose={closeDoubleConfirm} />
    </div>
  );
}

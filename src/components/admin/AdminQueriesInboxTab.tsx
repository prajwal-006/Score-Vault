import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Inbox,
  Mail,
  Save,
  Search,
  Tag,
} from 'lucide-react';
import {
  subscribeToSupportQueries,
  SUPPORT_QUERY_CATEGORY_LABELS,
  SUPPORT_QUERY_STATUS_LABELS,
  updateSupportQueryTicket,
} from '../../lib/supportQueriesService';
import type {
  SupportQueryCategory,
  SupportQueryStatus,
  SupportQueryTicket,
} from '../../types/platform';

interface AdminQueriesInboxTabProps {
  adminEmail: string;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const STATUS_BADGE_CLASS: Record<SupportQueryStatus, string> = {
  open: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  in_review: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  resolved: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
};

export function AdminQueriesInboxTab({ adminEmail, onNotify }: AdminQueriesInboxTabProps) {
  const [tickets, setTickets] = useState<SupportQueryTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SupportQueryCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportQueryStatus>('all');
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [draftStatuses, setDraftStatuses] = useState<Record<string, SupportQueryStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeToSupportQueries((items) => {
      setTickets(items);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const counts = useMemo(() => {
    let open = 0;
    let inReview = 0;
    let resolved = 0;
    for (const t of tickets) {
      if (t.status === 'open') open += 1;
      else if (t.status === 'in_review') inReview += 1;
      else if (t.status === 'resolved') resolved += 1;
    }
    return { total: tickets.length, open, inReview, resolved };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.referenceId.toLowerCase().includes(q) ||
        t.message.toLowerCase().includes(q) ||
        (t.contactInfo || '').toLowerCase().includes(q) ||
        (t.adminNote || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, searchQuery, categoryFilter, statusFilter]);

  const handleSaveTicket = async (ticket: SupportQueryTicket) => {
    const nextStatus = draftStatuses[ticket.id] ?? ticket.status;
    const nextNote = draftNotes[ticket.id] ?? ticket.adminNote ?? '';
    setSavingId(ticket.id);
    try {
      await updateSupportQueryTicket(ticket.id, {
        status: nextStatus,
        adminNote: nextNote,
        resolvedBy: adminEmail,
      });
      onNotify(`Ticket ${ticket.referenceId} updated (${SUPPORT_QUERY_STATUS_LABELS[nextStatus]}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update ticket.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Queries &amp; Reports Inbox
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Direct submissions from the bottom-corner &ldquo;Query / Report&rdquo; widget. Track by
          Reference ID, add notes, and mark tickets resolved.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Total Queries
          </p>
          <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums mt-0.5">
            {counts.total}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Open</p>
          <p className="font-mono text-2xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
            {counts.open}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">In Review</p>
          <p className="font-mono text-2xl font-extrabold text-sky-700 dark:text-sky-400 tabular-nums mt-0.5">
            {counts.inReview}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            Resolved
          </p>
          <p className="font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
            {counts.resolved}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Reference ID (#SV-1042), message, or email..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | SupportQueryCategory)}
          aria-label="Filter by category"
          className="px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="all">All Categories</option>
          {(Object.keys(SUPPORT_QUERY_CATEGORY_LABELS) as SupportQueryCategory[]).map((cat) => (
            <option key={cat} value={cat}>
              {SUPPORT_QUERY_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportQueryStatus)}
          aria-label="Filter by status"
          className="px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="all">All Statuses</option>
          <option value="open">Open</option>
          <option value="in_review">In Review</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>

      {/* Ticket List */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500">
          Loading support queries...
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <Inbox className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            No matching queries
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            When visitors submit a question or report from the bottom-right widget, it will appear
            here with its Reference ID.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredTickets.map((ticket) => {
            const currentStatus = draftStatuses[ticket.id] ?? ticket.status;
            const currentNote = draftNotes[ticket.id] ?? ticket.adminNote ?? '';
            const createdLabel = ticket.createdAt?.toDate
              ? ticket.createdAt.toDate().toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'Just now';

            return (
              <article
                key={ticket.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#0F172A] text-[#FACC15]">
                      {ticket.referenceId}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${STATUS_BADGE_CLASS[ticket.status]}`}
                    >
                      {SUPPORT_QUERY_STATUS_LABELS[ticket.status]}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                      <Tag className="w-3 h-3" />
                      {SUPPORT_QUERY_CATEGORY_LABELS[ticket.category] || ticket.category}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                    {ticket.contactInfo && (
                      <span className="inline-flex items-center gap-1 font-mono text-slate-700 dark:text-slate-300">
                        <Mail className="w-3 h-3" />
                        {ticket.contactInfo}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {createdLabel}
                    </span>
                  </div>
                </div>

                <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap bg-slate-50 dark:bg-slate-950/70 rounded-xl p-3.5 border border-slate-100 dark:border-slate-800">
                  {ticket.message}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-7">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Admin Note / Resolution Summary
                    </label>
                    <input
                      type="text"
                      maxLength={1500}
                      value={currentNote}
                      onChange={(e) =>
                        setDraftNotes((prev) => ({ ...prev, [ticket.id]: e.target.value }))
                      }
                      placeholder="Add internal note or resolution reply sent via scorevault47@gmail.com..."
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Status
                    </label>
                    <select
                      value={currentStatus}
                      onChange={(e) =>
                        setDraftStatuses((prev) => ({
                          ...prev,
                          [ticket.id]: e.target.value as SupportQueryStatus,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="open">Open</option>
                      <option value="in_review">In Review</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </div>

                  <div className="md:col-span-2 flex justify-end">
                    <button
                      type="button"
                      disabled={savingId === ticket.id}
                      onClick={() => void handleSaveTicket(ticket)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-bold hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
                    >
                      {currentStatus === 'resolved' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      {savingId === ticket.id ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

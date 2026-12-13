import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  MessageSquare,
  Pin,
  Search,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { deleteTestComment, replyOrPinCommentAdmin } from '../../lib/platformService';
import { formatDateShort, type CommentCategory, type TestComment } from '../../types/platform';

interface AdminCommentsTabProps {
  comments: TestComment[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const CATEGORY_LABELS: Record<CommentCategory, string> = {
  site_feedback: 'Website Feedback',
  feedback: 'Test Feedback',
  tip: 'Exam Tip',
  question_issue: 'Question Issue',
  doubt: 'Feedback',
};

function formatDateTime(ts?: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  try {
    return ts.toDate().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return formatDateShort(ts as never);
  }
}

export function AdminCommentsTab({ comments, onNotify }: AdminCommentsTabProps) {
  const [filter, setFilter] = useState<
    'all' | 'site' | 'tests' | 'unanswered' | 'question_issue' | 'pinned'
  >('all');
  const [search, setSearch] = useState('');
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const siteCount = useMemo(
    () => comments.filter((c) => c.scopeType === 'site').length,
    [comments]
  );
  const testExamCount = useMemo(
    () => comments.filter((c) => c.scopeType !== 'site').length,
    [comments]
  );
  const unansweredCount = useMemo(
    () => comments.filter((c) => !c.facultyReply?.trim()).length,
    [comments]
  );
  const issueCount = useMemo(
    () => comments.filter((c) => c.category === 'question_issue').length,
    [comments]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comments.filter((c) => {
      if (filter === 'site' && c.scopeType !== 'site') return false;
      if (filter === 'tests' && c.scopeType === 'site') return false;
      if (filter === 'unanswered' && c.facultyReply?.trim()) return false;
      if (filter === 'question_issue' && c.category !== 'question_issue') return false;
      if (filter === 'pinned' && !c.isPinned) return false;
      if (q) {
        const hay = `${c.authorName} ${c.scopeTitle} ${c.body} ${c.facultyReply}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [comments, filter, search]);

  const handleSaveReply = async (comment: TestComment) => {
    setSavingId(comment.id);
    try {
      await replyOrPinCommentAdmin({
        commentId: comment.id,
        facultyReply: replyDraft,
        isPinned: comment.isPinned,
        targetLabel: `${comment.scopeTitle} · ${comment.authorName}`,
      });
      onNotify(replyDraft.trim() ? 'Official team reply published.' : 'Reply cleared.');
      setReplyingId(null);
      setReplyDraft('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save reply.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleTogglePin = async (comment: TestComment) => {
    setSavingId(comment.id);
    try {
      await replyOrPinCommentAdmin({
        commentId: comment.id,
        facultyReply: comment.facultyReply || '',
        isPinned: !comment.isPinned,
        targetLabel: `${comment.scopeTitle} · ${comment.authorName}`,
      });
      onNotify(comment.isPinned ? 'Comment unpinned.' : 'Comment pinned to top.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update pin state.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (comment: TestComment) => {
    try {
      await deleteTestComment(comment.id, true, `${comment.scopeTitle} · ${comment.authorName}`);
      setConfirmDeleteId(null);
      onNotify('Comment removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete comment.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            All Comments &amp; Feedback
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            View all website reviews, post-test feedback, exam tips, and question issue reports in one place.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
          <span>
            Total: <strong className="text-slate-900 dark:text-white">{comments.length}</strong>
          </span>
          <span>
            Website: <strong className="text-amber-700 dark:text-[#FACC15]">{siteCount}</strong>
          </span>
          <span>
            Needs Reply: <strong className="text-[#D97706]">{unansweredCount}</strong>
          </span>
          <span>
            Issues: <strong className="text-[#DC2626]">{issueCount}</strong>
          </span>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
          {[
            { id: 'all', label: `All (${comments.length})` },
            { id: 'site', label: `Website (${siteCount})` },
            { id: 'tests', label: `Tests & Exams (${testExamCount})` },
            { id: 'unanswered', label: `Needs Reply (${unansweredCount})` },
            { id: 'question_issue', label: `Issues (${issueCount})` },
            { id: 'pinned', label: 'Pinned' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search comments, tests, learners..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-[#0F172A] dark:focus:border-[#FACC15]"
          />
        </div>
      </div>

      {/* Comment List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <MessageSquare className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No comments match this filter
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Website feedback, post-test reviews, exam tips, and question issue reports will appear here in real time.
            </p>
          </div>
        ) : (
          filtered.map((c) => {
            const isReplying = replyingId === c.id;
            const isSite = c.scopeType === 'site';
            const scopePrefix = isSite
              ? 'Website'
              : c.scopeType === 'exam'
              ? 'Exam'
              : 'Mock Test';
            return (
              <div
                key={c.id}
                className="p-5 space-y-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {c.authorName}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isSite
                            ? 'text-amber-700 dark:text-[#FACC15]'
                            : c.category === 'question_issue'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[#1D4ED8] dark:text-blue-400'
                        }`}
                      >
                        {isSite && <Globe className="w-3 h-3" />}
                        {CATEGORY_LABELS[c.category] || 'Feedback'}
                      </span>
                      {typeof c.rating === 'number' && c.rating >= 1 && c.rating <= 5 && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="inline-flex items-center gap-0.5 font-mono font-bold text-amber-600 dark:text-[#FACC15]">
                            <Star className="w-3 h-3 fill-current" />
                            {c.rating}/5
                          </span>
                        </>
                      )}
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-slate-600 dark:text-slate-300 truncate max-w-[280px]">
                        {scopePrefix}: <strong>{c.scopeTitle}</strong>
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-slate-400 font-mono text-[11px]">
                        {formatDateTime(c.createdAt)}
                      </span>
                      {c.isPinned && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="font-semibold text-[#D97706]">Pinned</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {c.body}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={savingId === c.id}
                      onClick={() => {
                        setReplyingId(isReplying ? null : c.id);
                        setReplyDraft(c.facultyReply || '');
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                    >
                      {c.facultyReply ? 'Edit Reply' : 'Reply'}
                    </button>
                    <button
                      type="button"
                      disabled={savingId === c.id}
                      onClick={() => void handleTogglePin(c)}
                      title={c.isPinned ? 'Unpin comment' : 'Pin comment'}
                      className={`p-1.5 rounded-lg border cursor-pointer ${
                        c.isPinned
                          ? 'bg-amber-50 border-amber-200 text-[#D97706]'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteId === c.id ? (
                      <div className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-red-50 border border-red-200 rounded-lg">
                        <button
                          type="button"
                          onClick={() => void handleDelete(c)}
                          className="font-semibold text-[#DC2626] cursor-pointer"
                        >
                          Confirm
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-slate-600 cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(c.id)}
                        className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded-lg cursor-pointer"
                        title="Delete comment"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {c.facultyReply && !isReplying && (
                  <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-slate-800 dark:text-slate-200 space-y-1">
                    <p className="inline-flex items-center gap-1.5 font-semibold text-[#059669] dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Official Team Reply
                    </p>
                    <p className="leading-relaxed whitespace-pre-wrap">{c.facultyReply}</p>
                  </div>
                )}

                {isReplying && (
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder="Write a helpful reply (displayed publicly as 'Official Team Reply')..."
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReplyingId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingId === c.id}
                        onClick={() => void handleSaveReply(c)}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {savingId === c.id ? 'Saving...' : 'Publish Reply'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

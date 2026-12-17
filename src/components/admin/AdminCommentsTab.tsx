import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Mail,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  Search,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import {
  deleteSiteFeedbackAdmin,
  subscribeToAllSiteFeedbackAdmin,
  subscribeToFeedbackContactsAdmin,
  updateSiteFeedbackAdmin,
} from '../../lib/feedbackService';
import {
  deleteTestComment,
  replyOrPinCommentAdmin,
  saveSiteSettings,
} from '../../lib/platformService';
import {
  formatDateShort,
  type CommentCategory,
  type PublicFeedbackCategory,
  type PublicFeedbackEntry,
  type SiteSettings,
  type TestComment,
} from '../../types/platform';

interface AdminCommentsTabProps {
  siteSettings: SiteSettings;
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

const PUBLIC_FEEDBACK_LABELS: Record<PublicFeedbackCategory, string> = {
  general: 'General',
  mock_tests: 'Mock Tests',
  feature_idea: 'Feature Idea',
  bug_report: 'Bug Report',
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

export function AdminCommentsTab({
  siteSettings,
  comments,
  onNotify,
}: AdminCommentsTabProps) {
  const [sectionView, setSectionView] = useState<'sidebar_feedback' | 'test_comments'>(
    'sidebar_feedback'
  );
  const [showSidebarFeedback, setShowSidebarFeedback] = useState(
    siteSettings.showSidebarFeedbackButton !== false
  );
  const [savingToggle, setSavingToggle] = useState(false);

  // Public Feed state
  const [siteFeedbackList, setSiteFeedbackList] = useState<PublicFeedbackEntry[]>([]);
  const [contactEmails, setContactEmails] = useState<Record<string, string>>({});
  const [fbSearch, setFbSearch] = useState('');
  const [fbVisFilter, setFbVisFilter] = useState<'all' | 'public' | 'hidden'>('all');
  const [fbReplyingId, setFbReplyingId] = useState<string | null>(null);
  const [fbReplyDraft, setFbReplyDraft] = useState('');
  const [fbSavingId, setFbSavingId] = useState<string | null>(null);

  // Legacy Test Comments state
  const [filter, setFilter] = useState<
    'all' | 'site' | 'tests' | 'unanswered' | 'question_issue' | 'pinned'
  >('all');
  const [search, setSearch] = useState('');
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setShowSidebarFeedback(siteSettings.showSidebarFeedbackButton !== false);
  }, [siteSettings.showSidebarFeedbackButton]);

  useEffect(() => {
    const u1 = subscribeToAllSiteFeedbackAdmin(setSiteFeedbackList);
    const u2 = subscribeToFeedbackContactsAdmin(setContactEmails);
    return () => {
      u1();
      u2();
    };
  }, []);

  const handleToggleSidebarFeedback = async (next: boolean) => {
    setShowSidebarFeedback(next);
    setSavingToggle(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        showSidebarFeedbackButton: next,
      });
      onNotify(
        next
          ? 'Public Community Feed is now visible to everyone in the sidebar.'
          : 'Public Community Feed is now hidden from the sidebar.'
      );
    } catch (err) {
      setShowSidebarFeedback(!next);
      onNotify(err instanceof Error ? err.message : 'Could not update setting.', 'error');
    } finally {
      setSavingToggle(false);
    }
  };

  const filteredSiteFeedback = useMemo(() => {
    const q = fbSearch.trim().toLowerCase();
    return siteFeedbackList.filter((item) => {
      if (fbVisFilter === 'public' && !item.isPublic) return false;
      if (fbVisFilter === 'hidden' && item.isPublic) return false;
      if (!q) return true;
      const email = contactEmails[item.id] || '';
      return `${item.authorName} ${email} ${item.message} ${item.adminReply} ${item.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [siteFeedbackList, contactEmails, fbSearch, fbVisFilter]);

  const handleSaveSiteFeedbackReply = async (entry: PublicFeedbackEntry) => {
    setFbSavingId(entry.id);
    try {
      await updateSiteFeedbackAdmin({
        id: entry.id,
        isPublic: entry.isPublic,
        adminReply: fbReplyDraft,
      });
      setFbReplyingId(null);
      setFbReplyDraft('');
      onNotify('Reply updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save reply.', 'error');
    } finally {
      setFbSavingId(null);
    }
  };

  const handleToggleSiteFeedbackVisibility = async (entry: PublicFeedbackEntry) => {
    setFbSavingId(entry.id);
    try {
      await updateSiteFeedbackAdmin({
        id: entry.id,
        isPublic: !entry.isPublic,
        adminReply: entry.adminReply || '',
      });
      onNotify(entry.isPublic ? 'Feedback hidden from public list.' : 'Feedback made public.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update visibility.', 'error');
    } finally {
      setFbSavingId(null);
    }
  };

  const handleDeleteSiteFeedback = async (id: string) => {
    setFbSavingId(id);
    try {
      await deleteSiteFeedbackAdmin(id);
      onNotify('Feedback entry deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete feedback.', 'error');
    } finally {
      setFbSavingId(null);
    }
  };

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
      {/* Sidebar Feedback Visibility Toggle */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              showSidebarFeedback
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
            }`}
          >
            <MessageSquarePlus className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Feedback Page Visibility
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  showSidebarFeedback
                    ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {showSidebarFeedback ? 'ON · Tiered Learner Access' : 'OFF · Hidden for Everyone'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Switch off to completely hide and disable the Feedback page across the sidebar and site.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
            {showSidebarFeedback ? 'ON' : 'OFF'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={showSidebarFeedback}
            aria-label="Toggle Public Community Feed"
            disabled={savingToggle}
            onClick={() => void handleToggleSidebarFeedback(!showSidebarFeedback)}
            className={`relative inline-flex h-8 w-16 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              showSidebarFeedback ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform ${
                showSidebarFeedback ? 'translate-x-9' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Section Switcher */}
      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
        <button
          type="button"
          onClick={() => setSectionView('sidebar_feedback')}
          className={`px-3.5 py-2 rounded-lg font-bold cursor-pointer transition-colors ${
            sectionView === 'sidebar_feedback'
              ? 'bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Feedback ({siteFeedbackList.length})
        </button>
        <button
          type="button"
          onClick={() => setSectionView('test_comments')}
          className={`px-3.5 py-2 rounded-lg font-bold cursor-pointer transition-colors ${
            sectionView === 'test_comments'
              ? 'bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Test &amp; Exam Comments ({comments.length})
        </button>
      </div>

      {sectionView === 'sidebar_feedback' ? (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs w-fit">
              {(
                [
                  { id: 'all', label: `All (${siteFeedbackList.length})` },
                  {
                    id: 'public',
                    label: `Public (${siteFeedbackList.filter((i) => i.isPublic).length})`,
                  },
                  {
                    id: 'hidden',
                    label: `Hidden (${siteFeedbackList.filter((i) => !i.isPublic).length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFbVisFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    fbVisFilter === tab.id
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={fbSearch}
                onChange={(e) => setFbSearch(e.target.value)}
                placeholder="Search posts..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {filteredSiteFeedback.length === 0 ? (
              <div className="p-10 text-center space-y-1.5">
                <MessageSquarePlus className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No sidebar feedback yet
                </p>
              </div>
            ) : (
              filteredSiteFeedback.map((entry) => {
                const email = contactEmails[entry.id];
                const isReplying = fbReplyingId === entry.id;
                const isBusy = fbSavingId === entry.id;
                return (
                  <div key={entry.id} className="p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {entry.authorName}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {entry.authorUid ? 'Signed-in User' : 'Guest'}
                          </span>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {PUBLIC_FEEDBACK_LABELS[entry.category]}
                          </span>
                          {entry.courseTitle && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-[#FACC15] border border-amber-200 dark:border-amber-500/30">
                              {entry.courseTitle}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-0.5 font-mono font-bold text-amber-600 dark:text-[#FACC15] tabular-nums">
                            <Star className="w-3 h-3 fill-current" />
                            {entry.rating}/5
                          </span>
                          {email && (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              <Mail className="w-3 h-3" />
                              {email}
                            </span>
                          )}
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatDateTime(entry.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                          {entry.message}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setFbReplyingId(isReplying ? null : entry.id);
                            setFbReplyDraft(entry.adminReply || '');
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 rounded-lg cursor-pointer"
                        >
                          {entry.adminReply ? 'Edit Reply' : 'Reply'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleSiteFeedbackVisibility(entry)}
                          title={entry.isPublic ? 'Hide from public' : 'Show publicly'}
                          className={`p-1.5 rounded-lg border cursor-pointer ${
                            entry.isPublic
                              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400'
                          }`}
                        >
                          {entry.isPublic ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteSiteFeedback(entry.id)}
                          title="Delete feedback"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {entry.adminReply && !isReplying && (
                      <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-slate-800 dark:text-slate-200 space-y-1">
                        <p className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Team Reply
                        </p>
                        <p className="whitespace-pre-wrap">{entry.adminReply}</p>
                      </div>
                    )}

                    {isReplying && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={fbReplyDraft}
                          onChange={(e) => setFbReplyDraft(e.target.value)}
                          placeholder="Write an official reply..."
                          className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setFbReplyingId(null)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveSiteFeedbackReply(entry)}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Save Reply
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
      ) : (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <MessageSquare className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No comments match this filter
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
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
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
                          placeholder="Write a helpful reply..."
                          className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg"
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
      )}
    </div>
  );
}

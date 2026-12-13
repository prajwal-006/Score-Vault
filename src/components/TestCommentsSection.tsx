import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Flag,
  Lightbulb,
  MessageSquare,
  Pin,
  Send,
  ShieldCheck,
  Star,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  createTestComment,
  deleteTestComment,
  subscribeToScopeComments,
  toggleCommentHelpful,
} from '../lib/platformService';
import {
  formatDateShort,
  type CommentCategory,
  type LegalSectionId,
  type TestComment,
  type UserProfile,
} from '../types/platform';

interface TestCommentsSectionProps {
  scopeType: 'site' | 'exam' | 'test';
  scopeId: string;
  scopeTitle: string;
  user: User | null;
  profile: UserProfile | null;
  heading?: string;
  subtitle?: string;
  showRatingPicker?: boolean;
  onSignIn: () => void;
  onOpenLegal?: (section: LegalSectionId) => void;
}

const CATEGORY_OPTIONS: { id: CommentCategory; label: string }[] = [
  { id: 'feedback', label: 'Feedback' },
  { id: 'tip', label: 'Exam Tip' },
  { id: 'question_issue', label: 'Question Issue' },
];

const HELPFUL_KEY = 'scorevault_helpful_comments_v1';

function loadHelpfulIds(): Set<string> {
  try {
    const raw = localStorage.getItem(HELPFUL_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function saveHelpfulIds(set: Set<string>): void {
  try {
    localStorage.setItem(HELPFUL_KEY, JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // Ignore storage quota issues
  }
}

export function TestCommentsSection({
  scopeType,
  scopeId,
  scopeTitle,
  user,
  profile,
  heading,
  subtitle,
  showRatingPicker = false,
  onSignIn,
  onOpenLegal,
}: TestCommentsSectionProps) {
  const [comments, setComments] = useState<TestComment[]>([]);
  const [category, setCategory] = useState<CommentCategory>('feedback');
  const [rating, setRating] = useState<number>(5);
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [helpfulSet, setHelpfulSet] = useState<Set<string>>(() => loadHelpfulIds());

  useEffect(() => {
    return subscribeToScopeComments(scopeType, scopeId, setComments);
  }, [scopeType, scopeId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onSignIn();
      return;
    }
    const trimmed = body.trim();
    if (trimmed.length < 2) {
      setError('Please write a short feedback or comment before posting.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await createTestComment({
        scopeType,
        scopeId,
        scopeTitle,
        authorUid: user.uid,
        authorName:
          profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Learner',
        category,
        body: trimmed,
        rating: showRatingPicker ? rating : null,
      });
      setBody('');
      setSuccessMsg('Thank you! Your feedback has been posted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post comment right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleHelpful = async (comment: TestComment) => {
    if (!user) {
      onSignIn();
      return;
    }
    const already = helpfulSet.has(comment.id);
    const next = new Set(helpfulSet);
    if (already) next.delete(comment.id);
    else next.add(comment.id);
    setHelpfulSet(next);
    saveHelpfulIds(next);

    try {
      await toggleCommentHelpful(comment.id, already ? -1 : 1);
    } catch {
      // Revert optimistically on failure
      const reverted = new Set(helpfulSet);
      setHelpfulSet(reverted);
      saveHelpfulIds(reverted);
    }
  };

  const handleDeleteOwn = async (commentId: string) => {
    try {
      await deleteTestComment(commentId, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete comment.');
    }
  };

  const categoryBadge = (cat: CommentCategory) => {
    switch (cat) {
      case 'tip':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-[#FACC15] border border-amber-200 dark:border-amber-500/30">
            <Lightbulb className="w-2.5 h-2.5" /> Exam Tip
          </span>
        );
      case 'question_issue':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">
            <Flag className="w-2.5 h-2.5" /> Question Issue
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
            <MessageSquare className="w-2.5 h-2.5" /> Feedback
          </span>
        );
    }
  };

  const resolvedHeading =
    heading ||
    (scopeType === 'test'
      ? 'Test Feedback & Comments'
      : 'Comments & Feedback');

  const resolvedSubtitle =
    subtitle ||
    (scopeType === 'test'
      ? 'How was this paper? Share your test feedback, difficulty rating, or report any question issue.'
      : 'Share your feedback, exam tips, or report a question issue.');

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#CA8A04]" />
            {resolvedHeading}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {resolvedSubtitle}
          </p>
        </div>
        <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
          {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
        </span>
      </div>

      {/* Composer */}
      {user ? (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCategory(opt.id)}
                  className={`px-3 py-1 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                    category === opt.id
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                      : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {showRatingPicker && (
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                  Rate test:
                </span>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`Rate ${star} out of 5`}
                    className="p-0.5 cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        star <= rating
                          ? 'fill-[#FACC15] text-[#EAB308]'
                          : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <textarea
            rows={3}
            maxLength={1000}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setError(null);
              setSuccessMsg(null);
            }}
            placeholder={
              scopeType === 'test'
                ? 'Share your feedback on this test, paper difficulty, or flag a question issue...'
                : 'Write your feedback, study tip, or comment...'
            }
            className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-[#0F172A] dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15] resize-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Keep comments respectful and constructive.{' '}
              {onOpenLegal && (
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="underline hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Community Guidelines
                </button>
              )}
            </p>
            <button
              type="submit"
              disabled={submitting || body.trim().length < 2}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Posting...' : 'Post Feedback'}
            </button>
          </div>
        </form>
      ) : (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Sign in to share your feedback or leave a comment.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-3.5 py-1.5 text-xs font-extrabold text-[#FACC15] dark:text-[#0F172A] bg-[#0F172A] dark:bg-[#FACC15] rounded-lg transition-colors cursor-pointer"
          >
            Sign In to Comment
          </button>
        </div>
      )}

      {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}
      {successMsg && (
        <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {successMsg}
        </p>
      )}

      {/* Comments list */}
      {comments.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
          No feedback yet. Be the first to share your thoughts!
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
          {comments.map((c) => {
            const isOwn = user?.uid === c.authorUid;
            const voted = helpfulSet.has(c.id);
            return (
              <article key={c.id} className="py-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-[#0F172A] text-[#FACC15] text-xs font-bold flex items-center justify-center uppercase shrink-0">
                      {c.authorName.slice(0, 1)}
                    </div>
                    <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                      {c.authorName}
                    </span>
                    {categoryBadge(c.category)}
                    {typeof c.rating === 'number' && c.rating > 0 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-[#FACC15] border border-amber-200 dark:border-amber-500/30">
                        <Star className="w-2.5 h-2.5 fill-current" />
                        {c.rating}/5
                      </span>
                    )}
                    {c.isPinned && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-slate-900 text-[#FACC15]">
                        <Pin className="w-2.5 h-2.5" /> Pinned
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">{formatDateShort(c.createdAt)}</span>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap pl-9">
                  {c.body}
                </p>

                {c.facultyReply && (
                  <div className="ml-9 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/30 space-y-1">
                    <p className="text-[11px] font-bold text-amber-900 dark:text-[#FACC15] flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Official Team Reply
                    </p>
                    <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {c.facultyReply}
                    </p>
                  </div>
                )}

                <div className="pl-9 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleToggleHelpful(c)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                      voted
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                        : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <ThumbsUp className="w-3 h-3" />
                    Helpful ({c.helpfulCount})
                  </button>

                  {isOwn && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteOwn(c.id)}
                      className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

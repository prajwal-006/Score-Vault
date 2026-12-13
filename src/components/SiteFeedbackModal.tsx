import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  MessageSquare,
  Send,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { createTestComment, subscribeToScopeComments } from '../lib/platformService';
import { formatDateShort, type TestComment, type UserProfile } from '../types/platform';

interface SiteFeedbackModalProps {
  isOpen: boolean;
  user: User | null;
  profile: UserProfile | null;
  siteTitle?: string;
  onClose: () => void;
  onSignIn: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
}

export function SiteFeedbackModal({
  isOpen,
  user,
  profile,
  siteTitle = 'Score Vault',
  onClose,
  onSignIn,
  onNotify,
}: SiteFeedbackModalProps) {
  const [rating, setRating] = useState<number>(5);
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentComments, setRecentComments] = useState<TestComment[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSubmitted(false);
    return subscribeToScopeComments('site', 'website_general', setRecentComments);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onSignIn();
      return;
    }
    const trimmed = body.trim();
    if (trimmed.length < 2) {
      setError('Please write a short comment or feedback before submitting.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createTestComment({
        scopeType: 'site',
        scopeId: 'website_general',
        scopeTitle: `${siteTitle} Website`,
        authorUid: user.uid,
        authorName:
          profile?.displayName ||
          user.displayName ||
          user.email?.split('@')[0] ||
          'Learner',
        category: 'site_feedback',
        body: trimmed,
        rating,
      });
      setBody('');
      setSubmitted(true);
      onNotify?.('Thank you for your feedback! Your comment has been shared.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post feedback right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="site-feedback-title"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="bg-[#0F172A] text-white px-6 py-4 flex items-start justify-between gap-4 border-b border-slate-800">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#FACC15]">
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Website Feedback &amp; Comments</span>
            </p>
            <h2
              id="site-feedback-title"
              className="font-display text-lg font-extrabold text-white mt-0.5"
            >
              Enjoying {siteTitle}? Share your feedback
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {user ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Rate your experience
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`Rate ${star} out of 5`}
                      className="p-1 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-500/10 transition-colors cursor-pointer"
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          star <= rating
                            ? 'fill-[#FACC15] text-[#EAB308]'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-2 text-xs font-mono font-bold text-slate-500 dark:text-slate-400">
                    {rating}/5
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="site-feedback-textarea"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block"
                >
                  Your Comment or Suggestion
                </label>
                <textarea
                  id="site-feedback-textarea"
                  rows={3}
                  maxLength={1000}
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                    setError(null);
                    setSubmitted(false);
                  }}
                  placeholder="Tell us what you like about the website, mock tests, or what we should improve next..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-[#0F172A] dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15] resize-none"
                />
              </div>

              {error && (
                <p className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>
              )}

              {submitted && (
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Feedback posted! Our team reads every comment.
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Close
                </button>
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
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Sign in to leave a comment or website feedback.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                Sign In
              </button>
            </div>
          )}

          {recentComments.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                Recent Community Feedback ({recentComments.length})
              </p>
              <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                {recentComments.slice(0, 8).map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#0F172A] dark:text-white truncate">
                        {c.authorName}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {typeof c.rating === 'number' && c.rating > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-[#FACC15] font-mono font-bold">
                            <Star className="w-3 h-3 fill-current" />
                            {c.rating}
                          </span>
                        )}
                        <span className="text-slate-400">{formatDateShort(c.createdAt)}</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {c.body}
                    </p>
                    {c.facultyReply && (
                      <div className="mt-1.5 rounded-lg bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20 px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-[#FACC15] mr-1.5">
                          <ShieldCheck className="w-3 h-3" /> Team Reply:
                        </span>
                        {c.facultyReply}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

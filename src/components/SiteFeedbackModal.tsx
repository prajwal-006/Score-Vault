import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Globe,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  submitSiteFeedback,
  subscribeToMySiteFeedback,
} from '../lib/feedbackService';
import {
  formatDateShort,
  type PublicFeedbackCategory,
  type PublicFeedbackEntry,
  type UserProfile,
} from '../types/platform';

interface SiteFeedbackModalProps {
  isOpen: boolean;
  enabled?: boolean;
  user: User | null;
  profile: UserProfile | null;
  siteTitle?: string;
  onClose: () => void;
  onSignIn?: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
}

const CATEGORY_OPTIONS: { id: PublicFeedbackCategory; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'mock_tests', label: 'Mock Tests' },
  { id: 'feature_idea', label: 'Feature Idea' },
  { id: 'bug_report', label: 'Bug Report' },
];

export function SiteFeedbackModal({
  isOpen,
  enabled = true,
  user,
  profile,
  siteTitle = 'SCORE VAULT',
  onClose,
  onNotify,
}: SiteFeedbackModalProps) {
  const [viewMode, setViewMode] = useState<'feed' | 'write'>('write');
  const [categoryFilter, setCategoryFilter] = useState<PublicFeedbackCategory | 'all'>('all');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState<PublicFeedbackCategory>('general');
  const [rating, setRating] = useState<number>(5);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<PublicFeedbackEntry[]>([]);

  useEffect(() => {
    if (!isOpen || !enabled) return;
    setViewMode('write');
    setCategoryFilter('all');
    setError(null);
    setSubmitted(false);
    setName(profile?.displayName || user?.displayName || '');
    setEmail(profile?.email || user?.email || '');
    if (!user?.uid) {
      setEntries([]);
      return;
    }
    return subscribeToMySiteFeedback(user.uid, setEntries);
  }, [isOpen, enabled, profile?.displayName, profile?.email, user?.displayName, user?.email, user?.uid]);

  const filteredEntries = useMemo(() => {
    if (categoryFilter === 'all') return entries;
    return entries.filter((entry) => entry.category === categoryFilter);
  }, [entries, categoryFilter]);

  if (!isOpen || !enabled) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setError('Please write at least 3 characters before posting.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitSiteFeedback({
        user,
        profile,
        name,
        email,
        category,
        rating,
        message: trimmed,
      });
      setMessage('');
      setSubmitted(true);
      setViewMode('feed');
      onNotify?.('Published to Public Feed!', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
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
        className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="bg-[#090C14] text-white px-5 py-4 flex items-center justify-between gap-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="site-feedback-title"
                className="font-display text-base font-bold text-white truncate"
              >
                Public Community Feed
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {siteTitle} · Open for everyone to read &amp; share
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feed modal"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Feed / Write Post Switcher */}
        <div className="px-5 pt-3.5 pb-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('feed')}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors ${
                viewMode === 'feed'
                  ? 'bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Public Feed ({entries.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('write');
                setSubmitted(false);
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors ${
                viewMode === 'write'
                  ? 'bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              Post Feedback
            </button>
          </div>

          {viewMode === 'feed' && (
            <div className="flex items-center gap-1 overflow-x-auto text-[11px]">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                  categoryFilter === 'all'
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                All
              </button>
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCategoryFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-lg font-semibold whitespace-nowrap cursor-pointer ${
                    categoryFilter === opt.id
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {submitted && viewMode === 'feed' && (
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              Your post is live on the public feed!
            </p>
          )}

          {viewMode === 'feed' ? (
            filteredEntries.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <Globe className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  No posts yet in this view.
                </p>
                <button
                  type="button"
                  onClick={() => setViewMode('write')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  Be the first to post
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredEntries.map((entry) => {
                  const catLabel =
                    CATEGORY_OPTIONS.find((o) => o.id === entry.category)?.label || 'General';
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-[#0F172A] dark:text-white truncate">
                            {entry.authorName}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                            {catLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-[#FACC15] font-mono font-bold tabular-nums">
                            <Star className="w-3 h-3 fill-current" />
                            {entry.rating}
                          </span>
                          <span className="text-slate-400">{formatDateShort(entry.createdAt)}</span>
                        </div>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {entry.message}
                      </p>
                      {entry.adminReply && (
                        <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-200">
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400 mr-1.5">
                            <ShieldCheck className="w-3 h-3" /> Team:
                          </span>
                          {entry.adminReply}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCategory(opt.id)}
                    className={`px-2.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                      category === opt.id
                        ? 'bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 border-slate-900 dark:border-emerald-500'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Rating</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`Rate ${star} out of 5`}
                      className="p-1 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-500/10 transition-colors cursor-pointer"
                    >
                      <Star
                        className={`w-5 h-5 transition-colors ${
                          star <= rating
                            ? 'fill-[#FACC15] text-[#EAB308]'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-1.5 text-xs font-mono font-bold tabular-nums text-slate-500 dark:text-slate-400">
                    {rating}/5
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Name (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Email (Optional · Private)
                  </label>
                  <input
                    type="email"
                    maxLength={200}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="site-feedback-textarea"
                  className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Post / Feedback
                </label>
                <textarea
                  id="site-feedback-textarea"
                  rows={3}
                  maxLength={1200}
                  required
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    setError(null);
                    setSubmitted(false);
                  }}
                  placeholder="Share your feedback, experience, or suggestion publicly..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-[#0F172A] dark:text-white focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              {error && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('feed')}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Back to Feed
                </button>
                <button
                  type="submit"
                  disabled={submitting || message.trim().length < 3}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white dark:text-slate-950 bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting ? 'Publishing...' : 'Publish to Feed'}
                </button>
              </div>
            </form>
          )}
        </div>
      </motion.div>
    </div>
  );
}

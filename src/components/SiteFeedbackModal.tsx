import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  submitSiteFeedback,
  subscribeToPublicSiteFeedback,
} from '../lib/feedbackService';
import {
  formatDateShort,
  type PublicFeedbackCategory,
  type PublicFeedbackEntry,
  type UserProfile,
} from '../types/platform';

interface SiteFeedbackModalProps {
  isOpen: boolean;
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
  user,
  profile,
  siteTitle = 'SCORE VAULT',
  onClose,
  onNotify,
}: SiteFeedbackModalProps) {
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
    if (!isOpen) return;
    setError(null);
    setSubmitted(false);
    setName(profile?.displayName || user?.displayName || '');
    setEmail(profile?.email || user?.email || '');
    return subscribeToPublicSiteFeedback(setEntries);
  }, [isOpen, profile?.displayName, profile?.email, user?.displayName, user?.email]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setError('Please write at least 3 characters before submitting.');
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
      onNotify?.('Thank you! Your feedback has been submitted.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback right now.');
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
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="bg-[#090C14] text-white px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
              <MessageSquarePlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="site-feedback-title"
                className="font-display text-base font-bold text-white truncate"
              >
                Feedback
              </h2>
              <p className="text-[11px] text-slate-400 truncate">{siteTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {/* Category Selector */}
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

            {/* Rating */}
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

            {/* Optional Name & Email (open to guests & logged-in users) */}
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

            {/* Message */}
            <div>
              <label
                htmlFor="site-feedback-textarea"
                className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
              >
                Message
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
                placeholder="Share your feedback, suggestion, or issue..."
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-[#0F172A] dark:text-white focus:outline-none focus:border-emerald-500 resize-none"
              />
            </div>

            {error && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p>
            )}

            {submitted && (
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                Feedback submitted. Thank you!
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
                disabled={submitting || message.trim().length < 3}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white dark:text-slate-950 bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting ? 'Submitting...' : 'Submit Feedback'}
              </button>
            </div>
          </form>

          {entries.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                Recent Feedback ({entries.length})
              </p>
              <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                {entries.slice(0, 10).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#0F172A] dark:text-white truncate">
                        {entry.authorName}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-[#FACC15] font-mono font-bold tabular-nums">
                          <Star className="w-3 h-3 fill-current" />
                          {entry.rating}
                        </span>
                        <span className="text-slate-400">{formatDateShort(entry.createdAt)}</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {entry.message}
                    </p>
                    {entry.adminReply && (
                      <div className="mt-1.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400 mr-1.5">
                          <ShieldCheck className="w-3 h-3" /> Team:
                        </span>
                        {entry.adminReply}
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

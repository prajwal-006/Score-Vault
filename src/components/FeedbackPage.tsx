import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Lock,
  LogIn,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  submitSiteFeedback,
  subscribeToMySiteFeedback,
} from '../lib/feedbackService';
import {
  formatDateShort,
  type AppRoute,
  type PublicFeedbackCategory,
  type PublicFeedbackEntry,
  type UserProfile,
} from '../types/platform';
import { CircuitButton } from './CircuitPrimitives';

interface FeedbackPageProps {
  enabled: boolean;
  user: User | null;
  profile: UserProfile | null;
  userTier: 'guest' | 'free' | 'paid';
  hasCoursePurchase: boolean;
  unlockedScopes: string[];
  siteTitle: string;
  onSignIn: () => void;
  onNavigate: (route: AppRoute) => void;
  onExploreExams?: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
}

const CATEGORY_OPTIONS: {
  id: PublicFeedbackCategory;
  label: string;
  paidOnly?: boolean;
}[] = [
  { id: 'general', label: 'Platform Experience' },
  { id: 'mock_tests', label: 'Course & Mock Tests', paidOnly: true },
  { id: 'feature_idea', label: 'Feature Request' },
  { id: 'bug_report', label: 'Report Issue' },
];

export function FeedbackPage({
  enabled,
  user,
  profile,
  userTier,
  hasCoursePurchase,
  unlockedScopes,
  siteTitle,
  onSignIn,
  onNavigate,
  onExploreExams,
  onNotify,
}: FeedbackPageProps) {
  const [entries, setEntries] = useState<PublicFeedbackEntry[]>([]);
  const [category, setCategory] = useState<PublicFeedbackCategory>(
    hasCoursePurchase ? 'mock_tests' : 'general'
  );
  const [selectedCourseTitle, setSelectedCourseTitle] = useState<string>('');
  const [rating, setRating] = useState<number>(5);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const courseOptions = useMemo(() => {
    const cleaned = unlockedScopes
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(cleaned));
  }, [unlockedScopes]);

  useEffect(() => {
    if (!hasCoursePurchase && category === 'mock_tests') {
      setCategory('general');
    }
  }, [hasCoursePurchase, category]);

  useEffect(() => {
    if (!enabled || !user?.uid) {
      setEntries([]);
      return;
    }
    return subscribeToMySiteFeedback(user.uid, setEntries);
  }, [enabled, user?.uid]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onSignIn();
      return;
    }
    if (!hasCoursePurchase && category === 'mock_tests') {
      setError('Course & Mock Test feedback is available after purchasing a Course Pass.');
      return;
    }
    const cleanMsg = message.trim();
    if (cleanMsg.length < 3) {
      setError('Please write at least 3 characters of feedback.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await submitSiteFeedback({
        user,
        profile,
        category,
        courseTitle:
          hasCoursePurchase && category === 'mock_tests'
            ? selectedCourseTitle || courseOptions[0] || 'Verified Pass Holder'
            : undefined,
        rating,
        message: cleanMsg,
      });
      setMessage('');
      setRating(5);
      setSuccessMsg('Thank you! Your feedback has been submitted privately to our team.');
      onNotify?.('Feedback submitted!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send feedback right now.';
      setError(msg);
      onNotify?.(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (!enabled) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
          <MessageSquarePlus className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" />
          <h1 className="text-xl font-black text-slate-900 dark:text-white">
            Feedback Currently Unavailable
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Feedback submissions are temporarily paused by the administrator.
          </p>
          <CircuitButton
            variant="secondary"
            circuitFrom="feedback"
            circuitTo="hub"
            onClick={() => onNavigate({ view: 'home' })}
          >
            Back to Home
          </CircuitButton>
        </div>
      </div>
    );
  }

  // Tier 1: Non-logged-in Guest Visitor — strictly show Sign-In prompt ONLY (zero forms, zero community posts)
  if (!user || userTier === 'guest') {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-10 text-center space-y-5 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center mx-auto shadow-xs">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              Sign In to Share Feedback
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Feedback on {siteTitle} is private to your account. Sign in to submit general platform
              suggestions, report an issue, or unlock verified course feedback.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <CircuitButton
              variant="dark"
              size="lg"
              circuitFrom="feedback"
              circuitTo="auth_modal"
              onClick={onSignIn}
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In to Continue</span>
            </CircuitButton>
            <CircuitButton
              variant="secondary"
              size="lg"
              circuitFrom="feedback"
              circuitTo="hub"
              onClick={() => (onExploreExams ? onExploreExams() : onNavigate({ view: 'home' }))}
            >
              Explore Exams
            </CircuitButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6">
      {/* Header with explicit Tier Badge */}
      <header className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
            <MessageSquarePlus className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                {siteTitle} Feedback
              </h1>
              {hasCoursePurchase ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35">
                  <Crown className="w-3 h-3" />
                  Course Pass Member
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                  Free Account
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {hasCoursePurchase
                ? 'Submit verified Course & Mock Test feedback or general platform suggestions. Only you and our team can view your submissions.'
                : 'Share platform feedback or report bugs. Course & Mock Test feedback unlocks automatically once you purchase a Course Pass.'}
            </p>
          </div>
        </div>

        {!hasCoursePurchase && (
          <CircuitButton
            variant="primary"
            size="sm"
            circuitFrom="feedback"
            circuitTo="passes"
            onClick={() => onNavigate({ view: 'passes' })}
            className="shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>View Course Passes</span>
          </CircuitButton>
        )}
      </header>

      {/* Tiered Submission Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5"
      >
        {/* Category Selector (Paid-only course feedback gated cleanly for non-purchasers) */}
        <div className="space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Feedback Category
          </label>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_OPTIONS.map((opt) => {
              const locked = Boolean(opt.paidOnly && !hasCoursePurchase);
              const selected = category === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    if (!locked) {
                      setCategory(opt.id);
                      setError(null);
                    }
                  }}
                  title={
                    locked
                      ? 'Purchase a Course Pass to unlock Course & Mock Test feedback'
                      : opt.label
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border transition-colors ${
                    locked
                      ? 'bg-slate-50 dark:bg-slate-950/60 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800 cursor-not-allowed'
                      : selected
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15] cursor-pointer'
                      : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
                  }`}
                >
                  {locked && <Lock className="w-3 h-3 shrink-0" />}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Non-purchaser notice explaining locked tier */}
        {!hasCoursePurchase && (
          <div className="rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <Lock className="w-4 h-4 text-amber-700 dark:text-[#FACC15] shrink-0 mt-0.5" />
              <span>
                <strong>Course &amp; Mock Tests Feedback</strong> is unlocked for learners who have
                purchased a Course Pass. You can still submit Platform Experience, Feature
                Requests, and Bug Reports below.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'passes' })}
              className="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] shrink-0 cursor-pointer"
            >
              Unlock Course Access
            </button>
          </div>
        )}

        {/* Course Selector for Purchased Course Members */}
        {hasCoursePurchase && category === 'mock_tests' && (
          <div className="space-y-1.5">
            <label
              htmlFor="sv-feedback-course-select"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300"
            >
              Course / Pass You Are Reviewing
            </label>
            <select
              id="sv-feedback-course-select"
              value={selectedCourseTitle || courseOptions[0] || 'Verified Pass Holder'}
              onChange={(e) => setSelectedCourseTitle(e.target.value)}
              className="w-full sm:max-w-md px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
            >
              {courseOptions.length > 0 ? (
                courseOptions.map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))
              ) : (
                <option value="Verified Pass Holder">Active Course Pass</option>
              )}
              <option value="All Mock Tests">All Mock Tests</option>
            </select>
          </div>
        )}

        {/* Rating Picker */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Your Rating:
          </span>
          <div className="inline-flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setRating(star)}
                aria-label={`Rate ${star} out of 5`}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Star
                  className={`w-5 h-5 ${
                    star <= rating
                      ? 'fill-[#FACC15] text-[#CA8A04] dark:text-[#FACC15]'
                      : 'text-slate-300 dark:text-slate-600'
                  }`}
                />
              </button>
            ))}
          </div>
          <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
            {rating}/5
          </span>
        </div>

        {/* Message Box */}
        <div className="space-y-1.5">
          <label
            htmlFor="sv-feedback-message"
            className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300"
          >
            Your Message
          </label>
          <textarea
            id="sv-feedback-message"
            rows={4}
            maxLength={1200}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setError(null);
              setSuccessMsg(null);
            }}
            placeholder={
              hasCoursePurchase && category === 'mock_tests'
                ? 'Share feedback about mock test quality, difficulty balance, explanations, or course syllabus...'
                : 'Share platform suggestions, UI improvements, or issues you encountered...'
            }
            className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15] resize-none"
          />
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Submitted privately under {profile?.displayName || user.email || 'your account'}</span>
            <span className="font-mono tabular-nums">{message.length}/1200</span>
          </div>
        </div>

        {error && (
          <p className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>
        )}
        {successMsg && (
          <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </p>
        )}

        <div className="flex items-center justify-end">
          <CircuitButton
            type="submit"
            variant="primary"
            size="md"
            disabled={submitting || message.trim().length < 3}
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'Submitting...' : 'Submit Feedback'}</span>
          </CircuitButton>
        </div>
      </form>

      {/* Owner-Only History (Strict isolation — user sees ONLY their own submissions & admin replies) */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              My Submitted Feedback
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your private submissions and official replies from the Score Vault team.
            </p>
          </div>
          <span className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {entries.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
            You haven&apos;t submitted any feedback yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
            {entries.map((entry) => {
              const catLabel =
                CATEGORY_OPTIONS.find((c) => c.id === entry.category)?.label || 'Feedback';
              return (
                <article key={entry.id} className="py-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded-md font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {catLabel}
                      </span>
                      {entry.courseTitle && (
                        <span className="px-2 py-0.5 rounded-md font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                          {entry.courseTitle}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-0.5 font-mono font-bold text-amber-700 dark:text-[#FACC15] tabular-nums">
                        <Star className="w-3 h-3 fill-current" />
                        {entry.rating}/5
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                      {formatDateShort(entry.createdAt)}
                    </span>
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {entry.message}
                  </p>

                  {entry.adminReply && (
                    <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/30 space-y-1">
                      <p className="text-[11px] font-bold text-amber-900 dark:text-[#FACC15] flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Official Team Reply
                      </p>
                      <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {entry.adminReply}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

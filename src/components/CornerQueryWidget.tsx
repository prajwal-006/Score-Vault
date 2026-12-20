import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  HelpCircle,
  Loader2,
  MessageSquareText,
  Send,
  X,
} from 'lucide-react';
import { validateHumanFormSubmission } from '../lib/botGuard';
import {
  submitSupportQuery,
  SUPPORT_QUERY_CATEGORY_LABELS,
} from '../lib/supportQueriesService';
import type { SiteSettings, SupportQueryCategory, UserProfile } from '../types/platform';

interface CornerQueryWidgetProps {
  isOpen: boolean;
  onToggle: (open: boolean) => void;
  onOpenFaqDrawer?: () => void;
  profile: UserProfile | null;
  siteSettings: SiteSettings;
}

const CATEGORY_OPTIONS: { value: SupportQueryCategory; label: string }[] = [
  { value: 'course_payment', label: SUPPORT_QUERY_CATEGORY_LABELS.course_payment },
  { value: 'test_technical', label: SUPPORT_QUERY_CATEGORY_LABELS.test_technical },
  { value: 'general', label: SUPPORT_QUERY_CATEGORY_LABELS.general },
  { value: 'other', label: SUPPORT_QUERY_CATEGORY_LABELS.other },
];

export function CornerQueryWidget({
  isOpen,
  onToggle,
  onOpenFaqDrawer,
  profile,
  siteSettings,
}: CornerQueryWidgetProps) {
  const [category, setCategory] = useState<SupportQueryCategory>('course_payment');
  const [message, setMessage] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const formOpenedAtRef = useRef<number>(Date.now());

  const showContact = siteSettings.showPublicContactInfo !== false;
  const supportEmail = showContact ? (siteSettings.supportEmail?.trim() || '') : '';

  useEffect(() => {
    if (isOpen) {
      formOpenedAtRef.current = Date.now();
    }
    if (isOpen && !contactInfo && (profile?.email || profile?.uid)) {
      setContactInfo(profile.email || profile.uid);
    }
  }, [isOpen, profile?.email, profile?.uid, contactInfo]);

  const handleReset = () => {
    setMessage('');
    setError(null);
    setSubmittedRef(null);
    setCopied(false);
    setHoneypot('');
    formOpenedAtRef.current = Date.now();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const botCheck = validateHumanFormSubmission({
      honeypotValue: honeypot,
      formOpenedAtMs: formOpenedAtRef.current,
      minFillMs: 1200,
    });
    if (!botCheck.ok) {
      setError(botCheck.reason || 'Please try again in a moment.');
      return;
    }
    if (message.trim().length < 5) {
      setError('Please enter at least 5 characters describing your query or issue.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitSupportQuery({
        category,
        message,
        contactInfo,
      });
      setSubmittedRef(res.referenceId);
      setMessage('');
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const friendly =
        raw && !raw.trim().startsWith('{')
          ? raw
          : supportEmail
          ? `Unable to submit your query right now. Please try again or email ${supportEmail}.`
          : 'Unable to submit your query right now. Please try again in a moment.';
      setError(friendly);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyRef = () => {
    if (!submittedRef) return;
    navigator.clipboard?.writeText(submittedRef).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed bottom-4 sm:bottom-6 right-4 sm:right-6 z-40 flex flex-col items-end gap-3 pointer-events-none">
      {/* Compact Query / Report Popover (Strictly a direct form — NOT a chatbot) */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-modal="false"
            aria-labelledby="corner-query-title"
            className="pointer-events-auto w-[min(92vw,370px)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3.5 bg-[#0F172A] text-white flex items-center justify-between gap-2">
              <h3
                id="corner-query-title"
                className="font-display text-sm font-extrabold tracking-tight"
              >
                Send a Query
              </h3>
              <button
                type="button"
                onClick={() => onToggle(false)}
                aria-label="Close query box"
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4">
              {submittedRef ? (
                <div className="py-4 text-center space-y-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h4 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
                    Query Submitted
                  </h4>

                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="font-mono text-sm font-extrabold text-slate-950 dark:text-[#FACC15]">
                      {submittedRef}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyRef}
                      className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copied ? (
                        <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  {supportEmail && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Official email: <span className="font-mono">{supportEmail}</span>
                    </p>
                  )}

                  <div className="pt-1 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleReset}
                      className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Submit Another
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggle(false)}
                      className="h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                  <div>
                    <label
                      htmlFor="corner-query-category"
                      className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Category / Topic
                    </label>
                    <select
                      id="corner-query-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as SupportQueryCategory)}
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="corner-query-message"
                      className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Query / Issue Details
                    </label>
                    <textarea
                      id="corner-query-message"
                      rows={4}
                      required
                      maxLength={1500}
                      value={message}
                      onChange={(e) => {
                        setMessage(e.target.value);
                        setError(null);
                      }}
                      placeholder="Describe your course, payment ID, technical issue, or general question…"
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="corner-query-contact"
                      className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Email or User ID <span className="font-normal text-slate-400">(Optional)</span>
                    </label>
                    <input
                      id="corner-query-contact"
                      type="text"
                      maxLength={200}
                      value={contactInfo}
                      onChange={(e) => setContactInfo(e.target.value)}
                      placeholder="yourname@email.com or User ID"
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    />
                  </div>

                  {/* Hidden honeypot field for automated bot submissions */}
                  <div aria-hidden="true" className="hidden">
                    <label htmlFor="corner-query-website">Website</label>
                    <input
                      id="corner-query-website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>

                  {error && (
                    <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                      {error}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {onOpenFaqDrawer ? (
                      <button
                        type="button"
                        onClick={() => {
                          onToggle(false);
                          onOpenFaqDrawer();
                        }}
                        className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-[#FACC15] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>Check FAQs first</span>
                      </button>
                    ) : (
                      <span />
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="h-9 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending…</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>Submit Query</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom-Corner Floating Toggle Button */}
      <button
        type="button"
        onClick={() => onToggle(!isOpen)}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Close Query form' : 'Open Query / Report form'}
        className="pointer-events-auto h-11 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-white dark:text-[#0F172A] border border-slate-700/80 dark:border-amber-300/60 shadow-lg text-xs font-extrabold inline-flex items-center gap-2 transition-transform hover:-translate-y-0.5 cursor-pointer"
      >
        {isOpen ? (
          <>
            <X className="w-4 h-4 shrink-0" />
            <span>Close</span>
          </>
        ) : (
          <>
            <MessageSquareText className="w-4 h-4 shrink-0 text-[#FACC15] dark:text-[#0F172A]" />
            <span>Query / Report</span>
          </>
        )}
      </button>
    </div>
  );
}

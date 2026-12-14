import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  HeartHandshake,
  HelpCircle,
  Mail,
  MessageSquarePlus,
  Search,
  X,
} from 'lucide-react';
import { DEFAULT_CHATBOT_FAQS } from '../data/seedPlatform';
import { SCORE_VAULT_BUSINESS } from '../data/scoreVaultCatalog';
import type { SiteSettings } from '../types/platform';

interface LeftFaqDrawerProps {
  isOpen: boolean;
  siteSettings: SiteSettings;
  onClose: () => void;
  onOpenDonate?: () => void;
  onOpenQueryBox?: () => void;
}

type DrawerTopic = 'all' | 'free' | 'courses' | 'payments' | 'general';

interface NormalizedFaq {
  id: string;
  question: string;
  answer: string;
  topic: Exclude<DrawerTopic, 'all'>;
  topicLabel: string;
}

function classifyFaqTopic(question: string, answer: string, keywords: string[]): {
  topic: Exclude<DrawerTopic, 'all'>;
  topicLabel: string;
} {
  const hay = `${question} ${answer} ${keywords.join(' ')}`.toLowerCase();
  if (hay.includes('refund') || hay.includes('cancel') || hay.includes('payment') || hay.includes('receipt') || hay.includes('razorpay')) {
    return { topic: 'payments', topicLabel: 'Payments & Refunds' };
  }
  if (hay.includes('free') || hay.includes('sample') || hay.includes('monthly') || hay.includes('all-india')) {
    return { topic: 'free', topicLabel: 'Free Mock Tests' };
  }
  if (hay.includes('course') || hay.includes('price') || hay.includes('validity') || hay.includes('sbi') || hay.includes('ibps') || hay.includes('access')) {
    return { topic: 'courses', topicLabel: 'Courses & Access' };
  }
  return { topic: 'general', topicLabel: 'General' };
}

export function LeftFaqDrawer({
  isOpen,
  siteSettings,
  onClose,
  onOpenDonate,
  onOpenQueryBox,
}: LeftFaqDrawerProps) {
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState<DrawerTopic>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const supportEmail = siteSettings.supportEmail?.trim() || SCORE_VAULT_BUSINESS.supportEmail;

  const faqs = useMemo<NormalizedFaq[]>(() => {
    const configured = (siteSettings.chatbotFaqs || []).filter(
      (item) => item.isActive && item.question.trim() && item.answer.trim()
    );
    const source = configured.length > 0 ? configured : DEFAULT_CHATBOT_FAQS;
    return source
      .filter((item) => item.isActive && item.question.trim() && item.answer.trim())
      .map((item) => {
        const meta = classifyFaqTopic(item.question, item.answer, item.keywords || []);
        return {
          id: item.id,
          question: item.question.trim(),
          answer: item.answer.trim(),
          topic: meta.topic,
          topicLabel: meta.topicLabel,
        };
      });
  }, [siteSettings.chatbotFaqs]);

  const filteredFaqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return faqs.filter((item) => {
      if (topic !== 'all' && item.topic !== topic) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.topicLabel.toLowerCase().includes(q)
      );
    });
  }, [faqs, topic, search]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[60] flex"
          role="dialog"
          aria-modal="true"
          aria-labelledby="left-faq-drawer-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
          />

          {/* Left Slide-Out Panel */}
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            className="relative z-10 w-full max-w-md h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#FACC15]/15 border border-[#FACC15]/30 text-[#FACC15] flex items-center justify-center shrink-0">
                  <HelpCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="left-faq-drawer-title"
                    className="font-display text-base font-extrabold tracking-tight truncate"
                  >
                    Common Q&amp;As (FAQs)
                  </h2>
                  <p className="text-[11px] text-slate-300 truncate">
                    Verified answers for SCORE VAULT courses, free tests &amp; refunds
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close FAQs drawer"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search & Topic Filters */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0 bg-slate-50/70 dark:bg-slate-950/40">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search FAQs (e.g. free mock, validity, refund)…"
                  className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'free', label: 'Free Tests' },
                    { id: 'courses', label: 'Courses & Access' },
                    { id: 'payments', label: 'Payments & Refunds' },
                    { id: 'general', label: 'General' },
                  ] as const
                ).map((tab) => {
                  const active = topic === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTopic(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FAQ Accordion List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {filteredFaqs.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <HelpCircle className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    No matching FAQ found
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Try another keyword or submit your question directly via our Query form.
                  </p>
                </div>
              ) : (
                filteredFaqs.map((item, index) => {
                  const isItemOpen = expandedId ? expandedId === item.id : index === 0;
                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isItemOpen ? '__none__' : item.id)}
                        aria-expanded={isItemOpen}
                        className="w-full px-5 py-4 text-left flex items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                      >
                        <div className="space-y-1 min-w-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
                            {item.topicLabel}
                          </span>
                          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                            {item.question}
                          </p>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 mt-1 transition-transform ${
                            isItemOpen ? 'rotate-180 text-slate-900 dark:text-[#FACC15]' : ''
                          }`}
                        />
                      </button>
                      {isItemOpen && (
                        <div className="px-5 pb-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                          {item.answer}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer Action Bar (Donate + Direct Query Form + Official Email — No Phone Number, No AI Bot) */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 space-y-2.5 shrink-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {onOpenDonate && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDonate();
                    }}
                    className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-slate-900 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <HeartHandshake className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Back the Vault</span>
                  </button>
                )}
                {onOpenQueryBox && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenQueryBox();
                    }}
                    className={`${
                      onOpenDonate ? '' : 'sm:col-span-2'
                    } h-10 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer`}
                  >
                    <MessageSquarePlus className="w-4 h-4" />
                    <span>Send a Query</span>
                  </button>
                )}
              </div>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>Official Email:</span>
                <a
                  href={`mailto:${supportEmail}`}
                  className="font-mono font-semibold text-slate-800 dark:text-slate-200 hover:underline"
                >
                  {supportEmail}
                </a>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

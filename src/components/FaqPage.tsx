import { useMemo, useState } from 'react';
import {
  ChevronDown,
  Clock,
  HelpCircle,
  Mail,
  Search,
} from 'lucide-react';
import type { PassPlan, SiteSettings } from '../types/platform';
import { CircuitSolderPad } from './CircuitPrimitives';

interface FaqPageProps {
  siteSettings: SiteSettings;
  plans: PassPlan[];
  isSignedIn?: boolean;
}

type FaqCategory = 'all' | 'exams' | 'passes' | 'account';

interface FaqEntry {
  id: string;
  category: Exclude<FaqCategory, 'all'>;
  categoryLabel: string;
  question: string;
  answer: string;
}

export function FaqPage({ siteSettings, plans, isSignedIn = false }: FaqPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<FaqCategory>('all');
  const [openId, setOpenId] = useState<string | null>('faq-free-mocks');

  const showContact = siteSettings.showPublicContactInfo !== false;
  const supportEmail = showContact ? (siteSettings.supportEmail?.trim() || '') : '';
  const supportHours = showContact ? (siteSettings.supportHours?.trim() || 'Mon–Sat, 9:00 AM – 7:00 PM IST') : '';

  const activePlans = useMemo(() => plans.filter((p) => p.isActive), [plans]);
  const planSummary = useMemo(() => {
    if (!isSignedIn) return '';
    if (activePlans.length === 0) {
      return 'Exam-scoped and All-Access Passes are available after sign-in with instant activation and zero auto-renewal.';
    }
    return activePlans
      .slice(0, 5)
      .map((p) => `${p.name} (₹${p.priceInr} for ${p.durationDays} days)`)
      .join(' · ');
  }, [activePlans, isSignedIn]);

  const faqList: FaqEntry[] = useMemo(() => {
    const builtIn: FaqEntry[] = [
      {
        id: 'faq-free-mocks',
        category: 'exams',
        categoryLabel: 'Exams & Tests',
        question: 'Which mock tests can I attempt for free before buying a pass?',
        answer:
          'Score Vault provides 1 permanent full-length Free Sample Mock Test per exam category plus 1 Monthly Free All-India Live Mock Test with rank/percentile analysis and detailed solutions so you can evaluate the CBT interface before purchasing any course.',
      },
      {
        id: 'faq-negative-marking',
        category: 'exams',
        categoryLabel: 'Exams & Tests',
        question: 'How does negative marking and CBT timing work?',
        answer:
          'Each exam follows its official marking pattern—for example +2 / -0.66 for UPSC Prelims, +1 / -0.25 for Bank Exams with locked 20-minute sectional timers, and +2 / -0.50 for SSC. You can also toggle untimed Practice Mode when revising concepts.',
      },
      {
        id: 'faq-calendar-notifications',
        category: 'exams',
        categoryLabel: 'Exams & Tests',
        question: 'Which tests appear in my Official Test Calendar and Notifications?',
        answer:
          'Your Official Test Calendar and Notification alerts automatically filter to show upcoming scheduled exams for the exam categories you have enrolled in, keeping your timeline focused without clutter from unrelated exams.',
      },
      {
        id: 'faq-pass-pricing',
        category: 'passes',
        categoryLabel: 'Passes & Coupons',
        question: 'What pass plans are available and do they auto-renew?',
        answer: isSignedIn
          ? `Current active passes: ${planSummary}. All passes are strictly one-time prepaid enrollments with zero auto-renewal.`
          : 'Sign in using the top-right Sign In button to view available exam passes and validity details. All passes are one-time prepaid enrollments with zero auto-renewal.',
      },
      {
        id: 'faq-early-renewal',
        category: 'passes',
        categoryLabel: 'Passes & Coupons',
        question: 'If I renew early, do my remaining pass days carry forward?',
        answer:
          'Yes. When you purchase a renewal or upgrade while your existing pass is still active, the new validity duration is stacked seamlessly on top of your current expiry date so you never lose remaining days.',
      },
      {
        id: 'faq-coupons-wallet',
        category: 'passes',
        categoryLabel: 'Passes & Coupons',
        question: 'How do exam-specific coupon codes and referral wallet balance work?',
        answer:
          'During Pass Checkout, eligible global and exam-specific coupon codes appear automatically for the pass you selected. You can apply a coupon code and also redeem your Refer & Earn wallet balance on the same order.',
      },
      {
        id: 'faq-active-recall',
        category: 'exams',
        categoryLabel: 'Exams & Tests',
        question: 'How do Active Recall games (Crosswords, Puzzles, Flashcards) help revision?',
        answer:
          'Under Explore Exams, switch to Active Recall to practice exam-specific Crosswords, Chronology & Logic Puzzles, Match-the-Pairs, Flashcards, and Cloze drills. Active Recall strengthens long-term retention between full mock tests.',
      },
      {
        id: 'faq-account-sync',
        category: 'account',
        categoryLabel: 'Account & Privacy',
        question: 'Are my test attempts, revision notebook, and bookmarks synced across devices?',
        answer:
          'Yes. Signing in with your account syncs your test history, accuracy analytics, saved bookmarks, mistake notebook, and active passes securely across phone, tablet, and desktop.',
      },
      {
        id: 'faq-refunds-support',
        category: 'account',
        categoryLabel: 'Account & Privacy',
        question: 'Where can I view refund terms or contact support for a payment issue?',
        answer: supportEmail
          ? `For duplicate charges, refunds, or technical activation issues, use the bottom-corner Query button to generate a tracking Reference ID (#SV-...) or email ${supportEmail} with your Payment ID.`
          : 'For duplicate charges, refunds, or technical activation issues, use the bottom-corner Query / Report button to generate a tracking Reference ID (#SV-...) with your Payment ID.',
      },
    ];

    // Include any custom admin-entered FAQ entries that have both question & answer filled
    const customFromSettings: FaqEntry[] = (siteSettings.chatbotFaqs ?? [])
      .filter((item) => item.isActive && item.question.trim() && item.answer.trim())
      .map((item) => ({
        id: `custom_${item.id}`,
        category: 'exams',
        categoryLabel: 'Platform Guide',
        question: item.question.trim(),
        answer: item.answer.trim(),
      }));

    return [...customFromSettings, ...builtIn];
  }, [planSummary, siteSettings.chatbotFaqs, isSignedIn, supportEmail]);

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return faqList.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [faqList, category, searchQuery]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Header */}
      <header className="space-y-3">
        <p className="text-xs font-semibold text-[#B45309] dark:text-[#FACC15]">
          Help Center · Frequently Asked Questions
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
          Everything you need to know about {siteSettings.siteTitle || 'Score Vault'}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
          Clear answers on mock tests, Active Recall games, exam passes, coupon codes, and account
          privacy.
        </p>
      </header>

      {/* Search & Category Filter Controls */}
      <section className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search questions (e.g. negative marking, coupon, active recall, pass renewal)..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
          {(
            [
              { id: 'all', label: 'All Topics' },
              { id: 'exams', label: 'Exams & Recall' },
              { id: 'passes', label: 'Passes & Coupons' },
              { id: 'account', label: 'Account & Privacy' },
            ] as const
          ).map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <CircuitSolderPad side="inline" energized={active} tone={active ? 'gold' : 'slate'} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* FAQ Accordion List */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
        {filteredFaqs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <HelpCircle className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No matching questions found
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Try a broader keyword or switch to All Topics.
            </p>
          </div>
        ) : (
          filteredFaqs.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(isOpen ? null : item.id)}
                  aria-expanded={isOpen}
                  className="w-full px-5 sm:px-6 py-4 text-left flex items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <CircuitSolderPad side="inline" energized={isOpen} tone={isOpen ? 'gold' : 'slate'} />
                      <span>{item.categoryLabel}</span>
                    </p>
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white leading-snug">
                      {item.question}
                    </h2>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 mt-1 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-slate-900 dark:text-[#FACC15]' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 sm:px-6 pb-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Support Contact Footer Strip */}
      {(supportEmail || supportHours) && (
        <section className="border-t border-slate-200 dark:border-slate-800 pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Still need assistance?
            </h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              {supportEmail && (
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {supportEmail}
                </a>
              )}
              {supportEmail && supportHours && <span aria-hidden="true">·</span>}
              {supportHours && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  {supportHours}
                </span>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

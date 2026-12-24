import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Mail, Search, X } from 'lucide-react';
import type { PassPlan, SiteSettings } from '../types/platform';

interface HelpFaqDrawerProps {
  open: boolean;
  onClose: () => void;
  siteSettings: SiteSettings;
  plans: PassPlan[];
  isSignedIn?: boolean;
}

type FaqCategory = 'all' | 'exams' | 'passes' | 'account';

interface FaqItem {
  id: string;
  category: Exclude<FaqCategory, 'all'>;
  title: string;
  bullets: Array<{ label: string; text: string }>;
}

const CATEGORIES: ReadonlyArray<{ id: FaqCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'exams', label: 'Exams' },
  { id: 'passes', label: 'Passes' },
  { id: 'account', label: 'Account' },
];

export function HelpFaqDrawer({
  open,
  onClose,
  siteSettings,
  plans,
  isSignedIn = false,
}: HelpFaqDrawerProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<FaqCategory>('all');
  const [openId, setOpenId] = useState<string | null>('free-mocks');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const showContact = siteSettings.showPublicContactInfo !== false;
  const supportEmail = showContact ? (siteSettings.supportEmail?.trim() || '') : '';
  const activePlans = useMemo(() => plans.filter((p) => p.isActive), [plans]);

  const items = useMemo<FaqItem[]>(() => {
    const builtIn: FaqItem[] = [
      {
        id: 'free-mocks',
        category: 'exams',
        title: 'Free Tests',
        bullets: [
          { label: 'Free Sample', text: '1 full mock per exam' },
        ],
      },
      {
        id: 'marking-timer',
        category: 'exams',
        title: 'Scoring & Timers',
        bullets: [
          { label: 'Sheet rules', text: 'Exam marks & penalty auto-apply' },
          { label: 'Section lock', text: 'One-way timer when enabled' },
          { label: 'Practice mode', text: 'Untimed with instant solutions' },
        ],
      },
      {
        id: 'passes-renewal',
        category: 'passes',
        title: 'Passes & Renewal',
        bullets: [
          { label: 'Prepaid', text: 'One-time, no auto-renewal' },
          { label: 'Early renew', text: 'Days stack on expiry' },
          ...(isSignedIn && activePlans.length > 0
            ? [
                {
                  label: 'Active',
                  text: activePlans
                    .slice(0, 3)
                    .map((p) => `${p.name} ₹${p.priceInr}`)
                    .join(' · '),
                },
              ]
            : []),
        ],
      },
      {
        id: 'coupons-points',
        category: 'passes',
        title: 'Coupons & Points',
        bullets: [
          { label: 'Coupons', text: 'Apply at checkout' },
          { label: 'Referral points', text: 'Stack on any pass' },
        ],
      },
      {
        id: 'sync-privacy',
        category: 'account',
        title: 'Sync & Privacy',
        bullets: [
          { label: 'Cloud sync', text: 'Attempts, bookmarks & passes' },
          { label: 'Payments', text: 'Razorpay / UPI QR verified' },
        ],
      },
      {
        id: 'refunds',
        category: 'account',
        title: 'Refunds & Support',
        bullets: [
          { label: 'Duplicate charge', text: '100% refund' },
          { label: 'Unused pass', text: '48-hour cancellation window' },
          { label: 'Timeline', text: '5–7 business days' },
        ],
      },
    ];

    const custom: FaqItem[] = (siteSettings.chatbotFaqs ?? [])
      .filter((f) => f.isActive && f.question.trim() && f.answer.trim())
      .map((f) => ({
        id: `custom_${f.id}`,
        category: 'exams',
        title: f.question.trim(),
        bullets: [{ label: 'Answer', text: f.answer.trim() }],
      }));

    return [...custom, ...builtIn];
  }, [activePlans, isSignedIn, siteSettings.chatbotFaqs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (category !== 'all' && it.category !== category) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.bullets.some(
          (b) =>
            b.label.toLowerCase().includes(q) || b.text.toLowerCase().includes(q)
        )
      );
    });
  }, [items, category, search]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="FAQs"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[1.5px] cursor-pointer"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
            className="relative z-10 w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col pb-safe"
          >
            <div className="px-4 h-14 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
                FAQs
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search FAQs"
                  className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-slate-900 dark:focus:border-[#FACC15]"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                {CATEGORIES.map((tab) => {
                  const active = category === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCategory(tab.id)}
                      className={`flex-1 h-7 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <p className="p-8 text-center text-xs font-semibold text-slate-500">
                  No matches
                </p>
              ) : (
                filtered.map((item) => {
                  const isOpen = openId === item.id;
                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        onClick={() => setOpenId(isOpen ? null : item.id)}
                        aria-expanded={isOpen}
                        className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                      >
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {item.title}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                            isOpen ? 'rotate-180 text-slate-900 dark:text-[#FACC15]' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <ul className="px-4 pb-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-disc pl-8">
                          {item.bullets.slice(0, 3).map((b, idx) => (
                            <li key={idx}>
                              <strong className="text-slate-900 dark:text-white">
                                {b.label}:
                              </strong>{' '}
                              {b.text}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {supportEmail && (
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:underline"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{supportEmail}</span>
                </a>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export default HelpFaqDrawer;

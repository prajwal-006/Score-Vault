import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CreditCard,
  FileText,
  FolderOpen,
  Gamepad2,
  Gift,
  HelpCircle,
  Layers,
  LayoutGrid,
  Link2,
  MapPin,
  MessageSquare,
  QrCode,
  Search,
  Settings,
  Shield,
  Sliders,
  Sparkles,
  Tag,
  Ticket,
  Users,
  X,
} from 'lucide-react';

export interface AdminQuickAction {
  id: string;
  label: string;
  description: string;
  group: 'Content' | 'Money' | 'People & Alerts' | 'Website';
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
}

export const ADMIN_QUICK_ACTIONS: ReadonlyArray<AdminQuickAction> = [
  {
    id: 'exams',
    label: 'Create Exam or Add Questions',
    description: 'Build exam folders, sub-exams, and upload questions using Google Sheets.',
    group: 'Content',
    keywords: 'exam test question sheet upload syllabus mock pyq quiz folder create add',
    icon: Layers,
    accentClass: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    id: 'free_mocks',
    label: 'Set Free Sample Test',
    description: 'Choose a free mock test students can try before paying.',
    group: 'Content',
    keywords: 'free sample demo trial mock test',
    icon: Sparkles,
    accentClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'memory_games',
    label: 'Create Memory Game',
    description: 'Add flashcards and quick active-recall practice sets.',
    group: 'Content',
    keywords: 'memory game flashcard recall revision drill',
    icon: Gamepad2,
    accentClass: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'hub_buttons',
    label: 'Edit Home Page Buttons',
    description: 'Add, rename, or arrange the main shortcut buttons students see first.',
    group: 'Content',
    keywords: 'home button shortcut card front page menu link',
    icon: LayoutGrid,
    accentClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    id: 'plans',
    label: 'Set Prices & Passes',
    description: 'Create paid pass plans, set ₹ price, validity days, and included exams.',
    group: 'Money',
    keywords: 'price plan pass subscription cost fee money rupee buy',
    icon: Tag,
    accentClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'coupons',
    label: 'Create Discount Coupon',
    description: 'Make promo codes (like SAVE20) that reduce the price at checkout.',
    group: 'Money',
    keywords: 'coupon discount promo code offer off checkout percentage save',
    icon: Ticket,
    accentClass: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
  },
  {
    id: 'referrals',
    label: 'Set Referral Points',
    description: 'Decide how many points both friends earn from a referral code.',
    group: 'Money',
    keywords: 'referral invite friend points reward bonus wallet earn',
    icon: Gift,
    accentClass: 'bg-pink-50 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300',
  },
  {
    id: 'payments',
    label: 'View Payments & Orders',
    description: 'Check student payments, active orders, and transaction status.',
    group: 'Money',
    keywords: 'payment order receipt razorpay transaction history refund',
    icon: CreditCard,
    accentClass: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
  {
    id: 'manual_qr',
    label: 'Update UPI QR Code',
    description: 'Upload your UPI QR image, payee name, and UPI ID for manual payments.',
    group: 'Money',
    keywords: 'upi qr scan manual pay gpay phonepe paytm',
    icon: QrCode,
    accentClass: 'bg-lime-50 text-lime-700 dark:bg-lime-950/60 dark:text-lime-300',
  },
  {
    id: 'notifications',
    label: 'Create Front Banner or Alert',
    description: 'Show a popup banner with image & link when users open the website.',
    group: 'People & Alerts',
    keywords: 'banner popup notification alert announcement offer link image welcome',
    icon: Bell,
    accentClass: 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
  },
  {
    id: 'faqs',
    label: 'Add Help FAQ',
    description: 'Write quick answers to questions students ask most often.',
    group: 'People & Alerts',
    keywords: 'faq help question answer support guide',
    icon: HelpCircle,
    accentClass: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'students',
    label: 'Manage Students',
    description: 'Search registered users, inspect passes, and check account activity.',
    group: 'People & Alerts',
    keywords: 'student user account member profile search pass',
    icon: Users,
    accentClass: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    id: 'team',
    label: 'Add Co-Owner or Sub-Admin',
    description: 'Invite team members across the 3 admin levels and pick their permissions.',
    group: 'People & Alerts',
    keywords: 'admin team co-owner sub-admin role permission staff invite',
    icon: Shield,
    accentClass: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  },
  {
    id: 'comments',
    label: 'Review Student Comments',
    description: 'Read, approve, or remove feedback and test reviews.',
    group: 'People & Alerts',
    keywords: 'comment review feedback message moderate',
    icon: MessageSquare,
    accentClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'locations',
    label: 'View Student Locations',
    description: 'See regional distribution of learners on the map.',
    group: 'People & Alerts',
    keywords: 'location city state map region area',
    icon: MapPin,
    accentClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    id: 'features',
    label: 'Turn Features ON or OFF',
    description: 'Enable or hide website tools (like games, passes, or referrals) in one click.',
    group: 'Website',
    keywords: 'feature toggle switch enable disable on off hide show maintenance',
    icon: Sliders,
    accentClass: 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300',
  },
  {
    id: 'settings',
    label: 'Edit Site Title & Look',
    description: 'Change website name, announcement text, and general settings.',
    group: 'Website',
    keywords: 'website title logo theme color name text branding settings',
    icon: Settings,
    accentClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
  {
    id: 'contact',
    label: 'Update Contact & Social Links',
    description: 'Change support email, phone number, and social links.',
    group: 'Website',
    keywords: 'contact email phone whatsapp telegram youtube instagram support',
    icon: Link2,
    accentClass: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
  {
    id: 'policies',
    label: 'Edit Policies & Terms',
    description: 'Update Terms, Privacy Policy, Refund rules, and About details.',
    group: 'Website',
    keywords: 'policy terms privacy refund legal about doc',
    icon: FileText,
    accentClass: 'bg-stone-100 text-stone-700 dark:bg-slate-800 dark:text-slate-300',
  },
  {
    id: 'google_files',
    label: 'Open All Google Files',
    description: 'Access every linked Google Drive folder and Sheet in one place.',
    group: 'Website',
    keywords: 'google drive sheet folder doc slides file sync link',
    icon: FolderOpen,
    accentClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'handbook',
    label: 'Step-by-Step Guide',
    description: 'Read simple arrow-by-arrow instructions for every admin section.',
    group: 'Website',
    keywords: 'guide help handbook manual how to tutorial',
    icon: BookOpen,
    accentClass: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'errors',
    label: 'Check Error Audit Log',
    description: 'Spot and resolve any reported website or question errors.',
    group: 'Website',
    keywords: 'error bug flag issue log report fix',
    icon: AlertTriangle,
    accentClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
];

const GROUP_FILTERS: ReadonlyArray<'All' | AdminQuickAction['group']> = [
  'All',
  'Content',
  'Money',
  'People & Alerts',
  'Website',
];

interface AdminQuickStartGuideProps {
  onSelect: (sectionId: string) => void;
}

export function AdminQuickStartGuide({ onSelect }: AdminQuickStartGuideProps) {
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<'All' | AdminQuickAction['group']>('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ADMIN_QUICK_ACTIONS.filter((item) => {
      if (activeGroup !== 'All' && item.group !== activeGroup) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.includes(q) ||
        item.group.toLowerCase().includes(q)
      );
    });
  }, [query, activeGroup]);

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            What do you want to create or change?
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tap any card below to jump straight to the right tool — no guessing needed.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search: exam, coupon, banner, team..."
            aria-label="Search admin actions"
            className="w-full h-9 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Row */}
      <div className="flex flex-wrap gap-1.5">
        {GROUP_FILTERS.map((group) => {
          const active = activeGroup === group;
          return (
            <button
              key={group}
              type="button"
              onClick={() => setActiveGroup(group)}
              className={`h-7 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white dark:bg-[#FACC15] dark:text-[#0F172A]'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {group}
            </button>
          );
        })}
      </div>

      {/* Action Cards Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No matching tool for &ldquo;{query}&rdquo;. Try words like <span className="font-semibold">exam</span>, <span className="font-semibold">coupon</span>, <span className="font-semibold">price</span>, or <span className="font-semibold">banner</span>.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {filtered.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 bg-slate-50/60 dark:bg-slate-950/50 hover:bg-white dark:hover:bg-slate-800/70 p-3 flex items-start gap-3 transition-all cursor-pointer"
              >
                <span className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${item.accentClass}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {item.label}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export interface AdminSectionGuide {
  steps: string[];
  saveMode: 'live' | 'both' | 'google';
}

export const ADMIN_SECTION_STEPS: Record<string, AdminSectionGuide> = {
  handbook: {
    steps: ['Find the tool you need below', 'Follow the arrow steps', 'Click Open Doc to read or edit the team guide'],
    saveMode: 'google',
  },
  exams: {
    steps: ['Type exam name & click Create Exam', 'Open its Google Sheet & add questions under Row 1', 'Click Sync Flow to make tests live'],
    saveMode: 'both',
  },
  free_mocks: {
    steps: ['Choose a free sample test for new visitors', 'Changes appear on the home page right away'],
    saveMode: 'both',
  },
  memory_games: {
    steps: ['View active flashcard & recall games', 'Turn games ON or OFF', 'Open Sheet to plan more topics'],
    saveMode: 'both',
  },
  hub_buttons: {
    steps: ['Add a button name & choose where it opens', 'Click Save to publish on the front page', 'Use Sheet to reorder or bulk edit'],
    saveMode: 'both',
  },
  plans: {
    steps: ['Enter pass name, ₹ price & validity days', 'Pick which exams it unlocks & Save', 'Students see it on Courses & Pricing instantly'],
    saveMode: 'both',
  },
  coupons: {
    steps: ['Enter code (e.g. SAVE20) & discount amount', 'Set expiry / usage limit & click Add', 'Students type it at checkout to lower price'],
    saveMode: 'both',
  },
  referrals: {
    steps: ['Set the points both friends earn', 'Save (both sides always get the exact same reward)', 'Only brand-new accounts see the popup once'],
    saveMode: 'both',
  },
  payments: {
    steps: ['Check paid orders, amounts & dates', 'Filter or inspect any student payment', 'Click Sync to update your Payments Sheet'],
    saveMode: 'live',
  },
  manual_qr: {
    steps: ['Enter your UPI ID & business name', 'Upload your QR code image', 'Switch Manual QR ON to show it at checkout'],
    saveMode: 'both',
  },
  notifications: {
    steps: ['Pick "Front Page Popup Banner" for entry popups', 'Add title, message, optional image & link URL', 'Both the button & top-right X open your link'],
    saveMode: 'both',
  },
  faqs: {
    steps: ['Type a common student question', 'Write a short, clear answer & click Add', 'Shows inside the FAQs drawer immediately'],
    saveMode: 'both',
  },
  students: {
    steps: ['Search any student by name or email', 'View active passes & account status', 'Click Sync to export the latest directory to Sheet'],
    saveMode: 'live',
  },
  comments: {
    steps: ['Read recent student comments & feedback', 'Approve good reviews or remove spam', 'Sync to keep a backup in your Sheet'],
    saveMode: 'live',
  },
  locations: {
    steps: ['Check where students are joining from', 'Only owner-approved admins can view this', 'Sync to export summary counts to Sheet'],
    saveMode: 'live',
  },
  team: {
    steps: ['Type a teammate email & pick level (Co-Owner or Level 1–3)', 'Tick only the tools they are allowed to edit', 'Only approved team members see the Admin button'],
    saveMode: 'both',
  },
  features: {
    steps: ['Tap any switch to turn a feature ON or OFF', 'Changes take effect immediately for all students', 'Use Maintenance Mode only during big updates'],
    saveMode: 'both',
  },
  settings: {
    steps: ['Update site name, headline or announcement bar', 'Click Save to publish right away', 'Click Sync to keep your Settings Sheet updated'],
    saveMode: 'both',
  },
  contact: {
    steps: ['Enter support email, phone & social links', 'Save to update the sidebar & Contact page', 'Shows immediately on desktop & mobile'],
    saveMode: 'both',
  },
  policies: {
    steps: ['Open the linked Policies Google Doc', 'Edit Terms, Privacy or Refund text under each heading', 'Click Sync to push changes live to the website'],
    saveMode: 'google',
  },
  google_files: {
    steps: ['Connect scorevault47@gmail.com once', 'Missing files are created automatically', 'Live / Offline status updates on its own'],
    saveMode: 'google',
  },
  errors: {
    steps: ['Check any open error alerts below', 'Resolve fixed issues to keep the log clean', 'Sync anytime to back up logs to your Google Sheet'],
    saveMode: 'live',
  },
};

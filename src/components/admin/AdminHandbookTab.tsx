import { useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Layers,
  Mail,
  RotateCcw,
  Search,
  Wallet,
} from 'lucide-react';
import { buildOwnerControlSheetUrl, buildOwnerDocUrl } from '../../lib/googleControlCenter';
import { buildExactFolderUrl, GOOGLE_PRODUCT_LINKS } from '../../lib/googleProductLinks';
import type { MasterSheetConfig } from '../../lib/sheetAccessService';

interface AdminHandbookTabProps {
  masterConfig: MasterSheetConfig | null;
  onOpenGoogleControl: () => void;
  onOpenExamsTab: () => void;
  onOpenWebsiteHub: () => void;
}

const CHECKLIST_STORAGE_KEY = 'sv_admin_handbook_done_v1';
const GMAIL_URL = GOOGLE_PRODUCT_LINKS.gmail;
const CALENDAR_URL = GOOGLE_PRODUCT_LINKS.calendar;

interface ChecklistStep {
  id: string;
  title: string;
  hint: string;
}

const CHECKLIST_STEPS: ChecklistStep[] = [
  {
    id: 'connect',
    title: 'Sign in with scorevault47@gmail.com',
    hint: 'Open Google Control and click Sign in with Google once.',
  },
  {
    id: 'open_control_sheet',
    title: 'Open the Website Control Sheet',
    hint: 'Look at the tabs: Start Here, Plans, Coupons, Announcements, Features, Settings, FAQs.',
  },
  {
    id: 'open_handbook_doc',
    title: 'Open the Admin Handbook & Policies Doc',
    hint: 'Terms, Privacy, and Refund notes live in this Google Doc.',
  },
  {
    id: 'check_exam_sheet',
    title: 'Check one separate Exam Sheet & Drive folder',
    hint: 'Each exam (SBI Clerk, SBI PO, etc.) has its own separate file — never mix two exams.',
  },
  {
    id: 'sync',
    title: 'Try clicking "Sync Everything From Google"',
    hint: 'After editing any Google Sheet or Doc, this button makes changes live.',
  },
  {
    id: 'orders',
    title: 'Peek at Website & Orders',
    hint: 'That is the only place you check QR payments, student expiry, or reported mistakes.',
  },
];

interface TaskFinderItem {
  task: string;
  keywords: string;
  where: string;
  product: 'Google Sheets' | 'Google Docs' | 'Google Drive' | 'Google Calendar' | 'Gmail' | 'Website';
  actionKind: 'sheet' | 'doc' | 'exams' | 'calendar' | 'drive' | 'gmail' | 'website';
}

const TASK_FINDER_ITEMS: TaskFinderItem[] = [
  {
    task: 'Add or edit mock test questions',
    keywords: 'question mock test sbi clerk po cpo ibps ssc answer option image table',
    where: 'That exam’s separate Google Sheet + Drive folder',
    product: 'Google Sheets',
    actionKind: 'exams',
  },
  {
    task: 'Change plan prices or validity days',
    keywords: 'price plan pass rupee rs cost days subscription',
    where: 'Website Control Sheet → Plans tab',
    product: 'Google Sheets',
    actionKind: 'sheet',
  },
  {
    task: 'Add a discount or coupon code',
    keywords: 'coupon discount promo offer code sale percent flat',
    where: 'Website Control Sheet → Coupons tab',
    product: 'Google Sheets',
    actionKind: 'sheet',
  },
  {
    task: 'Post a top bar notice or welcome popup',
    keywords: 'announcement popup banner alert notice top bar offer message',
    where: 'Website Control Sheet → Announcements tab',
    product: 'Google Sheets',
    actionKind: 'sheet',
  },
  {
    task: 'Turn any website button or payment mode On/Off',
    keywords: 'feature switch toggle turn off hide show razorpay qr quiz leaderboard maintenance',
    where: 'Website Control Sheet → Features tab',
    product: 'Google Sheets',
    actionKind: 'sheet',
  },
  {
    task: 'Edit Refer & Earn rewards, points, or UPI ID',
    keywords: 'refer referral earn reward points wallet upi qr contact phone email social whatsapp telegram instagram youtube headline',
    where: 'Website Control Sheet → Settings tab',
    product: 'Google Sheets',
    actionKind: 'sheet',
  },
  {
    task: 'Update Help page questions (FAQs)',
    keywords: 'faq help common question answer support',
    where: 'Website Control Sheet → FAQs tab',
    product: 'Google Sheets',
    actionKind: 'sheet',
  },
  {
    task: 'Edit Terms, Privacy, or Refund Policy',
    keywords: 'terms privacy refund policy legal',
    where: 'Admin Handbook & Policies Google Doc',
    product: 'Google Docs',
    actionKind: 'doc',
  },
  {
    task: 'Schedule upcoming test dates',
    keywords: 'calendar date schedule live test reminder',
    where: 'Google Calendar',
    product: 'Google Calendar',
    actionKind: 'calendar',
  },
  {
    task: 'Upload diagrams or question images',
    keywords: 'image photo diagram folder drive upload',
    where: 'That exam’s separate Google Drive folder',
    product: 'Google Drive',
    actionKind: 'drive',
  },
  {
    task: 'Reply to student emails',
    keywords: 'email inbox mail reply message student support',
    where: 'Gmail (scorevault47@gmail.com)',
    product: 'Gmail',
    actionKind: 'gmail',
  },
  {
    task: 'Approve manual QR payment or refund an order',
    keywords: 'payment approve order utr qr manual refund student expiry mistake flag undo backup',
    where: 'Website & Orders tab',
    product: 'Website',
    actionKind: 'website',
  },
];

interface Playbook {
  id: string;
  title: string;
  time: string;
  steps: string[];
}

const PLAYBOOKS: Playbook[] = [
  {
    id: 'new-exam',
    title: 'Add a brand-new exam (example: SBI Clerk)',
    time: '1 min',
    steps: [
      'Open the Exams tab at the top of the Admin Panel.',
      'Click + New Exam, type the exam name (e.g. SBI Clerk), and confirm.',
      'The app automatically creates 1 separate Google Sheet and 1 separate Drive folder for that exam.',
      'Open the new Sheet, read the short "How To Use" tab, type your questions, then click Sync.',
    ],
  },
  {
    id: 'price-coupon',
    title: 'Change a price, add a coupon, or edit Settings',
    time: '1 min',
    steps: [
      'Open Google Control → click Open Sheet next to Website Control Sheet.',
      'Go to the matching tab (Plans, Coupons, Announcements, Features, Settings, or FAQs).',
      'Edit the cells in plain English and close or leave the sheet open (Google auto-saves).',
      'Come back to Google Control and click Sync Everything From Google.',
    ],
  },
  {
    id: 'approve-qr',
    title: 'Approve a student’s manual UPI / QR payment',
    time: '30 sec',
    steps: [
      'Open the Website & Orders tab at the top.',
      'Click Payments & QR Approvals.',
      'Check the student’s UTR reference number in your bank/UPI app.',
      'Click Approve to unlock the pass immediately for that student.',
    ],
  },
  {
    id: 'undo',
    title: 'Undo a mistake if a Google Sheet edit broke something',
    time: '30 sec',
    steps: [
      'Open the Website & Orders tab → click Sync Safety & Undo.',
      'Pick the earlier saved backup snapshot from the list.',
      'Click Restore to roll the website back safely, then fix the Sheet row.',
    ],
  },
];

interface QuizQuestion {
  id: string;
  q: string;
  options: string[];
  answerIdx: number;
  note: string;
}

const QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    id: 'q1',
    q: 'Should you put SBI Clerk and SBI PO questions inside the same Google Sheet?',
    options: ['Yes, merge everything', 'No, keep 1 separate Sheet + 1 Drive folder per exam'],
    answerIdx: 1,
    note: 'Keeping each exam separate prevents mixing tests or images by mistake.',
  },
  {
    id: 'q2',
    q: 'After you change a coupon code in the Website Control Sheet, what makes it live?',
    options: ['Click "Sync Everything From Google"', 'Delete the exam and start over'],
    answerIdx: 0,
    note: 'One click pulls Plans, Coupons, Announcements, Features, Settings, FAQs, and Policies.',
  },
  {
    id: 'q3',
    q: 'Where do you go to approve a student’s manual UPI / QR payment?',
    options: ['Google Drive', 'Website & Orders → Payments & QR Approvals'],
    answerIdx: 1,
    note: 'Orders, student expiry, reported mistakes, and undo backups stay inside Website & Orders.',
  },
];

function loadCompletedSteps(): Set<string> {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function AdminHandbookTab({
  masterConfig,
  onOpenGoogleControl,
  onOpenExamsTab,
  onOpenWebsiteHub,
}: AdminHandbookTabProps) {
  const [doneIds, setDoneIds] = useState<Set<string>>(() => loadCompletedSteps());
  const [finderQuery, setFinderQuery] = useState('');
  const [openPlaybookId, setOpenPlaybookId] = useState<string>('new-exam');
  const [quizChoices, setQuizChoices] = useState<Record<string, number>>({});

  const toggleStep = (id: string) => {
    setDoneIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const resetChecklist = () => {
    setDoneIds(new Set());
    try {
      localStorage.removeItem(CHECKLIST_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const filteredTasks = useMemo(() => {
    const q = finderQuery.trim().toLowerCase();
    if (!q) return TASK_FINDER_ITEMS;
    return TASK_FINDER_ITEMS.filter(
      (item) =>
        item.task.toLowerCase().includes(q) ||
        item.where.toLowerCase().includes(q) ||
        item.product.toLowerCase().includes(q) ||
        item.keywords.includes(q)
    );
  }, [finderQuery]);

  const progressPct = Math.round((doneIds.size / CHECKLIST_STEPS.length) * 100);
  const controlSheetUrl = buildOwnerControlSheetUrl(
    masterConfig?.controlSheetUrlOrId || masterConfig?.googleModules?.settings || masterConfig?.sheetUrlOrId
  );
  const docUrl = buildOwnerDocUrl(
    masterConfig?.handbookDocUrlOrId || masterConfig?.googleModules?.handbook_doc
  );
  const driveUrl =
    buildExactFolderUrl(masterConfig?.masterDriveFolderUrlOrId || masterConfig?.googleModules?.exams_folder) ||
    GOOGLE_PRODUCT_LINKS.driveHome;

  const renderActionBtn = (kind: TaskFinderItem['actionKind']) => {
    const baseCls =
      'inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-900 dark:text-white cursor-pointer shrink-0 transition-colors';
    if (kind === 'sheet') {
      return (
        <a href={controlSheetUrl} target="_blank" rel="noopener noreferrer" className={baseCls}>
          Open Sheet <ExternalLink className="w-3 h-3" />
        </a>
      );
    }
    if (kind === 'doc') {
      return (
        <a href={docUrl} target="_blank" rel="noopener noreferrer" className={baseCls}>
          Open Doc <ExternalLink className="w-3 h-3" />
        </a>
      );
    }
    if (kind === 'calendar') {
      return (
        <a href={CALENDAR_URL} target="_blank" rel="noopener noreferrer" className={baseCls}>
          <Calendar className="w-3.5 h-3.5" /> Open
        </a>
      );
    }
    if (kind === 'drive') {
      return (
        <a href={driveUrl} target="_blank" rel="noopener noreferrer" className={baseCls}>
          <FolderOpen className="w-3.5 h-3.5" /> Open
        </a>
      );
    }
    if (kind === 'gmail') {
      return (
        <a href={GMAIL_URL} target="_blank" rel="noopener noreferrer" className={baseCls}>
          <Mail className="w-3.5 h-3.5" /> Open
        </a>
      );
    }
    if (kind === 'exams') {
      return (
        <button type="button" onClick={onOpenExamsTab} className={baseCls}>
          <Layers className="w-3.5 h-3.5" /> Exams Tab
        </button>
      );
    }
    return (
      <button type="button" onClick={onOpenWebsiteHub} className={baseCls}>
        <Wallet className="w-3.5 h-3.5" /> Website Tab
      </button>
    );
  };

  const quizScore = QUIZ_QUESTIONS.filter((q) => quizChoices[q.id] === q.answerIdx).length;
  const quizAnswered = Object.keys(quizChoices).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Admin Handbook
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Learn how to run Score Vault in 3 minutes — no technical knowledge needed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={docUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-900 dark:text-white transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Policies Google Doc
            <ExternalLink className="w-3 h-3" />
          </a>
          <button
            type="button"
            onClick={onOpenGoogleControl}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Go to Google Control
          </button>
        </div>
      </div>

      {/* 1. Interactive New Admin Progress Checklist */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              First-Day Checklist
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tick each step as you try it. Saved on this device.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono font-bold text-slate-900 dark:text-white tabular-nums">
              {doneIds.size}/{CHECKLIST_STEPS.length} ready
            </span>
            {doneIds.size > 0 && (
              <button
                type="button"
                onClick={resetChecklist}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            )}
          </div>
        </div>

        {/* Clean Progress Bar */}
        <div className="h-1.5 bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full bg-emerald-600 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {CHECKLIST_STEPS.map((step) => {
            const done = doneIds.has(step.id);
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => toggleStep(step.id)}
                className="w-full px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer flex items-start gap-3"
              >
                <span
                  className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                    done
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                  }`}
                >
                  {done && <Check className="w-3.5 h-3.5" />}
                </span>
                <div className="min-w-0">
                  <p
                    className={`text-sm font-semibold ${
                      done
                        ? 'text-slate-400 dark:text-slate-500 line-through'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {step.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{step.hint}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. "Where Do I Change This?" Instant Finder */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Where Do I Change This?
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Type what you want to do and jump straight to the right Google tool.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={finderQuery}
              onChange={(e) => setFinderQuery(e.target.value)}
              placeholder="Try: coupon, price, question…"
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredTasks.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No match for &ldquo;{finderQuery.trim()}&rdquo;. Try searching for price, coupon, exam, QR, or policy.
            </p>
          ) : (
            filteredTasks.map((item) => (
              <div
                key={item.task}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {item.task}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {item.product}
                    </span>{' '}
                    · {item.where}
                  </p>
                </div>
                {renderActionBtn(item.actionKind)}
              </div>
            ))
          )}
        </div>
      </section>

      {/* 3. Step-by-Step Playbooks */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Step-by-Step Playbooks
          </h2>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {PLAYBOOKS.map((pb) => {
            const expanded = openPlaybookId === pb.id;
            return (
              <div key={pb.id}>
                <button
                  type="button"
                  onClick={() => setOpenPlaybookId(expanded ? '' : pb.id)}
                  className="w-full px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {expanded ? (
                      <ChevronDown className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {pb.title}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
                    {pb.time}
                  </span>
                </button>
                {expanded && (
                  <ol className="px-11 pb-4 space-y-2 text-xs text-slate-700 dark:text-slate-300 list-decimal">
                    {pb.steps.map((step, i) => (
                      <li key={i} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. 30-Second Confidence Check Quiz */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Quick Check (3 tiny questions)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              A fun 30-second test to make sure any new admin feels confident.
            </p>
          </div>
          {quizAnswered > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {quizScore}/{QUIZ_QUESTIONS.length} correct
            </span>
          )}
        </div>

        <div className="space-y-3">
          {QUIZ_QUESTIONS.map((qq, qIdx) => {
            const picked = quizChoices[qq.id];
            const answered = picked !== undefined;
            const correct = picked === qq.answerIdx;
            return (
              <div
                key={qq.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
              >
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {qIdx + 1}. {qq.q}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {qq.options.map((opt, oIdx) => {
                    const isSelected = picked === oIdx;
                    const isRight = oIdx === qq.answerIdx;
                    let cls =
                      'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:border-blue-500';
                    if (answered && isSelected && isRight) {
                      cls =
                        'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 font-semibold';
                    } else if (answered && isSelected && !isRight) {
                      cls =
                        'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 font-semibold';
                    } else if (answered && isRight) {
                      cls =
                        'border-emerald-500/60 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300';
                    }
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setQuizChoices((prev) => ({ ...prev, [qq.id]: oIdx }))}
                        className={`px-3 py-2 rounded-lg border text-left text-xs cursor-pointer transition-colors ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {answered && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {correct ? 'Spot on — ' : 'Good try — '}
                    {qq.note}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

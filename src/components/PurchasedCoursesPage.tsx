import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  GraduationCap,
  Mail,
  Receipt,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  buildSelectableExamOptions,
  collectKnownTreeNodeIds,
  describeAccessScope,
  hasTestAccess,
  normalizeCategoryTag,
} from '../lib/accessControl';
import {
  AnimatedPadlock,
  RollingNumber,
  StaggerGridItem,
  TACTILE_HOVER,
  TACTILE_TAP,
  UnlockSheenOverlay,
} from './MotionPrimitives';
import {
  buildCourseEnrollmentReceiptEmail,
  type SendGmailMessageInput,
} from '../lib/gmailService';
import { GmailConfirmModal } from './GmailConfirmModal';
import type {
  ActiveUserPass,
  Exam,
  MockTest,
  UpscTreeNode,
  UserProfile,
} from '../types/platform';

interface PurchasedCoursesPageProps {
  profile: UserProfile | null;
  activePasses: ActiveUserPass[];
  exams: Exam[];
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
  isAdmin: boolean;
  justUnlockedPlanId?: string | null;
  onOpenExam: (examId: string) => void;
  onOpenUpscExam?: (nodeId: string) => void;
  onOpenStore: () => void;
}

export function PurchasedCoursesPage({
  profile,
  activePasses,
  exams,
  tests,
  upscNodes,
  isAdmin,
  justUnlockedPlanId = null,
  onOpenExam,
  onOpenUpscExam,
  onOpenStore,
}: PurchasedCoursesPageProps) {
  const [gmailDraft, setGmailDraft] = useState<SendGmailMessageInput | null>(null);
  const nowMs = Date.now();
  const toMs = (v: ActiveUserPass['expiresAt']): number =>
    !v ? 0 : typeof v === 'number' ? v : v.toMillis();

  const livePasses = useMemo(
    () =>
      activePasses
        .filter((p) => p.status === 'active' && toMs(p.expiresAt) > nowMs)
        .sort((a, b) => toMs(b.expiresAt) - toMs(a.expiresAt)),
    [activePasses, nowMs]
  );

  const expiredPasses = useMemo(
    () =>
      activePasses
        .filter((p) => p.status !== 'active' || toMs(p.expiresAt) <= nowMs)
        .sort((a, b) => toMs(b.expiresAt) - toMs(a.expiresAt)),
    [activePasses, nowMs]
  );

  const examOptions = useMemo(
    () => buildSelectableExamOptions(exams, upscNodes),
    [exams, upscNodes]
  );

  const knownTreeNodeIds = useMemo(
    () => collectKnownTreeNodeIds(exams, upscNodes),
    [exams, upscNodes]
  );

  const unlockedExams = useMemo(() => {
    const nodesById = new Map(upscNodes.map((n) => [n.id, n]));
    const getAncestors = (nodeId: string): string[] => {
      const chain: string[] = [];
      const seen = new Set<string>();
      let cursor = nodesById.get(nodeId);
      while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        chain.push(cursor.id);
        cursor = cursor.parentId ? nodesById.get(cursor.parentId) : undefined;
      }
      return chain;
    };

    const map = new Map<
      string,
      {
        id: string;
        title: string;
        category: string;
        testCount: number;
        source: 'exam' | 'upsc';
      }
    >();

    for (const exam of exams) {
      if (exam.isActive === false) continue;
      if (exam.nodeType === 'category' || exam.nodeType === 'organization') continue;
      const cat = normalizeCategoryTag(exam.category || exam.name);
      const accessible =
        isAdmin ||
        hasTestAccess(
          livePasses,
          {
            examId: exam.id,
            ancestorExamIds: [exam.id, ...(exam.parentId ? [exam.parentId] : [])],
            category: cat,
            title: exam.name,
          },
          undefined,
          knownTreeNodeIds
        );
      if (!accessible) continue;
      const testCount = tests.filter((t) => t.examId === exam.id && t.isPublished).length;
      map.set(exam.id, {
        id: exam.id,
        title: exam.name,
        category: cat,
        testCount,
        source: 'exam',
      });
    }

    for (const node of upscNodes) {
      if (!node.isPublished) continue;
      if (node.nodeType !== 'exam' && node.nodeType !== 'sub_exam') continue;
      if (node.sectionTag === '__active_recall_node__') continue;
      if (map.has(node.id)) continue;
      const cat = normalizeCategoryTag(node.title);
      const ancestorExamIds = getAncestors(node.id);
      const accessible =
        isAdmin ||
        hasTestAccess(
          livePasses,
          {
            examId: node.id,
            ancestorExamIds,
            category: cat,
            title: node.title,
          },
          undefined,
          knownTreeNodeIds
        );
      if (!accessible) continue;
      const childTests = upscNodes.filter(
        (n) => n.isPublished && n.nodeType === 'test' && n.parentId === node.id
      ).length;
      map.set(node.id, {
        id: node.id,
        title: node.title,
        category: cat,
        testCount: childTests,
        source: 'upsc',
      });
    }

    return Array.from(map.values());
  }, [exams, upscNodes, tests, livePasses, isAdmin, knownTreeNodeIds]);

  const maxDaysRemaining = useMemo(() => {
    if (livePasses.length === 0) return 0;
    const maxExpiry = Math.max(...livePasses.map((p) => toMs(p.expiresAt)));
    return Math.max(1, Math.ceil((maxExpiry - nowMs) / (1000 * 60 * 60 * 24)));
  }, [livePasses, nowMs]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            Purchased Courses
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            All active exam passes, unlocked mock series, and validity details for{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-200">
              {profile?.displayName || 'your account'}
            </span>
            .
          </p>
        </div>

        <motion.button
          type="button"
          whileHover={TACTILE_HOVER}
          whileTap={TACTILE_TAP}
          onClick={onOpenStore}
          className="h-10 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer shrink-0"
        >
          <ShoppingBag className="w-4 h-4" />
          <span>Browse Store</span>
        </motion.button>
      </div>

      {/* Empty State */}
      {livePasses.length === 0 && !isAdmin ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-8 sm:p-12 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#FEF9C3] dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 flex items-center justify-center mx-auto">
            <GraduationCap className="w-7 h-7 text-[#0F172A] dark:text-[#FACC15]" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
              No active course passes yet
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Pick a single-exam pass, a full category pass, or an all-access combo from the Store.
              Every pass you buy stacks cleanly — previously unlocked courses stay active.
            </p>
          </div>
          <motion.button
            type="button"
            whileHover={TACTILE_HOVER}
            whileTap={TACTILE_TAP}
            onClick={onOpenStore}
            className="h-11 px-6 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Open Pass Store</span>
            <ArrowRight className="w-4 h-4" />
          </motion.button>
        </div>
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Active Passes
              </p>
              <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums">
                <RollingNumber value={isAdmin && livePasses.length === 0 ? 1 : livePasses.length} />
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Unlocked Courses
              </p>
              <p className="font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                <RollingNumber value={unlockedExams.length} />
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Longest Validity Left
              </p>
              <p className="font-mono text-2xl font-extrabold text-amber-700 dark:text-[#FACC15] tabular-nums">
                {isAdmin && livePasses.length === 0 ? (
                  'Admin'
                ) : (
                  <>
                    <RollingNumber value={maxDaysRemaining} />{' '}
                    <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                      days
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Active Passes List */}
          {livePasses.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Active Passes
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {livePasses.map((pass, idx) => {
                  const expMs = toMs(pass.expiresAt);
                  const daysLeft = Math.max(
                    1,
                    Math.ceil((expMs - nowMs) / (1000 * 60 * 60 * 24))
                  );
                  const isNewlyUnlocked = justUnlockedPlanId === pass.planId;
                  const scopeText = describeAccessScope(pass.accessScope, examOptions, upscNodes).summary;
                  const expiryDate = new Date(expMs).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  });

                  return (
                    <StaggerGridItem key={pass.id} index={idx}>
                      <div className="relative overflow-hidden rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-white dark:bg-slate-900 p-5 space-y-3.5 shadow-xs">
                        <UnlockSheenOverlay active={isNewlyUnlocked} />

                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <AnimatedPadlock
                                state="unlocking"
                                size={18}
                                className="text-emerald-600 dark:text-emerald-400 shrink-0"
                              />
                              <h3 className="font-display text-base font-bold text-slate-950 dark:text-white truncate">
                                {pass.planTitle}
                              </h3>
                            </div>
                            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              {scopeText}
                            </p>
                          </div>

                          <span className="font-mono text-xs font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                            <RollingNumber value={daysLeft} />d left
                          </span>
                        </div>

                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                            <Calendar className="w-3.5 h-3.5" />
                            Valid till {expiryDate}
                          </span>
                          <div className="flex items-center gap-2.5">
                            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                              <Receipt className="w-3.5 h-3.5" />
                              ₹{pass.amountINR ?? 0} · {pass.paymentId.slice(-8)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setGmailDraft(
                                  buildCourseEnrollmentReceiptEmail({
                                    recipientName: profile?.displayName || 'Student',
                                    recipientEmail: profile?.email || '',
                                    courseTitle: pass.planTitle,
                                    amountINR: pass.amountINR ?? 0,
                                    paymentId: pass.paymentId,
                                    validUntilLabel: expiryDate,
                                    scopeSummary: scopeText,
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                            >
                              <Mail className="w-3 h-3" />
                              <span>Email Receipt</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </StaggerGridItem>
                  );
                })}
              </div>
            </section>
          )}

          {/* Direct Launch into Unlocked Exams */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Unlocked Courses & Exam Series
              </h2>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Click any course to start practicing
              </span>
            </div>

            {unlockedExams.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 p-6 text-sm text-slate-600 dark:text-slate-400">
                Your pass is active. Head to the Exams tab to browse all available tests.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {unlockedExams.map((course, idx) => (
                  <StaggerGridItem key={course.id} index={idx}>
                    <motion.button
                      type="button"
                      whileHover={TACTILE_HOVER}
                      whileTap={TACTILE_TAP}
                      onClick={() => {
                        if (course.source === 'upsc' && onOpenUpscExam) {
                          onOpenUpscExam(course.id);
                        } else {
                          onOpenExam(course.id);
                        }
                      }}
                      className="relative overflow-hidden w-full text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-amber-400 dark:hover:border-[#FACC15] p-5 space-y-3 transition-colors shadow-xs cursor-pointer group"
                    >
                      <UnlockSheenOverlay active={Boolean(justUnlockedPlanId)} />

                      <div className="flex items-start justify-between gap-2">
                        <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 inline-flex items-center justify-center shrink-0">
                          <BookOpen className="w-4 h-4" />
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Unlocked
                        </span>
                      </div>

                      <div className="space-y-1">
                        <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors line-clamp-2">
                          {course.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {course.category}
                          {course.testCount > 0 ? ` · ${course.testCount} tests` : ''}
                        </p>
                      </div>

                      <div className="pt-2 flex items-center gap-1 text-xs font-bold text-slate-900 dark:text-slate-200 group-hover:text-amber-700 dark:group-hover:text-[#FACC15]">
                        <span>Open Course</span>
                        <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                      </div>
                    </motion.button>
                  </StaggerGridItem>
                ))}
              </div>
            )}
          </section>

          {/* Past / Expired Passes */}
          {expiredPasses.length > 0 && (
            <section className="space-y-3 pt-2">
              <h2 className="font-display text-base font-bold text-slate-700 dark:text-slate-300">
                Past Passes
              </h2>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                {expiredPasses.map((pass) => (
                  <div
                    key={pass.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-800 dark:text-slate-200">
                        {pass.planTitle}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {describeAccessScope(pass.accessScope, examOptions, upscNodes).summary}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>₹{pass.amountINR}</span>
                      <span>·</span>
                      <span>Expired</span>
                      <button
                        type="button"
                        onClick={onOpenStore}
                        className="font-sans font-bold text-amber-700 dark:text-[#FACC15] hover:underline cursor-pointer inline-flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        Renew
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <GmailConfirmModal
        isOpen={Boolean(gmailDraft)}
        draft={gmailDraft}
        heading="Email Course Enrollment Receipt via Gmail"
        onClose={() => setGmailDraft(null)}
      />
    </div>
  );
}

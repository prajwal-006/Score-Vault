import { ArrowRight, CalendarClock, ClipboardCheck, Radio } from 'lucide-react';
import type { SiteSettings } from '../types/platform';

interface FreeOfferingsSectionProps {
  siteSettings: SiteSettings;
  onStartFreeSample: () => void;
  onStartMonthlyMock: () => void;
}

function formatWindowDate(raw?: string): string {
  if (!raw) return 'Scheduled Monthly';
  const dt = new Date(raw);
  if (!Number.isFinite(dt.getTime())) return raw;
  return dt.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Clean, zero-blurb Free Mock Tests section (inside the platform after Explore Exams).
 * Displays Free Sample Mock Test & Monthly Free All-India Mock Test with crisp labels only.
 */
export function FreeOfferingsSection({
  siteSettings,
  onStartFreeSample,
  onStartMonthlyMock,
}: FreeOfferingsSectionProps) {
  const showSample = siteSettings.freeSampleEnabled !== false;
  const showMonthly = siteSettings.monthlyFreeMockEnabled !== false;

  if (!showSample && !showMonthly) return null;

  const sampleTitle = siteSettings.freeSampleTitle?.trim() || 'Free Sample Mock Test';
  const monthlyStatus = siteSettings.monthlyFreeMockStatus || 'scheduled';
  const monthlyTitle =
    siteSettings.monthlyFreeMockTitle?.trim() || 'Monthly Free All-India Mock Test';
  const monthlyExamName =
    siteSettings.monthlyFreeMockExamName?.trim() || 'SBI & IBPS Banking Prelims';

  const openLabel = formatWindowDate(siteSettings.monthlyFreeMockOpenAt);
  const closeLabel = formatWindowDate(siteSettings.monthlyFreeMockCloseAt);

  return (
    <section aria-labelledby="free-offerings-heading" className="w-full space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2
          id="free-offerings-heading"
          className="font-display text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white"
        >
          Free Mock Tests
        </h2>
        <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
          ₹0 Free
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {showSample && (
          <article className="rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/70 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-6 transition-all hover:shadow-md">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <span className="font-mono text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                  ₹0 Free
                </span>
              </div>

              <h3 className="font-display text-lg font-extrabold text-slate-950 dark:text-white leading-snug">
                {sampleTitle}
              </h3>
            </div>

            <button
              type="button"
              onClick={onStartFreeSample}
              className="w-full h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>Start Free Sample</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </article>
        )}

        {showMonthly && (
          <article className="rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-amber-500/70 bg-gradient-to-b from-[#FFFDF5] to-white dark:from-slate-900 dark:to-slate-950 p-6 flex flex-col justify-between gap-6 transition-all hover:shadow-md">
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-[#FACC15]">
                  <Radio
                    className={`w-4 h-4 shrink-0 ${
                      monthlyStatus === 'live' ? 'text-rose-600 dark:text-rose-400' : ''
                    }`}
                  />
                  <span>
                    {monthlyStatus === 'live'
                      ? 'Live Now'
                      : monthlyStatus === 'archived'
                      ? 'Archive'
                      : 'Monthly'}
                  </span>
                </div>
                <span className="font-mono text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                  ₹0 Free
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-lg font-extrabold text-slate-950 dark:text-white leading-snug">
                  {monthlyTitle}
                </h3>
                <p className="text-xs font-semibold text-amber-700 dark:text-[#FACC15]">
                  {monthlyExamName}
                </p>
              </div>

              <div className="flex items-center gap-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">
                <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {openLabel} — {closeLabel}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onStartMonthlyMock}
              className="w-full h-11 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>
                {monthlyStatus === 'live'
                  ? 'Attempt Live Mock'
                  : monthlyStatus === 'archived'
                  ? 'Open Archived Mock'
                  : 'Open Monthly Mock'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </article>
        )}
      </div>
    </section>
  );
}

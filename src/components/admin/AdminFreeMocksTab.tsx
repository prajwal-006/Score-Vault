import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileCheck2,
  Radio,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../data/seedPlatform';
import { saveSiteSettings } from '../../lib/platformService';
import type { MockTest, SiteSettings, UpscTreeNode } from '../../types/platform';

interface AdminFreeMocksTabProps {
  siteSettings: SiteSettings;
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function AdminFreeMocksTab({
  siteSettings,
  tests,
  upscNodes,
  onNotify,
}: AdminFreeMocksTabProps) {
  const buildState = (s: SiteSettings) => ({
    freeSampleEnabled: s.freeSampleEnabled !== false,
    freeSampleTestId: s.freeSampleTestId || '',
    freeSampleTitle:
      s.freeSampleTitle ||
      DEFAULT_SITE_SETTINGS.freeSampleTitle ||
      'Free Sample Mock Test (Full-Length)',
    freeSampleSubtitle:
      s.freeSampleSubtitle ||
      DEFAULT_SITE_SETTINGS.freeSampleSubtitle ||
      '1 permanent full-length free sample mock test per exam category to evaluate interface, timer, solutions, and analytics.',
    monthlyFreeMockEnabled: s.monthlyFreeMockEnabled !== false,
    monthlyFreeMockStatus: (s.monthlyFreeMockStatus ||
      DEFAULT_SITE_SETTINGS.monthlyFreeMockStatus ||
      'scheduled') as 'scheduled' | 'live' | 'archived',
    monthlyFreeMockTestId: s.monthlyFreeMockTestId || '',
    monthlyFreeMockExamName:
      s.monthlyFreeMockExamName ||
      DEFAULT_SITE_SETTINGS.monthlyFreeMockExamName ||
      'Banking Prelims (SBI & IBPS)',
    monthlyFreeMockTitle:
      s.monthlyFreeMockTitle ||
      DEFAULT_SITE_SETTINGS.monthlyFreeMockTitle ||
      'Monthly Free All-India Live Mock Test',
    monthlyFreeMockOpenAt: s.monthlyFreeMockOpenAt || '',
    monthlyFreeMockCloseAt: s.monthlyFreeMockCloseAt || '',
    monthlyFreeMockResultsVisible: s.monthlyFreeMockResultsVisible !== false,
  });

  const [form, setForm] = useState(() => buildState(siteSettings));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(buildState(siteSettings));
  }, [siteSettings]);

  const examTreeTestOptions = useMemo(() => {
    const byId = new Map(upscNodes.map((n) => [n.id, n]));
    const buildPath = (node: UpscTreeNode): string => {
      const parts: string[] = [];
      let cursor = byId.get(node.parentId);
      let guard = 0;
      while (cursor && cursor.nodeType !== 'board' && guard < 4) {
        parts.unshift(cursor.shortCode || cursor.title);
        cursor = byId.get(cursor.parentId);
        guard += 1;
      }
      return parts.join(' → ');
    };

    return upscNodes
      .filter((n) => n.nodeType === 'test')
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
      .map((node) => {
        const prefix = buildPath(node);
        const qCount = node.questions?.length ?? 0;
        const duration = node.durationMinutes ?? 60;
        return {
          id: node.id,
          label: `${prefix ? `${prefix} → ` : ''}${node.title} (${qCount} Qs · ${duration}m)`,
        };
      });
  }, [upscNodes]);

  const handleSave = async (overrideStatus?: 'scheduled' | 'live' | 'archived') => {
    setSaving(true);
    const nextStatus = overrideStatus || form.monthlyFreeMockStatus;
    try {
      await saveSiteSettings({
        ...siteSettings,
        dailyQuizEnabled: false,
        freeSampleEnabled: form.freeSampleEnabled,
        freeSampleTestId: form.freeSampleTestId,
        freeSampleTitle: form.freeSampleTitle.trim() || 'Free Sample Mock Test (Full-Length)',
        freeSampleSubtitle: form.freeSampleSubtitle.trim().slice(0, 240),
        monthlyFreeMockEnabled: form.monthlyFreeMockEnabled,
        monthlyFreeMockStatus: nextStatus,
        monthlyFreeMockTestId: form.monthlyFreeMockTestId,
        monthlyFreeMockExamName: form.monthlyFreeMockExamName.trim() || 'Banking Prelims (SBI & IBPS)',
        monthlyFreeMockTitle:
          form.monthlyFreeMockTitle.trim() || 'Monthly Free All-India Live Mock Test',
        monthlyFreeMockOpenAt: form.monthlyFreeMockOpenAt.trim(),
        monthlyFreeMockCloseAt: form.monthlyFreeMockCloseAt.trim(),
        monthlyFreeMockResultsVisible: form.monthlyFreeMockResultsVisible,
      });
      if (overrideStatus) {
        setForm((prev) => ({ ...prev, monthlyFreeMockStatus: overrideStatus }));
      }
      onNotify(
        overrideStatus
          ? `Monthly Free Mock status updated to ${overrideStatus.toUpperCase()}!`
          : 'Free Sample & Monthly All-India Live Mock schedule saved live!'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not save Free Mock schedule.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const renderToggle = (checked: boolean, label: string, onToggle: () => void) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked ? 'bg-[#0F172A] dark:bg-[#FACC15]' : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
          checked
            ? 'translate-x-6 bg-[#FACC15] dark:bg-[#0F172A]'
            : 'translate-x-1 bg-white'
        }`}
      />
    </button>
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Free Mock Test Scheduler
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Manage the permanent Free Sample Mock Test and schedule the Monthly Free All-India Live
            Mock Test.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          Educational Only · No Daily 10-Min Tests
        </div>
      </div>

      {/* 1. Permanent Free Sample Mock Test */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <FileCheck2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                1. Permanent Free Sample Mock Test
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Lets new learners evaluate the exam interface, timer, solutions, and analytics
                before purchasing any course.
              </p>
            </div>
          </div>
          {renderToggle(form.freeSampleEnabled, 'Show Permanent Free Sample Mock', () =>
            setForm((f) => ({ ...f, freeSampleEnabled: !f.freeSampleEnabled }))
          )}
        </div>

        <div
          className={`space-y-4 transition-opacity ${
            form.freeSampleEnabled ? 'opacity-100' : 'opacity-50 pointer-events-none'
          }`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Card Title
              </label>
              <input
                type="text"
                maxLength={120}
                value={form.freeSampleTitle}
                onChange={(e) => setForm({ ...form, freeSampleTitle: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Linked Sample Test Paper
              </label>
              <select
                value={form.freeSampleTestId}
                onChange={(e) => setForm({ ...form, freeSampleTestId: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              >
                <option value="">Auto-pick First Published Free Sample Test</option>
                {examTreeTestOptions.length > 0 && (
                  <optgroup label="Exam Tree Tests">
                    {examTreeTestOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {tests.length > 0 && (
                  <optgroup label="Saved Mock Tests">
                    {tests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.questionCount} Qs)
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Short Description
            </label>
            <input
              type="text"
              maxLength={240}
              value={form.freeSampleSubtitle}
              onChange={(e) => setForm({ ...form, freeSampleSubtitle: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>
        </div>
      </section>

      {/* 2. Monthly Free All-India Live Mock Test */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <Radio className="w-5 h-5 text-amber-600 dark:text-[#FACC15] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                2. Monthly Free All-India Live Mock Test
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                1 scheduled free All-India mock per month with educational rank/percentile analytics
                and detailed solutions (strictly no cash prizes or lucky draws).
              </p>
            </div>
          </div>
          {renderToggle(form.monthlyFreeMockEnabled, 'Enable Monthly Free All-India Live Mock', () =>
            setForm((f) => ({ ...f, monthlyFreeMockEnabled: !f.monthlyFreeMockEnabled }))
          )}
        </div>

        {/* One-Click Status Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">
            Live Status:
          </span>
          {(
            [
              {
                id: 'scheduled',
                label: 'Scheduled',
                icon: CalendarClock,
                activeCls: 'bg-sky-600 text-white border-sky-600',
              },
              {
                id: 'live',
                label: 'Live Now',
                icon: CheckCircle2,
                activeCls: 'bg-emerald-600 text-white border-emerald-600',
              },
              {
                id: 'archived',
                label: 'Archived',
                icon: Archive,
                activeCls: 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900',
              },
            ] as const
          ).map((st) => {
            const Icon = st.icon;
            const active = form.monthlyFreeMockStatus === st.id;
            return (
              <button
                key={st.id}
                type="button"
                disabled={saving}
                onClick={() => void handleSave(st.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? st.activeCls
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {st.label}
              </button>
            );
          })}
        </div>

        <div
          className={`space-y-4 transition-opacity ${
            form.monthlyFreeMockEnabled ? 'opacity-100' : 'opacity-50 pointer-events-none'
          }`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Exam Category / Target Name
              </label>
              <input
                type="text"
                maxLength={100}
                value={form.monthlyFreeMockExamName}
                onChange={(e) => setForm({ ...form, monthlyFreeMockExamName: e.target.value })}
                placeholder="e.g. Banking Prelims (SBI & IBPS)"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Monthly Live Mock Heading
              </label>
              <input
                type="text"
                maxLength={140}
                value={form.monthlyFreeMockTitle}
                onChange={(e) => setForm({ ...form, monthlyFreeMockTitle: e.target.value })}
                placeholder="Monthly Free All-India Live Mock Test"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Linked Monthly Live Mock Paper
            </label>
            <select
              value={form.monthlyFreeMockTestId}
              onChange={(e) => setForm({ ...form, monthlyFreeMockTestId: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            >
              <option value="">Auto-pick Latest Published Mock Test</option>
              {examTreeTestOptions.length > 0 && (
                <optgroup label="Exam Tree Tests">
                  {examTreeTestOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {tests.length > 0 && (
                <optgroup label="Saved Mock Tests">
                  {tests.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({t.questionCount} Qs)
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Window Opens (Date &amp; Time)
              </label>
              <input
                type="datetime-local"
                value={form.monthlyFreeMockOpenAt}
                onChange={(e) => setForm({ ...form, monthlyFreeMockOpenAt: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Window Closes (Date &amp; Time)
              </label>
              <input
                type="datetime-local"
                value={form.monthlyFreeMockCloseAt}
                onChange={(e) => setForm({ ...form, monthlyFreeMockCloseAt: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="flex items-start gap-2.5">
              <Eye className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Result &amp; Solution Visibility
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Show All-India educational rank/percentile analysis and step-by-step solutions
                  immediately after test submission.
                </p>
              </div>
            </div>
            {renderToggle(
              form.monthlyFreeMockResultsVisible,
              'Show Monthly Mock Results & Solutions',
              () =>
                setForm((f) => ({
                  ...f,
                  monthlyFreeMockResultsVisible: !f.monthlyFreeMockResultsVisible,
                }))
            )}
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-xl shadow-sm transition-colors cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving Schedule...' : 'Save Free Mock Schedule'}
        </button>
      </div>
    </div>
  );
}

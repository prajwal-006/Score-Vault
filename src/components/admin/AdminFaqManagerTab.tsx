import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_CHATBOT_FAQS } from '../../data/seedPlatform';
import { saveSiteSettings } from '../../lib/platformService';
import type { ChatbotFaqItem, SiteSettings } from '../../types/platform';
import { DoubleConfirmModal, useDoubleConfirm } from './DoubleConfirmModal';

interface AdminFaqManagerTabProps {
  siteSettings: SiteSettings;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function AdminFaqManagerTab({ siteSettings, onNotify }: AdminFaqManagerTabProps) {
  const initialFaqs =
    siteSettings.chatbotFaqs && siteSettings.chatbotFaqs.length > 0
      ? siteSettings.chatbotFaqs
      : DEFAULT_CHATBOT_FAQS;

  const [faqs, setFaqs] = useState<ChatbotFaqItem[]>(initialFaqs);
  const [saving, setSaving] = useState(false);
  const { doubleConfirmRequest, requestDoubleConfirm, closeDoubleConfirm } = useDoubleConfirm();

  // Add new FAQ state
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newKeywords, setNewKeywords] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editAnswer, setEditAnswer] = useState('');
  const [editKeywords, setEditKeywords] = useState('');

  useEffect(() => {
    if (siteSettings.chatbotFaqs && siteSettings.chatbotFaqs.length > 0) {
      setFaqs(siteSettings.chatbotFaqs);
    }
  }, [siteSettings.chatbotFaqs]);

  const persistFaqs = async (nextList: ChatbotFaqItem[], successMsg: string) => {
    setSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        chatbotFaqs: nextList,
      });
      setFaqs(nextList);
      onNotify(successMsg);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save FAQs.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = newQuestion.trim();
    const a = newAnswer.trim();
    if (q.length < 4 || a.length < 6) {
      onNotify('Enter a clear question and answer before adding.', 'error');
      return;
    }
    const kw = newKeywords
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 10);

    const item: ChatbotFaqItem = {
      id: `faq_${Date.now().toString(36)}`,
      question: q.slice(0, 180),
      answer: a.slice(0, 1000),
      keywords: kw,
      isActive: true,
    };

    await persistFaqs([...faqs, item], 'FAQ added to Left Slide-Bar Drawer live!');
    setNewQuestion('');
    setNewAnswer('');
    setNewKeywords('');
  };

  const startEdit = (item: ChatbotFaqItem) => {
    setEditingId(item.id);
    setEditQuestion(item.question);
    setEditAnswer(item.answer);
    setEditKeywords((item.keywords || []).join(', '));
  };

  const handleSaveEdit = async (id: string) => {
    const q = editQuestion.trim();
    const a = editAnswer.trim();
    if (q.length < 4 || a.length < 6) {
      onNotify('Question and answer cannot be empty.', 'error');
      return;
    }
    const kw = editKeywords
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 10);

    const updated = faqs.map((item) =>
      item.id === id
        ? { ...item, question: q.slice(0, 180), answer: a.slice(0, 1000), keywords: kw }
        : item
    );
    await persistFaqs(updated, 'FAQ updated live!');
    setEditingId(null);
  };

  const handleToggleActive = async (id: string) => {
    const updated = faqs.map((item) =>
      item.id === id ? { ...item, isActive: !item.isActive } : item
    );
    await persistFaqs(updated, 'FAQ visibility updated.');
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= faqs.length) return;
    const copy = [...faqs];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    await persistFaqs(copy, 'FAQ display order updated.');
  };

  const handleDelete = async (id: string) => {
    const updated = faqs.filter((item) => item.id !== id);
    await persistFaqs(updated, 'FAQ removed from sidebar.');
  };

  const handleRestoreDefaults = async () => {
    await persistFaqs(DEFAULT_CHATBOT_FAQS, 'Restored official Score Vault default FAQs.');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Left Slide-Bar FAQ Manager
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Add, edit, reorder, hide, or remove the Q&amp;As shown in the left-side FAQs drawer and
            FAQ page.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleRestoreDefaults()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore Default FAQs
        </button>
      </div>

      {/* Add FAQ Form */}
      <form
        onSubmit={(e) => void handleAddFaq(e)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Add New FAQ</h3>
        </div>

        <div className="grid grid-cols-1 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Question
            </label>
            <input
              type="text"
              required
              maxLength={180}
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder="e.g., How do I access the Free Sample Mock Test?"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Answer
            </label>
            <textarea
              rows={2}
              required
              maxLength={1000}
              value={newAnswer}
              onChange={(e) => setNewAnswer(e.target.value)}
              placeholder="Clear, concise, policy-compliant answer for students..."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Search Keywords (comma-separated, optional)
              </label>
              <input
                type="text"
                maxLength={180}
                value={newKeywords}
                onChange={(e) => setNewKeywords(e.target.value)}
                placeholder="free, sample, sbi clerk, refund, razorpay"
                className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-bold hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              Add &amp; Publish FAQ
            </button>
          </div>
        </div>
      </form>

      {/* Existing FAQ List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <BookOpenCheck className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
            Published FAQs ({faqs.filter((f) => f.isActive).length} active / {faqs.length} total)
          </p>
        </div>

        {faqs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No FAQs configured yet. Add one above or click &ldquo;Restore Default FAQs&rdquo;.
          </div>
        ) : (
          faqs.map((item, idx) => {
            const isEditing = editingId === item.id;
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 transition-colors ${
                  item.isActive
                    ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200/70 dark:border-slate-800/60 opacity-70'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <input
                      type="text"
                      maxLength={180}
                      value={editQuestion}
                      onChange={(e) => setEditQuestion(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-semibold bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={editAnswer}
                      onChange={(e) => setEditAnswer(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <input
                      type="text"
                      maxLength={180}
                      value={editKeywords}
                      onChange={(e) => setEditKeywords(e.target.value)}
                      placeholder="Keywords (comma-separated)"
                      className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveEdit(item.id)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#FACC15] text-[#0F172A] text-xs font-bold hover:bg-[#EAB308] cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save FAQ
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-400">
                          #{idx + 1}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {item.question}
                        </h4>
                        {!item.isActive && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            Hidden
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.answer}
                      </p>
                      {item.keywords && item.keywords.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {item.keywords.map((kw) => (
                            <span
                              key={kw}
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0 || saving}
                        onClick={() => void handleMove(idx, -1)}
                        aria-label="Move up"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === faqs.length - 1 || saving}
                        onClick={() => void handleMove(idx, 1)}
                        aria-label="Move down"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleToggleActive(item.id)}
                        aria-label={item.isActive ? 'Hide FAQ' : 'Show FAQ'}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {item.isActive ? (
                          <Eye className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => startEdit(item)}
                        aria-label="Edit FAQ"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          requestDoubleConfirm({
                            title: item.question.slice(0, 48),
                            message: `This will permanently remove the FAQ "${item.question}" from the sidebar and FAQ page.`,
                            confirmLabel: 'Yes, Delete FAQ (2/2)',
                            onConfirm: () => handleDelete(item.id),
                          })
                        }
                        aria-label="Delete FAQ"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <DoubleConfirmModal request={doubleConfirmRequest} onClose={closeDoubleConfirm} />
    </div>
  );
}

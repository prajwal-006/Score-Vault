import React, { useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  Grid3X3,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Puzzle,
  Shuffle,
  Sparkles,
  TextCursorInput,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ACTIVE_RECALL_EXAMS } from '../../data/seedActiveRecall';
import {
  deleteActiveRecallGame,
  generateActiveRecallGameWithBot,
  parseActiveRecallPayload,
  saveActiveRecallGame,
  seedStarterActiveRecallGames,
} from '../../lib/activeRecallService';
import type {
  ActiveRecallDifficulty,
  ActiveRecallGame,
  ActiveRecallGameType,
  UpscTreeNode,
} from '../../types/platform';

interface AdminActiveRecallTabProps {
  games: ActiveRecallGame[];
  upscNodes: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const GAME_TYPE_OPTIONS: Array<{
  value: ActiveRecallGameType;
  label: string;
  icon: typeof Grid3X3;
  desc: string;
}> = [
  { value: 'crossword', label: 'Crossword', icon: Grid3X3, desc: 'Intersecting grid with clues & hints' },
  { value: 'puzzle', label: 'Logic / Sequence Puzzle', icon: Puzzle, desc: 'Chronology & ordering drills' },
  { value: 'match_pairs', label: 'Match the Pairs', icon: Shuffle, desc: 'Term-to-fact grid matching' },
  { value: 'flashcards', label: 'Flashcard Deck', icon: Layers, desc: 'Flip cards with mnemonics' },
  { value: 'cloze', label: 'Cloze Recall', icon: TextCursorInput, desc: 'Fill-in-the-blank retrieval' },
];

const QUICK_BOT_PRESETS = [
  {
    label: 'UPSC Polity Crossword',
    examId: 'upsc',
    examTitle: 'UPSC CSE',
    subject: 'Polity & Constitution',
    gameType: 'crossword' as ActiveRecallGameType,
    difficulty: 'moderate' as ActiveRecallDifficulty,
    itemCount: 9,
    customRequirement:
      'Focus on Parliamentary Committees, Writs, Constitutional Schedules, and Fundamental Rights.',
  },
  {
    label: 'UPSC Modern History Timeline Puzzle',
    examId: 'upsc',
    examTitle: 'UPSC CSE',
    subject: 'Modern History',
    gameType: 'puzzle' as ActiveRecallGameType,
    difficulty: 'advanced' as ActiveRecallDifficulty,
    itemCount: 6,
    customRequirement:
      'Chronological sequence of Gandhian movements and Constitutional Acts from 1917 to 1946.',
  },
  {
    label: 'Banking RBI Policy Match Pairs',
    examId: 'banking',
    examTitle: 'Banking (IBPS / SBI / RBI)',
    subject: 'Banking Awareness',
    gameType: 'match_pairs' as ActiveRecallGameType,
    difficulty: 'moderate' as ActiveRecallDifficulty,
    itemCount: 6,
    customRequirement:
      'Match RBI Monetary Policy tools, BASEL norms, and Priority Sector Lending targets.',
  },
  {
    label: 'SSC CGL Idioms & Science Flashcards',
    examId: 'ssc',
    examTitle: 'SSC (CGL / CHSL)',
    subject: 'General Science & Physics',
    gameType: 'flashcards' as ActiveRecallGameType,
    difficulty: 'foundation' as ActiveRecallDifficulty,
    itemCount: 8,
    customRequirement:
      'SI units, laws of optics/motion, and common SSC memory traps with crisp mnemonics.',
  },
];

export const AdminActiveRecallTab: React.FC<AdminActiveRecallTabProps> = ({
  games,
  upscNodes,
  onNotify,
}) => {
  const examChoices = useMemo(() => {
    const map = new Map<string, string>();
    ACTIVE_RECALL_EXAMS.forEach((e) => map.set(e.examId, e.examTitle));
    upscNodes
      .filter((n) => n.nodeType === 'exam')
      .forEach((n) => {
        if (!map.has(n.id)) map.set(n.id, n.title);
      });
    games.forEach((g) => {
      if (g.examId && !map.has(g.examId)) map.set(g.examId, g.examTitle || g.examId.toUpperCase());
    });
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [upscNodes, games]);

  // Bot studio state
  const [botExamId, setBotExamId] = useState('upsc');
  const [botCustomExamId, setBotCustomExamId] = useState('');
  const [botCustomExamTitle, setBotCustomExamTitle] = useState('');
  const [botSubject, setBotSubject] = useState('Polity & Governance');
  const [botGameType, setBotGameType] = useState<ActiveRecallGameType>('crossword');
  const [botDifficulty, setBotDifficulty] = useState<ActiveRecallDifficulty>('moderate');
  const [botItemCount, setBotItemCount] = useState(8);
  const [botRequirement, setBotRequirement] = useState('');
  const [generating, setGenerating] = useState(false);

  // Draft / Editor modal state
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [draftExamId, setDraftExamId] = useState('upsc');
  const [draftExamTitle, setDraftExamTitle] = useState('UPSC CSE');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftType, setDraftType] = useState<ActiveRecallGameType>('crossword');
  const [draftDifficulty, setDraftDifficulty] = useState<ActiveRecallDifficulty>('moderate');
  const [draftMinutes, setDraftMinutes] = useState(5);
  const [draftSortOrder, setDraftSortOrder] = useState(1);
  const [draftPublished, setDraftPublished] = useState(true);
  const [draftCreatedByBot, setDraftCreatedByBot] = useState(false);
  const [draftBotPrompt, setDraftBotPrompt] = useState('');
  const [draftPayloadJson, setDraftPayloadJson] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [filterExam, setFilterExam] = useState<string>('all');
  const [filterType, setFilterType] = useState<ActiveRecallGameType | 'all'>('all');

  const resolvedBotExam = useMemo(() => {
    if (botExamId === '__custom__') {
      const cleanId =
        botCustomExamId
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '_') || 'custom_exam';
      return {
        id: cleanId,
        title: botCustomExamTitle.trim() || cleanId.toUpperCase(),
      };
    }
    const found = examChoices.find((e) => e.id === botExamId);
    return found || { id: botExamId, title: botExamId.toUpperCase() };
  }, [botExamId, botCustomExamId, botCustomExamTitle, examChoices]);

  const handleGenerateWithBot = async () => {
    if (!botSubject.trim()) {
      onNotify('Enter a subject or topic for the Active Recall Bot.', 'error');
      return;
    }
    setGenerating(true);
    try {
      const draft = await generateActiveRecallGameWithBot({
        examId: resolvedBotExam.id,
        examTitle: resolvedBotExam.title,
        subject: botSubject.trim(),
        gameType: botGameType,
        difficulty: botDifficulty,
        itemCount: botItemCount,
        customRequirement: botRequirement.trim(),
      });
      setEditingGameId(`ar_bot_${Date.now()}`);
      setDraftExamId(draft.examId);
      setDraftExamTitle(draft.examTitle);
      setDraftSubject(draft.subject);
      setDraftTitle(draft.title);
      setDraftDesc(draft.description);
      setDraftType(draft.gameType);
      setDraftDifficulty(draft.difficulty);
      setDraftMinutes(draft.estimatedMinutes);
      setDraftSortOrder(games.length + 1);
      setDraftPublished(true);
      setDraftCreatedByBot(true);
      setDraftBotPrompt(draft.botPrompt);
      setDraftPayloadJson(JSON.stringify(JSON.parse(draft.payloadJson), null, 2));
      setEditorOpen(true);
      onNotify('Active Bot generated your interactive game! Review and click Save & Publish.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Active Bot failed to generate game.',
        'error'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleOpenEditGame = (game: ActiveRecallGame) => {
    setEditingGameId(game.id);
    setDraftExamId(game.examId);
    setDraftExamTitle(game.examTitle);
    setDraftSubject(game.subject);
    setDraftTitle(game.title);
    setDraftDesc(game.description);
    setDraftType(game.gameType);
    setDraftDifficulty(game.difficulty);
    setDraftMinutes(game.estimatedMinutes);
    setDraftSortOrder(game.sortOrder);
    setDraftPublished(game.isPublished);
    setDraftCreatedByBot(Boolean(game.createdByBot));
    setDraftBotPrompt(game.botPrompt || '');
    try {
      setDraftPayloadJson(JSON.stringify(JSON.parse(game.payloadJson), null, 2));
    } catch {
      setDraftPayloadJson(game.payloadJson);
    }
    setEditorOpen(true);
  };

  const handleOpenNewManual = () => {
    setEditingGameId(`ar_manual_${Date.now()}`);
    setDraftExamId('upsc');
    setDraftExamTitle('UPSC CSE');
    setDraftSubject('Polity');
    setDraftTitle('New Active Recall Flashcards');
    setDraftDesc('Quick recall drill curated by admin.');
    setDraftType('flashcards');
    setDraftDifficulty('moderate');
    setDraftMinutes(4);
    setDraftSortOrder(games.length + 1);
    setDraftPublished(true);
    setDraftCreatedByBot(false);
    setDraftBotPrompt('');
    setDraftPayloadJson(
      JSON.stringify(
        {
          kind: 'flashcards',
          cards: [
            {
              id: 'fc_1',
              front: 'Which Article empowers the President to promulgate Ordinances?',
              back: 'Article 123 (Governor has equivalent power under Article 213).',
              mnemonic: '1-2-3 = President; flip first two digits 2-1-3 = Governor.',
              tag: 'Polity',
            },
          ],
        },
        null,
        2
      )
    );
    setEditorOpen(true);
  };

  const handleSaveGame = async () => {
    if (!draftTitle.trim() || !draftExamId.trim()) {
      onNotify('Exam ID and Title are required.', 'error');
      return;
    }
    let compactJson = draftPayloadJson.trim();
    try {
      const parsed = JSON.parse(compactJson);
      if (!parsed || typeof parsed !== 'object' || !parsed.kind) {
        onNotify('Payload JSON must be a valid Active Recall object with a "kind" field.', 'error');
        return;
      }
      compactJson = JSON.stringify(parsed);
    } catch {
      onNotify('Payload JSON has a syntax error. Fix JSON formatting before saving.', 'error');
      return;
    }

    setSaving(true);
    try {
      await saveActiveRecallGame({
        id: editingGameId || `ar_${Date.now()}`,
        examId: draftExamId.trim().toLowerCase(),
        examTitle: draftExamTitle.trim() || draftExamId.trim().toUpperCase(),
        subject: draftSubject.trim() || 'General',
        title: draftTitle.trim(),
        description: draftDesc.trim(),
        gameType: draftType,
        difficulty: draftDifficulty,
        estimatedMinutes: draftMinutes,
        isPublished: draftPublished,
        sortOrder: draftSortOrder,
        createdByBot: draftCreatedByBot,
        botPrompt: draftBotPrompt,
        payloadJson: compactJson,
      });
      setEditorOpen(false);
      onNotify(
        draftPublished
          ? `Published "${draftTitle.trim()}" to ${draftExamTitle}!`
          : `Saved "${draftTitle.trim()}" as draft.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save game.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublished = async (game: ActiveRecallGame) => {
    try {
      await saveActiveRecallGame({
        ...game,
        isPublished: !game.isPublished,
      });
      onNotify(
        !game.isPublished
          ? `"${game.title}" is now visible to students.`
          : `"${game.title}" moved to draft.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    }
  };

  const handleDeleteGame = async (game: ActiveRecallGame) => {
    try {
      await deleteActiveRecallGame(game.id);
      onNotify(`Deleted "${game.title}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete game.', 'error');
    }
  };

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const count = await seedStarterActiveRecallGames();
      onNotify(`Published ${count} curated Active Recall games across UPSC, Banking, SSC & State PSC!`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not seed starter games.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const filteredGames = useMemo(() => {
    return games.filter((g) => {
      if (filterExam !== 'all' && g.examId !== filterExam) return false;
      if (filterType !== 'all' && g.gameType !== filterType) return false;
      return true;
    });
  }, [games, filterExam, filterType]);

  return (
    <div className="space-y-7">
      {/* ACTIVE BOT STUDIO CARD */}
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 sm:p-8 space-y-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FACC15]">
              <Bot className="w-4 h-4" />
              Active Recall AI Bot
            </div>
            <h2 className="font-display text-2xl font-extrabold">
              Generate Interactive Learning Games on Demand
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Describe any exam, subject, and requirement — the bot builds Crosswords with intersecting grids, Chronology Puzzles, Match Pairs, Flashcards, or Cloze drills ready to publish.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedStarters()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white border border-white/15 cursor-pointer disabled:opacity-50"
            >
              {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />}
              Seed Starter Games
            </button>
            <button
              type="button"
              onClick={handleOpenNewManual}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white border border-white/15 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Manually
            </button>
          </div>
        </div>

        {/* One-Click Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold text-slate-400 mr-1">Quick Presets:</span>
          {QUICK_BOT_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setBotExamId(preset.examId);
                setBotSubject(preset.subject);
                setBotGameType(preset.gameType);
                setBotDifficulty(preset.difficulty);
                setBotItemCount(preset.itemCount);
                setBotRequirement(preset.customRequirement);
              }}
              className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-[#FACC15] hover:text-[#0F172A] text-xs font-semibold text-slate-200 border border-white/10 transition-colors cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Bot Builder Form */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1.5">
            <span className="block text-[11px] font-bold text-slate-300 uppercase">Target Exam</span>
            <select
              value={botExamId}
              onChange={(e) => setBotExamId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-[#FACC15]"
            >
              {examChoices.map((ex) => (
                <option key={ex.id} value={ex.id} className="bg-[#0F172A] text-white">
                  {ex.title}
                </option>
              ))}
              <option value="__custom__" className="bg-[#0F172A] text-[#FACC15]">
                + Add / Custom Exam...
              </option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="block text-[11px] font-bold text-slate-300 uppercase">Game Format</span>
            <select
              value={botGameType}
              onChange={(e) => setBotGameType(e.target.value as ActiveRecallGameType)}
              className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-[#FACC15]"
            >
              {GAME_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[#0F172A] text-white">
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="block text-[11px] font-bold text-slate-300 uppercase">Difficulty</span>
            <select
              value={botDifficulty}
              onChange={(e) => setBotDifficulty(e.target.value as ActiveRecallDifficulty)}
              className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-[#FACC15]"
            >
              <option value="foundation" className="bg-[#0F172A] text-white">Foundation</option>
              <option value="moderate" className="bg-[#0F172A] text-white">Moderate</option>
              <option value="advanced" className="bg-[#0F172A] text-white">Advanced</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="block text-[11px] font-bold text-slate-300 uppercase">Items / Clues</span>
            <input
              type="number"
              min={4}
              max={12}
              value={botItemCount}
              onChange={(e) => setBotItemCount(Math.max(4, Math.min(12, Number(e.target.value) || 6)))}
              className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-[#FACC15]"
            />
          </label>
        </div>

        {botExamId === '__custom__' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-[#FACC15] uppercase">New Exam Slug (e.g. defence)</span>
              <input
                type="text"
                value={botCustomExamId}
                onChange={(e) => setBotCustomExamId(e.target.value)}
                placeholder="defence"
                className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm text-white"
              />
            </label>
            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-[#FACC15] uppercase">Display Exam Name</span>
              <input
                type="text"
                value={botCustomExamTitle}
                onChange={(e) => setBotCustomExamTitle(e.target.value)}
                placeholder="CDS / NDA Defence"
                className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm text-white"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="space-y-1.5">
            <span className="block text-[11px] font-bold text-slate-300 uppercase">Subject / Focus Topic</span>
            <input
              type="text"
              value={botSubject}
              onChange={(e) => setBotSubject(e.target.value)}
              placeholder="e.g., Constitutional Bodies, Economy, Reasoning"
              className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm text-white focus:outline-none focus:border-[#FACC15]"
            />
          </label>

          <label className="space-y-1.5 sm:col-span-2">
            <span className="block text-[11px] font-bold text-slate-300 uppercase">
              Admin Requirement / Bot Instructions
            </span>
            <input
              type="text"
              value={botRequirement}
              onChange={(e) => setBotRequirement(e.target.value)}
              placeholder="e.g., Include 2025 RBI reforms, tricky UPSC statements, or specific acts & schedules"
              className="w-full px-3 py-2.5 rounded-xl bg-white/8 border border-white/15 text-sm text-white focus:outline-none focus:border-[#FACC15]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-400">
            Bot generates structured game JSON, verifies crossword grid intersections, and opens preview before publishing.
          </p>
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerateWithBot()}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold cursor-pointer disabled:opacity-60 shadow-lg shadow-[#FACC15]/15"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Building {botGameType.replace('_', ' ')}...
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                Generate with Active Bot
              </>
            )}
          </button>
        </div>
      </section>

      {/* GAME EDITOR / PREVIEW DRAWER */}
      {editorOpen && (
        <section className="rounded-3xl border-2 border-[#EAB308] bg-white dark:bg-slate-900 p-6 space-y-5 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
                {draftCreatedByBot ? 'Bot Draft Ready for Review' : 'Edit Active Recall Game'}
              </p>
              <h3 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white">
                {draftTitle || 'Untitled Game'}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveGame()}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Save &amp; {draftPublished ? 'Publish' : 'Save Draft'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-500">Exam ID</span>
              <input
                type="text"
                value={draftExamId}
                onChange={(e) => setDraftExamId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-500">Exam Display Name</span>
              <input
                type="text"
                value={draftExamTitle}
                onChange={(e) => setDraftExamTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-500">Subject</span>
              <input
                type="text"
                value={draftSubject}
                onChange={(e) => setDraftSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-500">Visibility</span>
              <select
                value={draftPublished ? 'published' : 'draft'}
                onChange={(e) => setDraftPublished(e.target.value === 'published')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="published">Published (Live for Students)</option>
                <option value="draft">Draft (Admin Only)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1 sm:col-span-2">
              <span className="block text-[11px] font-bold text-slate-500">Game Title</span>
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-500">Est. Mins</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={draftMinutes}
                  onChange={(e) => setDraftMinutes(Number(e.target.value) || 5)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-500">Order</span>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={draftSortOrder}
                  onChange={(e) => setDraftSortOrder(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
                />
              </label>
            </div>
          </div>

          <label className="space-y-1 block">
            <span className="block text-[11px] font-bold text-slate-500">Description</span>
            <input
              type="text"
              value={draftDesc}
              onChange={(e) => setDraftDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
          </label>

          <label className="space-y-1 block">
            <span className="block text-[11px] font-bold text-slate-500">
              Interactive Game Payload JSON (editable)
            </span>
            <textarea
              rows={9}
              value={draftPayloadJson}
              onChange={(e) => setDraftPayloadJson(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-emerald-300 font-mono text-xs leading-relaxed"
            />
          </label>
        </section>
      )}

      {/* LIVE CATALOG LIST */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
              Active Recall Catalog ({filteredGames.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage published games across UPSC, Banking, SSC, State PSC, and custom exams.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterExam}
              onChange={(e) => setFilterExam(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
            >
              <option value="all">All Exams</option>
              {examChoices.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                </option>
              ))}
            </select>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as ActiveRecallGameType | 'all')}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
            >
              <option value="all">All Game Formats</option>
              {GAME_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredGames.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-3">
            <p className="text-sm font-bold text-[#0F172A] dark:text-white">
              No Active Recall games in Firestore yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Students currently see built-in starter games. Click &ldquo;Seed Starter Games&rdquo; above to import them for editing, or use the Active Bot to create brand-new games.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredGames.map((game) => {
              const parsed = parseActiveRecallPayload(game);
              const meta = GAME_TYPE_OPTIONS.find((o) => o.value === game.gameType);
              const Icon = meta?.icon || Grid3X3;
              return (
                <div
                  key={game.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-[#FACC15] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-bold text-amber-700 dark:text-[#FACC15]">
                          {game.examTitle}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          {game.subject}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="uppercase font-mono text-slate-500">
                          {game.gameType.replace('_', ' ')}
                        </span>
                        {game.createdByBot && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold">
                            AI Bot
                          </span>
                        )}
                        {!parsed && (
                          <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-bold">
                            Invalid JSON
                          </span>
                        )}
                      </div>
                      <h4 className="font-bold text-sm text-[#0F172A] dark:text-white truncate">
                        {game.title}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                        {game.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTogglePublished(game)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        game.isPublished
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {game.isPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {game.isPublished ? 'Published' : 'Draft'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenEditGame(game)}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#0F172A] cursor-pointer"
                      aria-label={`Edit ${game.title}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteGame(game)}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                      aria-label={`Delete ${game.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

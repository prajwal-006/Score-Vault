import React, { useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  Grid3X3,
  Layers,
  Loader2,
  Plus,
  Puzzle,
  RefreshCw,
  Shuffle,
  Sparkles,
  TextCursorInput,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACTIVE_RECALL_ROOT_ID,
  DEFAULT_ACTIVE_RECALL_TREE,
} from '../../data/seedActiveRecall';
import {
  deleteActiveRecallGame,
  deleteActiveRecallTreeNodeCascade,
  generateActiveRecallGameWithBot,
  parseActiveRecallPayload,
  reorderActiveRecallTreeSiblings,
  saveActiveRecallGame,
  saveActiveRecallTreeNode,
  seedStarterActiveRecallGames,
  type GeneratedActiveRecallDraft,
} from '../../lib/activeRecallService';
import {
  DEFAULT_HUB_BUTTONS,
  deleteHubButton,
  saveHubButton,
  seedDefaultHubButtons,
} from '../../lib/hubButtonsService';
import type {
  ActiveRecallDifficulty,
  ActiveRecallGame,
  ActiveRecallGameType,
  ActiveRecallNodeType,
  ActiveRecallTreeNode,
  HubButtonConfig,
  UpscTreeNode,
} from '../../types/platform';
import { VisualDataTree, type VisualTreeNode } from './VisualDataTree';

interface AdminActiveRecallTabProps {
  games: ActiveRecallGame[];
  treeNodes?: ActiveRecallTreeNode[];
  hubButtons?: HubButtonConfig[];
  upscNodes: UpscTreeNode[];
  activeSection?: 'tree' | 'ai_studio' | 'catalog';
  onSectionChange?: (section: 'tree' | 'ai_studio' | 'catalog') => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const GAME_FORMATS: Array<{
  id: ActiveRecallGameType;
  label: string;
  desc: string;
  icon: typeof Grid3X3;
}> = [
  { id: 'crossword', label: 'Crossword', desc: 'Intersecting clues grid', icon: Grid3X3 },
  { id: 'puzzle', label: 'Sequence Puzzle', desc: 'Chronology & ordering', icon: Puzzle },
  { id: 'match_pairs', label: 'Match Pairs', desc: 'Term-to-fact matching', icon: Shuffle },
  { id: 'flashcards', label: 'Flashcards', desc: 'Flip cards + mnemonics', icon: Layers },
  { id: 'cloze', label: 'Cloze Quiz', desc: 'Fill-in-the-blank recall', icon: TextCursorInput },
];

type ActiveModal =
  | null
  | { kind: 'hub_button'; editing?: HubButtonConfig }
  | { kind: 'folder'; parentId: string; nodeType: ActiveRecallNodeType; editing?: ActiveRecallTreeNode }
  | { kind: 'ai_game'; parentNode: ActiveRecallTreeNode; editingGame?: ActiveRecallGame };

export const AdminActiveRecallTab: React.FC<AdminActiveRecallTabProps> = ({
  games,
  treeNodes = [],
  hubButtons = [],
  onNotify,
}) => {
  const effectiveButtons = useMemo(() => {
    const src = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return src.filter(
      (b) =>
        b.targetType === 'active_recall' ||
        (b.targetType === 'custom_tree' && b.treeMode === 'active_recall')
    );
  }, [hubButtons]);

  const isTreeFallback = treeNodes.length === 0;
  const effectiveNodes = useMemo(
    () => (treeNodes.length > 0 ? treeNodes : DEFAULT_ACTIVE_RECALL_TREE),
    [treeNodes]
  );

  const nodesById = useMemo(
    () => new Map(effectiveNodes.map((n) => [n.id, n])),
    [effectiveNodes]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ActiveRecallTreeNode[]>();
    effectiveNodes.forEach((n) => {
      const arr = map.get(n.parentId) || [];
      arr.push(n);
      map.set(n.parentId, arr);
    });
    map.forEach((arr) =>
      arr.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [effectiveNodes]);

  const gamesByNodeId = useMemo(() => {
    const map = new Map<string, ActiveRecallGame[]>();
    games.forEach((g) => {
      const key = g.nodeId || ACTIVE_RECALL_ROOT_ID;
      const arr = map.get(key) || [];
      arr.push(g);
      map.set(key, arr);
    });
    map.forEach((arr) =>
      arr.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [games]);

  const [modal, setModal] = useState<ActiveModal>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [saving, setSaving] = useState(false);

  // Page 2 Hub Button modal fields
  const [btnTitle, setBtnTitle] = useState('');
  const [btnSubtitle, setBtnSubtitle] = useState('');
  const [btnTag, setBtnTag] = useState('Games');

  // Folder (Exam / Sub-Exam / Section) modal fields
  const [folderTitle, setFolderTitle] = useState('');
  const [folderDesc, setFolderDesc] = useState('');
  const [folderPublished, setFolderPublished] = useState(true);

  // 3-Step AI Puzzle Wizard state
  const [aiStep, setAiStep] = useState<1 | 2 | 3>(1);
  const [aiGameType, setAiGameType] = useState<ActiveRecallGameType>('crossword');
  const [aiDifficulty, setAiDifficulty] = useState<ActiveRecallDifficulty>('moderate');
  const [aiCount, setAiCount] = useState(6);
  const [aiTopic, setAiTopic] = useState('');
  const [aiNotes, setAiNotes] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiDraft, setAiDraft] = useState<GeneratedActiveRecallDraft | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftPublished, setDraftPublished] = useState(true);

  const getPathLabel = (nodeId: string): string => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let cur = nodesById.get(nodeId);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      parts.unshift(cur.title);
      cur = nodesById.get(cur.parentId);
    }
    return parts.join(' → ');
  };

  const getRootExam = (nodeId: string): { id: string; title: string } => {
    const seen = new Set<string>();
    let cur = nodesById.get(nodeId);
    let top = cur;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      top = cur;
      cur = nodesById.get(cur.parentId);
    }
    if (!top) return { id: 'upsc', title: 'UPSC CSE' };
    return { id: top.id.replace(/^ar_node_/, '') || top.id, title: top.title };
  };

  const openHubButtonModal = (editing?: HubButtonConfig) => {
    setBtnTitle(editing?.title || '');
    setBtnSubtitle(editing?.subtitle || '');
    setBtnTag(editing?.badgeText || 'Active Recall');
    setModal({ kind: 'hub_button', editing });
  };

  const openFolderModal = (
    parentId: string,
    nodeType: ActiveRecallNodeType,
    editing?: ActiveRecallTreeNode
  ) => {
    setFolderTitle(editing?.title || '');
    setFolderDesc(editing?.description || '');
    setFolderPublished(editing ? editing.isPublished !== false : true);
    setModal({ kind: 'folder', parentId, nodeType, editing });
  };

  const openAiGameModal = (parentNode: ActiveRecallTreeNode, editingGame?: ActiveRecallGame) => {
    setAiStep(editingGame ? 3 : 1);
    setAiGameType(editingGame?.gameType || 'crossword');
    setAiDifficulty(editingGame?.difficulty || 'moderate');
    setAiCount(6);
    setAiTopic(editingGame?.subject || parentNode.title);
    setAiNotes('');
    if (editingGame) {
      setAiDraft({
        examId: editingGame.examId,
        examTitle: editingGame.examTitle,
        nodeId: editingGame.nodeId,
        nodePathLabel: editingGame.nodePathLabel,
        subject: editingGame.subject,
        title: editingGame.title,
        description: editingGame.description,
        notesSummary: editingGame.notesSummary || [],
        gameType: editingGame.gameType,
        difficulty: editingGame.difficulty,
        estimatedMinutes: editingGame.estimatedMinutes,
        createdByBot: Boolean(editingGame.createdByBot),
        botPrompt: editingGame.botPrompt || '',
        payloadJson: editingGame.payloadJson,
      });
      setDraftTitle(editingGame.title);
      setDraftPublished(editingGame.isPublished);
    } else {
      setAiDraft(null);
      setDraftTitle('');
      setDraftPublished(true);
    }
    setModal({ kind: 'ai_game', parentNode, editingGame });
  };

  const handleSaveHubButton = async () => {
    if (btnTitle.trim().length < 2) {
      onNotify('Enter a button name (at least 2 characters).', 'error');
      return;
    }
    setSaving(true);
    try {
      if (hubButtons.length === 0) await seedDefaultHubButtons();
      const editing = modal?.kind === 'hub_button' ? modal.editing : undefined;
      const slug = btnTitle
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 28);
      const nextId = editing?.id || `hub_ar_${slug || 'btn'}_${Date.now().toString(36)}`;
      await saveHubButton({
        id: nextId,
        title: btnTitle.trim(),
        subtitle: btnSubtitle.trim() || 'Interactive AI puzzles, flashcards & recall drills',
        badgeText: btnTag.trim() || 'Games',
        iconKey: editing?.iconKey || 'brain',
        targetType: editing?.targetType || 'custom_tree',
        treeMode: 'active_recall',
        rootNodeId: editing?.rootNodeId,
        isPublished: editing ? editing.isPublished : true,
        sortOrder: editing?.sortOrder || hubButtons.length + 1,
      });
      setModal(null);
      onNotify(editing ? `Updated "${btnTitle.trim()}".` : `Added Page 2 button "${btnTitle.trim()}"!`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save button.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFolder = async () => {
    if (modal?.kind !== 'folder') return;
    if (folderTitle.trim().length < 2) {
      onNotify('Enter a name (at least 2 characters).', 'error');
      return;
    }
    setSaving(true);
    try {
      if (isTreeFallback) await seedStarterActiveRecallGames();
      const siblings = childrenByParent.get(modal.parentId) || [];
      await saveActiveRecallTreeNode({
        id: modal.editing?.id,
        parentId: modal.parentId,
        nodeType: modal.nodeType,
        title: folderTitle.trim(),
        shortCode: folderTitle.trim().slice(0, 8).toUpperCase(),
        description: folderDesc.trim(),
        sortOrder: modal.editing ? modal.editing.sortOrder : siblings.length + 1,
        isPublished: folderPublished,
      });
      setModal(null);
      onNotify(
        modal.editing ? `Updated "${folderTitle.trim()}".` : `Added "${folderTitle.trim()}" to tree!`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save tree node.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateAiGame = async () => {
    if (modal?.kind !== 'ai_game') return;
    const node = modal.parentNode;
    const rootExam = getRootExam(node.id);
    setAiGenerating(true);
    try {
      const draft = await generateActiveRecallGameWithBot({
        examId: rootExam.id,
        examTitle: rootExam.title,
        nodeId: node.id,
        nodePathLabel: getPathLabel(node.id),
        subject: aiTopic.trim() || node.title,
        gameType: aiGameType,
        difficulty: aiDifficulty,
        itemCount: aiCount,
        customRequirement: 'Keep clues crisp, exam-focused, engaging, and accurate.',
        sourceNotes: aiNotes.trim() || undefined,
        deepReasoning: false,
      });
      setAiDraft(draft);
      setDraftTitle(draft.title);
      setAiStep(3);
      onNotify('AI generated your puzzle! Review and confirm to publish.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI generation failed.', 'error');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleConfirmPublishGame = async () => {
    if (modal?.kind !== 'ai_game' || !aiDraft) return;
    setSaving(true);
    try {
      if (isTreeFallback) await seedStarterActiveRecallGames();
      const node = modal.parentNode;
      const rootExam = getRootExam(node.id);
      await saveActiveRecallGame({
        id: modal.editingGame?.id || `ar_ai_${Date.now()}`,
        examId: rootExam.id,
        examTitle: rootExam.title,
        nodeId: node.id,
        nodePathLabel: getPathLabel(node.id),
        subject: aiDraft.subject || node.title,
        title: draftTitle.trim() || aiDraft.title,
        description: aiDraft.description,
        notesSummary: aiDraft.notesSummary || [],
        gameType: aiDraft.gameType,
        difficulty: aiDraft.difficulty,
        estimatedMinutes: aiDraft.estimatedMinutes || 4,
        isPublished: draftPublished,
        sortOrder: modal.editingGame?.sortOrder ?? games.length + 1,
        createdByBot: true,
        botPrompt: aiDraft.botPrompt || aiTopic,
        payloadJson: aiDraft.payloadJson,
      });
      setModal(null);
      onNotify(`Published "${draftTitle.trim() || aiDraft.title}" under ${node.title}!`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not publish game.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReorder = async (parentId: string, idx: number, delta: -1 | 1) => {
    const siblings = childrenByParent.get(parentId) || [];
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= siblings.length) return;
    try {
      if (isTreeFallback) await seedStarterActiveRecallGames();
      const next = [...siblings];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      await reorderActiveRecallTreeSiblings(next.map((s) => s.id));
      onNotify(`Moved "${moved.title}" to #${targetIdx + 1}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reorder failed.', 'error');
    }
  };

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const count = await seedStarterActiveRecallGames();
      onNotify(`Synced starter Active Recall tree & ${count} games.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not seed games.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  // Build VisualDataTree nodes: Root Buttons -> Exams -> Sub-Exams -> Sections -> Games
  const visualRoots = useMemo<VisualTreeNode[]>(() => {
    const buildGameLeaf = (game: ActiveRecallGame, parentNode: ActiveRecallTreeNode): VisualTreeNode => {
      const fmt = GAME_FORMATS.find((f) => f.id === game.gameType);
      return {
        id: `game:${game.id}`,
        parentId: parentNode.id,
        kindLabel: fmt?.label || 'Recall Game',
        title: game.title,
        subtitle: game.description,
        meta: [`${game.estimatedMinutes}m`, game.difficulty, game.isPublished ? 'Live' : 'Draft'],
        accent: 'indigo',
        paused: !game.isPublished,
        iconActions: [
          {
            id: 'toggle',
            label: game.isPublished ? 'Hide' : 'Publish',
            icon: game.isPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />,
            onClick: () =>
              void saveActiveRecallGame({ ...game, isPublished: !game.isPublished }).then(() =>
                onNotify(game.isPublished ? `Hid "${game.title}".` : `Published "${game.title}".`, 'success')
              ),
          },
          {
            id: 'edit',
            label: 'Edit / Regenerate',
            icon: <Edit3 className="w-3.5 h-3.5" />,
            onClick: () => openAiGameModal(parentNode, game),
          },
          {
            id: 'delete',
            label: 'Delete',
            tone: 'danger',
            icon: <Trash2 className="w-3.5 h-3.5" />,
            onClick: () => setConfirmDeleteId(`game:${game.id}`),
          },
        ],
        inlineConfirm:
          confirmDeleteId === `game:${game.id}` ? (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px]">
              <span className="font-bold text-rose-700 dark:text-rose-300">Delete game?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    void deleteActiveRecallGame(game.id).then(() =>
                      onNotify(`Deleted "${game.title}".`, 'success')
                    );
                  }}
                  className="font-extrabold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : undefined,
        children: [],
      };
    };

    const buildFolderBranch = (
      node: ActiveRecallTreeNode,
      idx: number,
      siblingCount: number
    ): VisualTreeNode => {
      const subFolders = childrenByParent.get(node.id) || [];
      const attachedGames = gamesByNodeId.get(node.id) || [];
      const nextChildType: ActiveRecallNodeType =
        node.nodeType === 'exam' ? 'sub_exam' : 'section';
      const accent =
        node.nodeType === 'exam' ? 'gold' : node.nodeType === 'sub_exam' ? 'amber' : 'emerald';

      return {
        id: node.id,
        parentId: node.parentId,
        kindLabel:
          node.nodeType === 'exam' ? 'Exam' : node.nodeType === 'sub_exam' ? 'Sub-Exam' : 'Section',
        title: node.title,
        subtitle: node.description || undefined,
        meta: [
          ...(subFolders.length > 0 ? [`${subFolders.length} folders`] : []),
          `${attachedGames.length} ${attachedGames.length === 1 ? 'game' : 'games'}`,
        ],
        accent,
        paused: node.isPublished === false,
        reorderControls: {
          positionLabel: `#${idx + 1}`,
          canMovePrev: idx > 0,
          canMoveNext: idx < siblingCount - 1,
          onMovePrev: () => void handleReorder(node.parentId, idx, -1),
          onMoveNext: () => void handleReorder(node.parentId, idx, 1),
        },
        iconActions: [
          {
            id: 'edit',
            label: 'Edit',
            icon: <Edit3 className="w-3.5 h-3.5" />,
            onClick: () => openFolderModal(node.parentId, node.nodeType, node),
          },
          {
            id: 'delete',
            label: 'Delete',
            tone: 'danger',
            icon: <Trash2 className="w-3.5 h-3.5" />,
            onClick: () => setConfirmDeleteId(node.id),
          },
        ],
        actions: [
          ...(node.nodeType !== 'section'
            ? [
                {
                  id: 'add-child',
                  label: nextChildType === 'sub_exam' ? '+ Sub-Exam' : '+ Section',
                  tone: 'subtle' as const,
                  icon: <FolderPlus className="w-3 h-3" />,
                  onClick: () => openFolderModal(node.id, nextChildType),
                },
              ]
            : []),
          {
            id: 'add-ai-game',
            label: '+ AI Game',
            tone: 'primary' as const,
            icon: <Sparkles className="w-3 h-3" />,
            onClick: () => openAiGameModal(node),
          },
        ],
        inlineConfirm:
          confirmDeleteId === node.id ? (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px]">
              <span className="font-bold text-rose-700 dark:text-rose-300">Delete branch?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    void deleteActiveRecallTreeNodeCascade(node.id, effectiveNodes).then(() =>
                      onNotify(`Deleted "${node.title}".`, 'success')
                    );
                  }}
                  className="font-extrabold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : undefined,
        children: [
          ...subFolders.map((child, cIdx) => buildFolderBranch(child, cIdx, subFolders.length)),
          ...attachedGames.map((g) => buildGameLeaf(g, node)),
        ],
      };
    };

    return effectiveButtons.map((btn) => {
      const rootKey =
        btn.targetType === 'custom_tree' && btn.rootNodeId
          ? btn.rootNodeId
          : ACTIVE_RECALL_ROOT_ID;
      const topExams = childrenByParent.get(rootKey) || [];
      const isDefaultPrimary = btn.targetType === 'active_recall';
      return {
        id: `root:${btn.id}`,
        parentId: null,
        kindLabel: 'Page 2 Button',
        title: btn.title,
        subtitle: btn.subtitle || 'Shown on Student Page 2',
        meta: [`${topExams.length} exams`, btn.isPublished ? 'Visible' : 'Hidden'],
        accent: 'root',
        paused: !btn.isPublished,
        iconActions: [
          {
            id: 'edit-btn',
            label: 'Edit Button',
            icon: <Edit3 className="w-3.5 h-3.5" />,
            onClick: () => openHubButtonModal(btn),
          },
          ...(!isDefaultPrimary
            ? [
                {
                  id: 'del-btn',
                  label: 'Delete Button',
                  tone: 'danger' as const,
                  icon: <Trash2 className="w-3.5 h-3.5" />,
                  onClick: () => setConfirmDeleteId(`root:${btn.id}`),
                },
              ]
            : []),
        ],
        actions: [
          {
            id: 'add-exam',
            label: '+ Exam',
            tone: 'primary',
            icon: <Plus className="w-3 h-3" />,
            onClick: () => openFolderModal(rootKey, 'exam'),
          },
          ...(isDefaultPrimary
            ? [
                {
                  id: 'add-btn',
                  label: '+ New Button',
                  tone: 'dark' as const,
                  icon: <Plus className="w-3 h-3" />,
                  onClick: () => openHubButtonModal(),
                },
              ]
            : []),
        ],
        inlineConfirm:
          confirmDeleteId === `root:${btn.id}` ? (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-rose-950/70 border border-rose-700 text-[11px] text-rose-200">
              <span className="font-bold">Remove button?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    void deleteHubButton(btn.id).then(() =>
                      onNotify(`Removed "${btn.title}" button.`, 'success')
                    );
                  }}
                  className="font-extrabold text-rose-300 hover:underline cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="text-slate-300 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : undefined,
        children: topExams.map((exam, idx) => buildFolderBranch(exam, idx, topExams.length)),
      };
    });
  }, [effectiveButtons, childrenByParent, gamesByNodeId, confirmDeleteId, effectiveNodes]);

  const parsedPreview = useMemo(() => {
    if (!aiDraft) return null;
    return parseActiveRecallPayload({ payloadJson: aiDraft.payloadJson, gameType: aiDraft.gameType });
  }, [aiDraft]);

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-[#0F172A] text-white px-5 py-4 border border-slate-800">
        <div className="space-y-0.5">
          <p className="text-[11px] font-semibold text-[#FACC15]">
            Where it shows: Page 2 → Active Recall Hub
          </p>
          <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight flex items-center gap-2">
            <Brain className="w-5 h-5 text-[#FACC15]" />
            Active Recall Tree &amp; AI Game Builder
          </h2>
          <p className="text-xs text-slate-300">
            Click any box in the tree to add Page 2 buttons, exams, sections, or generate puzzles with AI.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openHubButtonModal()}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Page 2 Button
          </button>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedStarters()}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white border border-white/15 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />}
            Sync Starter Games
          </button>
        </div>
      </div>

      {/* Unified Interactive Visual Tree */}
      <VisualDataTree
        roots={visualRoots}
        defaultLayout="diagram"
        searchPlaceholder="Search exams, sections, or recall games..."
        legendItems={[
          { label: 'Page 2 Button', colorClass: 'bg-[#0F172A]' },
          { label: 'Exam', colorClass: 'bg-amber-400' },
          { label: 'Sub-Exam', colorClass: 'bg-amber-200' },
          { label: 'Section', colorClass: 'bg-emerald-500' },
          { label: 'AI Recall Game', colorClass: 'bg-indigo-500' },
        ]}
        legendHint="Click + Exam, + Section, or + AI Game on any node · Use arrows to reorder"
      />

      {/* MODAL 1: Add / Edit Page 2 Active Recall Button */}
      {modal?.kind === 'hub_button' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-amber-700 dark:text-[#FACC15]">
                  Shows on Student Page 2
                </p>
                <h3 className="text-base font-bold text-[#0F172A] dark:text-white">
                  {modal.editing ? 'Edit Page 2 Button' : 'Add Active Recall Button'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Button Name *
                </label>
                <input
                  type="text"
                  value={btnTitle}
                  onChange={(e) => setBtnTitle(e.target.value)}
                  placeholder="e.g., Daily Puzzles, Current Affairs Games"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Short Description
                </label>
                <input
                  type="text"
                  value={btnSubtitle}
                  onChange={(e) => setBtnSubtitle(e.target.value)}
                  placeholder="e.g., 5-minute AI crosswords & flashcards"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Short Tag
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={btnTag}
                  onChange={(e) => setBtnTag(e.target.value)}
                  placeholder="e.g., AI Games"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveHubButton()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Confirm &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Add / Edit Folder (Exam -> Sub-Exam -> Section) */}
      {modal?.kind === 'folder' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-amber-700 dark:text-[#FACC15]">
                  Active Recall Tree · {modal.nodeType === 'exam' ? 'Exam' : modal.nodeType === 'sub_exam' ? 'Sub-Exam' : 'Section'}
                </p>
                <h3 className="text-base font-bold text-[#0F172A] dark:text-white">
                  {modal.editing ? `Edit ${modal.editing.title}` : `Add ${modal.nodeType === 'exam' ? 'Exam' : modal.nodeType === 'sub_exam' ? 'Sub-Exam' : 'Section'}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Name *
                </label>
                <input
                  type="text"
                  value={folderTitle}
                  onChange={(e) => setFolderTitle(e.target.value)}
                  placeholder="e.g., UPSC CSE, Indian Polity, Quant Speed"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Short Note (optional)
                </label>
                <input
                  type="text"
                  value={folderDesc}
                  onChange={(e) => setFolderDesc(e.target.value)}
                  placeholder="Shown under the card for students"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={folderPublished}
                  onChange={(e) => setFolderPublished(e.target.checked)}
                  className="h-4 w-4 accent-[#0F172A] rounded"
                />
                Visible to students immediately
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveFolder()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Confirm &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Crisp 3-Step AI Puzzle Generator Wizard */}
      {modal?.kind === 'ai_game' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            {/* Step Progress Header */}
            <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#FACC15] truncate">
                  {getPathLabel(modal.parentNode.id)}
                </p>
                <h3 className="text-sm sm:text-base font-bold">
                  AI Active Recall Builder · Step {aiStep} of 3
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Step 1: Pick Game Format */}
              {aiStep === 1 && (
                <div className="space-y-4">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    1. Choose which interactive puzzle AI should build:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {GAME_FORMATS.map((fmt) => {
                      const Icon = fmt.icon;
                      const active = aiGameType === fmt.id;
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setAiGameType(fmt.id)}
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                            active
                              ? 'border-[#0F172A] dark:border-[#FACC15] bg-amber-50/80 dark:bg-amber-500/15'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <Icon className="w-4 h-4 text-amber-700 dark:text-[#FACC15] mt-0.5 shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-slate-900 dark:text-white">{fmt.label}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{fmt.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Difficulty</label>
                      <select
                        value={aiDifficulty}
                        onChange={(e) => setAiDifficulty(e.target.value as ActiveRecallDifficulty)}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white"
                      >
                        <option value="foundation">Foundation</option>
                        <option value="moderate">Exam Moderate</option>
                        <option value="advanced">Advanced</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Questions / Items</label>
                      <select
                        value={aiCount}
                        onChange={(e) => setAiCount(Number(e.target.value))}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white"
                      >
                        <option value={5}>5 items (Quick 2m)</option>
                        <option value={6}>6 items (Standard 4m)</option>
                        <option value={8}>8 items (Deep 6m)</option>
                        <option value={10}>10 items (Full Drill)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setAiStep(2)}
                      className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                    >
                      Next: Enter Topic →
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2: Topic & AI Generate */}
              {aiStep === 2 && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Topic / Chapter *
                    </label>
                    <input
                      type="text"
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="e.g., Fundamental Rights Articles 12–35, RBI Monetary Tools"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Paste Study Notes (optional — AI turns your notes into the puzzle)
                    </label>
                    <textarea
                      rows={4}
                      value={aiNotes}
                      onChange={(e) => setAiNotes(e.target.value)}
                      placeholder="Leave empty to let AI generate fresh exam-accurate questions automatically..."
                      className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={aiGenerating}
                      onClick={() => setAiStep(1)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      ← Back
                    </button>
                    <button
                      type="button"
                      disabled={aiGenerating}
                      onClick={() => void handleGenerateAiGame()}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {aiGenerating ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Generating with AI...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          Generate Puzzle with AI
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Step 3: Preview & Confirm */}
              {aiStep === 3 && aiDraft && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Game Title
                    </label>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold text-slate-900 dark:text-white"
                    />
                  </div>

                  {/* Clean Preview of AI Output */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2 text-xs">
                    <p className="font-bold text-slate-900 dark:text-white">
                      AI Preview · {GAME_FORMATS.find((f) => f.id === aiDraft.gameType)?.label}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">{aiDraft.description}</p>
                    {parsedPreview?.kind === 'crossword' && (
                      <ul className="space-y-1 pt-1 text-[11px] text-slate-700 dark:text-slate-300">
                        {parsedPreview.entries.slice(0, 6).map((e) => (
                          <li key={`${e.number}-${e.direction}`}>
                            <strong className="font-mono">{e.answer}</strong> — {e.clue}
                          </li>
                        ))}
                      </ul>
                    )}
                    {parsedPreview?.kind === 'flashcards' && (
                      <ul className="space-y-1 pt-1 text-[11px] text-slate-700 dark:text-slate-300">
                        {parsedPreview.cards.slice(0, 5).map((c) => (
                          <li key={c.id}>
                            <strong>Q:</strong> {c.front} → {c.back}
                          </li>
                        ))}
                      </ul>
                    )}
                    {parsedPreview?.kind === 'match_pairs' && (
                      <ul className="space-y-1 pt-1 text-[11px] text-slate-700 dark:text-slate-300">
                        {parsedPreview.pairs.slice(0, 5).map((p) => (
                          <li key={p.id}>
                            <strong>{p.left}</strong> ↔ {p.right}
                          </li>
                        ))}
                      </ul>
                    )}
                    {parsedPreview?.kind === 'puzzle' && (
                      <ol className="list-decimal list-inside space-y-1 pt-1 text-[11px] text-slate-700 dark:text-slate-300">
                        {parsedPreview.items.slice(0, 6).map((it) => (
                          <li key={it.id}>{it.label}</li>
                        ))}
                      </ol>
                    )}
                    {parsedPreview?.kind === 'cloze' && (
                      <ul className="space-y-1 pt-1 text-[11px] text-slate-700 dark:text-slate-300">
                        {parsedPreview.items.slice(0, 5).map((it) => (
                          <li key={it.id}>
                            {it.promptBefore} <strong>[{it.blankAnswer}]</strong> {it.promptAfter}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftPublished}
                      onChange={(e) => setDraftPublished(e.target.checked)}
                      className="h-4 w-4 accent-[#0F172A] rounded"
                    />
                    Publish live to students right away
                  </label>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setAiStep(2)}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Regenerate
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleConfirmPublishGame()}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {saving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Confirm &amp; Publish
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

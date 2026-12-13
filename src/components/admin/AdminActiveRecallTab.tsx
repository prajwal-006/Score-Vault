import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Eye,
  EyeOff,
  FolderPlus,
  FolderTree,
  GitBranch,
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
  X,
} from 'lucide-react';
import {
  ACTIVE_RECALL_ROOT_ID,
  DEFAULT_ACTIVE_RECALL_TREE,
} from '../../data/seedActiveRecall';
import {
  assistActiveRecallEditorWithAi,
  buildClientCrosswordPayload,
  deleteActiveRecallGame,
  deleteActiveRecallTreeNodeCascade,
  generateActiveRecallGameWithBot,
  parseActiveRecallPayload,
  reorderActiveRecallTreeSiblings,
  saveActiveRecallGame,
  saveActiveRecallTreeNode,
  seedStarterActiveRecallGames,
  suggestActiveRecallTreeWithAi,
  type SuggestedActiveRecallStructure,
} from '../../lib/activeRecallService';
import type {
  ActiveRecallDifficulty,
  ActiveRecallGame,
  ActiveRecallGameType,
  ActiveRecallNodeType,
  ActiveRecallPayload,
  ActiveRecallTreeNode,
  ClozeItem,
  CrosswordPayload,
  FlashcardItem,
  HubButtonConfig,
  MatchPairItem,
  PuzzleItem,
  UpscTreeNode,
} from '../../types/platform';

interface AdminActiveRecallTabProps {
  games: ActiveRecallGame[];
  treeNodes?: ActiveRecallTreeNode[];
  hubButtons?: HubButtonConfig[];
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

type StudioSection = 'tree' | 'ai_studio' | 'catalog';

export const AdminActiveRecallTab: React.FC<AdminActiveRecallTabProps> = ({
  games,
  treeNodes = [],
  hubButtons = [],
  onNotify,
}) => {
  // Custom Active Recall roots created via Page 2 Hub Buttons
  const rootChoices = useMemo(() => {
    const list: Array<{ id: string; label: string }> = [
      { id: ACTIVE_RECALL_ROOT_ID, label: 'Main Active Recall' },
    ];
    hubButtons
      .filter(
        (b) =>
          b.targetType === 'custom_tree' &&
          b.treeMode === 'active_recall' &&
          Boolean(b.rootNodeId)
      )
      .forEach((b) => {
        if (b.rootNodeId) {
          list.push({ id: b.rootNodeId, label: `${b.title} (Page 2 Button)` });
        }
      });
    return list;
  }, [hubButtons]);

  const [activeRootId, setActiveRootId] = useState<string>(ACTIVE_RECALL_ROOT_ID);
  const [section, setSection] = useState<StudioSection>('tree');

  const isTreeFallback = treeNodes.length === 0 && activeRootId === ACTIVE_RECALL_ROOT_ID;
  const effectiveTreeNodes = useMemo(
    () => (treeNodes.length > 0 ? treeNodes : DEFAULT_ACTIVE_RECALL_TREE),
    [treeNodes]
  );

  const nodesById = useMemo(
    () => new Map(effectiveTreeNodes.map((n) => [n.id, n])),
    [effectiveTreeNodes]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ActiveRecallTreeNode[]>();
    effectiveTreeNodes.forEach((n) => {
      const arr = map.get(n.parentId) || [];
      arr.push(n);
      map.set(n.parentId, arr);
    });
    map.forEach((arr) =>
      arr.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [effectiveTreeNodes]);

  // Build readable breadcrumb path for any tree node
  const getNodePathLabel = (nodeId: string): string => {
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

  // Resolve top-level Exam ancestor for any node
  const getRootExamForNode = (nodeId: string): { id: string; title: string } => {
    const seen = new Set<string>();
    let cur = nodesById.get(nodeId);
    let top = cur;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      top = cur;
      cur = nodesById.get(cur.parentId);
    }
    if (!top) return { id: 'upsc', title: 'UPSC CSE' };
    const slug = top.id.replace(/^ar_node_/, '');
    return { id: slug || top.id, title: top.title };
  };

  // Flattened list of all nodes under activeRootId for dropdown selectors
  const flatTreeOptions = useMemo(() => {
    const result: Array<{ node: ActiveRecallTreeNode; depth: number; pathLabel: string }> = [];
    const walk = (parentId: string, depth: number) => {
      const kids = childrenByParent.get(parentId) || [];
      kids.forEach((kid) => {
        result.push({
          node: kid,
          depth,
          pathLabel: getNodePathLabel(kid.id),
        });
        walk(kid.id, depth + 1);
      });
    };
    walk(activeRootId, 0);
    return result;
  }, [childrenByParent, activeRootId, nodesById]);

  const gamesCountByNodeId = useMemo(() => {
    const map = new Map<string, number>();
    games.forEach((g) => {
      if (g.nodeId) map.set(g.nodeId, (map.get(g.nodeId) || 0) + 1);
    });
    return map;
  }, [games]);

  // ============================================================================
  // 1. HIERARCHY TREE STATE & HANDLERS (Unlimited Exam -> Sub-Exam -> Section)
  // ============================================================================
  const [expandedNodeIds, setExpandedNodeIds] = useState<Record<string, boolean>>({});
  const [nodeModalOpen, setNodeModalOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<ActiveRecallTreeNode | null>(null);
  const [nodeParentId, setNodeParentId] = useState<string>(ACTIVE_RECALL_ROOT_ID);
  const [nodeType, setNodeType] = useState<ActiveRecallNodeType>('exam');
  const [nodeTitle, setNodeTitle] = useState('');
  const [nodeShortCode, setNodeShortCode] = useState('');
  const [nodeDesc, setNodeDesc] = useState('');
  const [nodePublished, setNodePublished] = useState(true);
  const [savingNode, setSavingNode] = useState(false);

  // Gemini AI Structure Architect state
  const [aiStructExamName, setAiStructExamName] = useState('');
  const [aiStructInstructions, setAiStructInstructions] = useState('');
  const [aiStructLoading, setAiStructLoading] = useState(false);
  const [aiStructPreview, setAiStructPreview] = useState<SuggestedActiveRecallStructure | null>(
    null
  );
  const [aiStructSaving, setAiStructSaving] = useState(false);

  const toggleExpand = (id: string) => {
    setExpandedNodeIds((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const openAddNodeModal = (parentId: string, defaultType: ActiveRecallNodeType) => {
    setEditingNode(null);
    setNodeParentId(parentId);
    setNodeType(defaultType);
    setNodeTitle('');
    setNodeShortCode('');
    setNodeDesc('');
    setNodePublished(true);
    setNodeModalOpen(true);
  };

  const openEditNodeModal = (node: ActiveRecallTreeNode) => {
    setEditingNode(node);
    setNodeParentId(node.parentId);
    setNodeType(node.nodeType);
    setNodeTitle(node.title);
    setNodeShortCode(node.shortCode || '');
    setNodeDesc(node.description || '');
    setNodePublished(node.isPublished !== false);
    setNodeModalOpen(true);
  };

  const handleSaveTreeNode = async () => {
    if (nodeTitle.trim().length < 2) {
      onNotify('Title must be at least 2 characters.', 'error');
      return;
    }
    setSavingNode(true);
    try {
      if (isTreeFallback) {
        await seedStarterActiveRecallGames();
      }
      const siblings = childrenByParent.get(nodeParentId) || [];
      await saveActiveRecallTreeNode({
        id: editingNode?.id,
        parentId: nodeParentId,
        nodeType,
        title: nodeTitle.trim(),
        shortCode: nodeShortCode.trim(),
        description: nodeDesc.trim(),
        sortOrder: editingNode ? editingNode.sortOrder : siblings.length + 1,
        isPublished: nodePublished,
      });
      setNodeModalOpen(false);
      setExpandedNodeIds((prev) => ({ ...prev, [nodeParentId]: true }));
      onNotify(
        editingNode
          ? `Updated "${nodeTitle.trim()}".`
          : `Added "${nodeTitle.trim()}" to Active Recall tree!`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save folder node.', 'error');
    } finally {
      setSavingNode(false);
    }
  };

  const handleReorderNode = async (parentId: string, index: number, delta: -1 | 1) => {
    const siblings = childrenByParent.get(parentId) || [];
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= siblings.length) return;
    try {
      if (isTreeFallback) await seedStarterActiveRecallGames();
      const copy = [...siblings];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      await reorderActiveRecallTreeSiblings(copy.map((s) => s.id));
      onNotify(`Moved "${moved.title}" to position ${targetIdx + 1}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not reorder node.', 'error');
    }
  };

  const handleDeleteNode = async (node: ActiveRecallTreeNode) => {
    try {
      if (isTreeFallback) await seedStarterActiveRecallGames();
      const removed = await deleteActiveRecallTreeNodeCascade(node.id, effectiveTreeNodes);
      onNotify(`Deleted "${node.title}" (${removed} item${removed === 1 ? '' : 's'}).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete node.', 'error');
    }
  };

  const handleAiArchitectTree = async () => {
    if (aiStructExamName.trim().length < 2) {
      onNotify('Enter an exam name (e.g., Railways, Banking, SSC, Defence).', 'error');
      return;
    }
    setAiStructLoading(true);
    try {
      const structure = await suggestActiveRecallTreeWithAi({
        examName: aiStructExamName.trim(),
        extraInstructions: aiStructInstructions.trim(),
      });
      setAiStructPreview(structure);
      onNotify(`Gemini AI designed "${structure.exam.title}" hierarchy! Click Apply to save.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gemini AI structure architect failed.', 'error');
    } finally {
      setAiStructLoading(false);
    }
  };

  const handleApplyAiStructure = async () => {
    if (!aiStructPreview) return;
    setAiStructSaving(true);
    try {
      if (isTreeFallback) await seedStarterActiveRecallGames();
      const topSiblings = childrenByParent.get(activeRootId) || [];
      const examId = await saveActiveRecallTreeNode({
        parentId: activeRootId,
        nodeType: 'exam',
        title: aiStructPreview.exam.title,
        shortCode: aiStructPreview.exam.shortCode,
        description: aiStructPreview.exam.description,
        sortOrder: topSiblings.length + 1,
        isPublished: true,
      });

      for (let sIdx = 0; sIdx < aiStructPreview.subExams.length; sIdx += 1) {
        const sub = aiStructPreview.subExams[sIdx];
        const subId = await saveActiveRecallTreeNode({
          parentId: examId,
          nodeType: 'sub_exam',
          title: sub.title,
          shortCode: sub.shortCode,
          description: sub.description,
          sortOrder: sIdx + 1,
          isPublished: true,
        });
        for (let kIdx = 0; kIdx < sub.sections.length; kIdx += 1) {
          const sec = sub.sections[kIdx];
          await saveActiveRecallTreeNode({
            parentId: subId,
            nodeType: 'section',
            title: sec.title,
            shortCode: sec.shortCode,
            description: sec.description,
            sortOrder: kIdx + 1,
            isPublished: true,
          });
        }
      }

      setExpandedNodeIds((prev) => ({ ...prev, [examId]: true }));
      setAiStructPreview(null);
      setAiStructExamName('');
      setAiStructInstructions('');
      onNotify(`Saved full "${aiStructPreview.exam.title}" hierarchy to Active Recall!`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save AI hierarchy.', 'error');
    } finally {
      setAiStructSaving(false);
    }
  };

  // ============================================================================
  // 2. GEMINI AI STUDIO STATE (Topic OR Paste Notes -> Game + Study Notes)
  // ============================================================================
  const [targetNodeId, setTargetNodeId] = useState<string>(
    flatTreeOptions[0]?.node.id || 'ar_sec_sbi_banking_awareness'
  );
  const [botSubject, setBotSubject] = useState('Banking Awareness & RBI');
  const [botGameType, setBotGameType] = useState<ActiveRecallGameType>('crossword');
  const [botDifficulty, setBotDifficulty] = useState<ActiveRecallDifficulty>('moderate');
  const [botItemCount, setBotItemCount] = useState(8);
  const [botRequirement, setBotRequirement] = useState('');
  const [botSourceNotes, setBotSourceNotes] = useState('');
  const [deepReasoning, setDeepReasoning] = useState(false);
  const [generating, setGenerating] = useState(false);

  // ============================================================================
  // 3. VISUAL GAME & NOTES EDITOR STATE + INLINE GEMINI AI CO-PILOT
  // ============================================================================
  const [editorOpen, setEditorOpen] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [draftNodeId, setDraftNodeId] = useState<string>('');
  const [draftExamId, setDraftExamId] = useState('banking');
  const [draftExamTitle, setDraftExamTitle] = useState('Banking');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftNotes, setDraftNotes] = useState<string[]>([]);
  const [draftType, setDraftType] = useState<ActiveRecallGameType>('crossword');
  const [draftDifficulty, setDraftDifficulty] = useState<ActiveRecallDifficulty>('moderate');
  const [draftMinutes, setDraftMinutes] = useState(5);
  const [draftSortOrder, setDraftSortOrder] = useState(1);
  const [draftPublished, setDraftPublished] = useState(true);
  const [draftCreatedByBot, setDraftCreatedByBot] = useState(false);
  const [draftBotPrompt, setDraftBotPrompt] = useState('');
  const [draftPayloadJson, setDraftPayloadJson] = useState('');

  // Visual editors parsed states
  const [cwWords, setCwWords] = useState<Array<{ answer: string; clue: string; hint: string }>>([]);
  const [cwFactNote, setCwFactNote] = useState('');
  const [pzInstruction, setPzInstruction] = useState('');
  const [pzExplanation, setPzExplanation] = useState('');
  const [pzStyle, setPzStyle] = useState<'chronology' | 'ranking' | 'deduction_grid'>('chronology');
  const [pzItems, setPzItems] = useState<PuzzleItem[]>([]);
  const [mpLeftLabel, setMpLeftLabel] = useState('Concept');
  const [mpRightLabel, setMpRightLabel] = useState('Key Fact');
  const [mpPairs, setMpPairs] = useState<MatchPairItem[]>([]);
  const [fcCards, setFcCards] = useState<FlashcardItem[]>([]);
  const [clItems, setClItems] = useState<ClozeItem[]>([]);

  // Inline Gemini AI Co-Pilot state inside Editor
  const [copilotDirection, setCopilotDirection] = useState('');
  const [copilotBusy, setCopilotBusy] = useState<'add' | 'enhance' | null>(null);

  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [filterNodeId, setFilterNodeId] = useState<string>('all');
  const [filterType, setFilterType] = useState<ActiveRecallGameType | 'all'>('all');

  const hydrateVisualEditorFromJson = (type: ActiveRecallGameType, jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr) as ActiveRecallPayload;
      if (type === 'crossword' && parsed.kind === 'crossword') {
        setCwWords(
          parsed.entries.map((e) => ({
            answer: e.answer,
            clue: e.clue,
            hint: e.hint || '',
          }))
        );
        setCwFactNote(parsed.factNote || '');
      } else if (type === 'puzzle' && parsed.kind === 'puzzle') {
        setPzStyle(parsed.puzzleStyle || 'chronology');
        setPzInstruction(parsed.instruction || '');
        setPzExplanation(parsed.explanation || '');
        setPzItems(parsed.items || []);
      } else if (type === 'match_pairs' && parsed.kind === 'match_pairs') {
        setMpLeftLabel(parsed.leftColumnLabel || 'Concept');
        setMpRightLabel(parsed.rightColumnLabel || 'Key Fact');
        setMpPairs(parsed.pairs || []);
      } else if (type === 'flashcards' && parsed.kind === 'flashcards') {
        setFcCards(parsed.cards || []);
      } else if (type === 'cloze' && parsed.kind === 'cloze') {
        setClItems(parsed.items || []);
      }
    } catch {
      // Leave visual defaults if JSON invalid
    }
  };

  const serializeVisualEditorToJson = (): string => {
    if (showRawJson) return draftPayloadJson;
    if (draftType === 'crossword') {
      const payload: CrosswordPayload = buildClientCrosswordPayload(cwWords, cwFactNote);
      return JSON.stringify(payload, null, 2);
    }
    if (draftType === 'puzzle') {
      return JSON.stringify(
        {
          kind: 'puzzle',
          puzzleStyle: pzStyle,
          instruction: pzInstruction.trim() || 'Arrange in the correct order.',
          items: pzItems.filter((it) => it.label.trim()),
          explanation: pzExplanation.trim(),
        },
        null,
        2
      );
    }
    if (draftType === 'match_pairs') {
      return JSON.stringify(
        {
          kind: 'match_pairs',
          leftColumnLabel: mpLeftLabel.trim() || 'Concept',
          rightColumnLabel: mpRightLabel.trim() || 'Key Fact',
          pairs: mpPairs.filter((p) => p.left.trim() && p.right.trim()),
        },
        null,
        2
      );
    }
    if (draftType === 'flashcards') {
      return JSON.stringify(
        {
          kind: 'flashcards',
          cards: fcCards.filter((c) => c.front.trim() && c.back.trim()),
        },
        null,
        2
      );
    }
    return JSON.stringify(
      {
        kind: 'cloze',
        items: clItems.filter((it) => it.blankAnswer.trim()),
      },
      null,
      2
    );
  };

  const jumpToCreateGameForNode = (node: ActiveRecallTreeNode) => {
    setTargetNodeId(node.id);
    setBotSubject(node.title);
    setSection('ai_studio');
  };

  const handleGenerateWithGemini = async () => {
    const chosenNode = nodesById.get(targetNodeId);
    const rootExam = getRootExamForNode(targetNodeId);
    const subjectText = botSubject.trim() || chosenNode?.title || 'General Studies';

    setGenerating(true);
    try {
      const draft = await generateActiveRecallGameWithBot({
        examId: rootExam.id,
        examTitle: rootExam.title,
        nodeId: chosenNode?.id || targetNodeId,
        nodePathLabel: chosenNode ? getNodePathLabel(chosenNode.id) : undefined,
        subject: subjectText,
        gameType: botGameType,
        difficulty: botDifficulty,
        itemCount: botItemCount,
        customRequirement: botRequirement.trim(),
        sourceNotes: botSourceNotes.trim() || undefined,
        deepReasoning,
      });

      const prettyJson = JSON.stringify(JSON.parse(draft.payloadJson), null, 2);
      setEditingGameId(`ar_ai_${Date.now()}`);
      setDraftNodeId(draft.nodeId || chosenNode?.id || targetNodeId);
      setDraftExamId(draft.examId);
      setDraftExamTitle(draft.examTitle);
      setDraftSubject(draft.subject);
      setDraftTitle(draft.title);
      setDraftDesc(draft.description);
      setDraftNotes(draft.notesSummary || []);
      setDraftType(draft.gameType);
      setDraftDifficulty(draft.difficulty);
      setDraftMinutes(draft.estimatedMinutes);
      setDraftSortOrder(games.length + 1);
      setDraftPublished(true);
      setDraftCreatedByBot(true);
      setDraftBotPrompt(draft.botPrompt);
      setDraftPayloadJson(prettyJson);
      hydrateVisualEditorFromJson(draft.gameType, prettyJson);
      setShowRawJson(false);
      setEditorOpen(true);
      onNotify(
        `Gemini 4 (${draft.modelUsed || 'High'}) created your ${draft.gameType.replace('_', ' ')} & study notes! Review below and Publish.`,
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Gemini AI failed to generate this Active Recall game.',
        'error'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleOpenManualGame = (type: ActiveRecallGameType, presetNodeId?: string) => {
    const resolvedNodeId = presetNodeId || targetNodeId || flatTreeOptions[0]?.node.id || '';
    const chosenNode = nodesById.get(resolvedNodeId);
    const rootExam = getRootExamForNode(resolvedNodeId);

    const starterPayloadByType: Record<ActiveRecallGameType, ActiveRecallPayload> = {
      crossword: buildClientCrosswordPayload(
        [
          { answer: 'REPO', clue: 'Rate at which RBI lends short-term funds to banks', hint: '4 letters' },
          { answer: 'BASEL', clue: 'Global banking capital adequacy framework', hint: 'Swiss city' },
          { answer: 'SEBI', clue: 'Capital markets regulator of India', hint: 'Mumbai HQ' },
        ],
        'Core monetary and regulatory concepts for competitive exams.'
      ),
      puzzle: {
        kind: 'puzzle',
        puzzleStyle: 'chronology',
        instruction: 'Arrange the milestones from earliest to latest.',
        items: [
          { id: 'p1', label: 'First Milestone', detail: 'Year & key fact shown after check.' },
          { id: 'p2', label: 'Second Milestone', detail: 'Year & key fact shown after check.' },
          { id: 'p3', label: 'Third Milestone', detail: 'Year & key fact shown after check.' },
        ],
        explanation: 'Chronological takeaway for rapid revision.',
      },
      match_pairs: {
        kind: 'match_pairs',
        leftColumnLabel: 'Term',
        rightColumnLabel: 'Key Fact',
        pairs: [
          { id: 'm1', left: 'CRR', right: 'Cash reserve parked with RBI', explanation: 'Earns zero interest.' },
          { id: 'm2', left: 'SLR', right: 'Liquid assets kept by bank itself', explanation: 'Cash, gold, or G-Secs.' },
        ],
      },
      flashcards: {
        kind: 'flashcards',
        cards: [
          {
            id: 'fc1',
            front: 'What is the maximum tenure of Treasury Bills in India?',
            back: '364 days (issued in 91, 182, and 364 day tenures).',
            mnemonic: 'T-Bills stay under 1 year!',
            tag: chosenNode?.title || 'Core Concept',
          },
        ],
      },
      cloze: {
        kind: 'cloze',
        items: [
          {
            id: 'cl1',
            promptBefore: 'The Finance Commission of India is constituted under Article ',
            blankAnswer: '280',
            promptAfter: ' of the Constitution.',
            options: ['280', '315', '324', '148'],
            explanation: 'Article 280 provides for Centre-State fiscal devolution.',
          },
        ],
      },
    };

    const json = JSON.stringify(starterPayloadByType[type], null, 2);
    setEditingGameId(`ar_manual_${Date.now()}`);
    setDraftNodeId(resolvedNodeId);
    setDraftExamId(rootExam.id);
    setDraftExamTitle(rootExam.title);
    setDraftSubject(chosenNode?.title || 'Core Notes');
    setDraftTitle(`${chosenNode?.title || 'Topic'} ${type.replace('_', ' ')}`);
    setDraftDesc('Interactive Active Recall notes crafted by Admin.');
    setDraftNotes(['Add concise key study points here for quick revision before playing.']);
    setDraftType(type);
    setDraftDifficulty('moderate');
    setDraftMinutes(4);
    setDraftSortOrder(games.length + 1);
    setDraftPublished(true);
    setDraftCreatedByBot(false);
    setDraftBotPrompt('');
    setDraftPayloadJson(json);
    hydrateVisualEditorFromJson(type, json);
    setShowRawJson(false);
    setEditorOpen(true);
  };

  const handleOpenEditGame = (game: ActiveRecallGame) => {
    let pretty = game.payloadJson;
    try {
      pretty = JSON.stringify(JSON.parse(game.payloadJson), null, 2);
    } catch {
      // Keep raw
    }
    setEditingGameId(game.id);
    setDraftNodeId(game.nodeId || '');
    setDraftExamId(game.examId);
    setDraftExamTitle(game.examTitle);
    setDraftSubject(game.subject);
    setDraftTitle(game.title);
    setDraftDesc(game.description);
    setDraftNotes(Array.isArray(game.notesSummary) ? game.notesSummary : []);
    setDraftType(game.gameType);
    setDraftDifficulty(game.difficulty);
    setDraftMinutes(game.estimatedMinutes);
    setDraftSortOrder(game.sortOrder);
    setDraftPublished(game.isPublished);
    setDraftCreatedByBot(Boolean(game.createdByBot));
    setDraftBotPrompt(game.botPrompt || '');
    setDraftPayloadJson(pretty);
    hydrateVisualEditorFromJson(game.gameType, pretty);
    setShowRawJson(false);
    setEditorOpen(true);
  };

  const handleCopilotAssist = async (mode: 'add_items' | 'enhance_all') => {
    const currentJson = serializeVisualEditorToJson();
    setCopilotBusy(mode === 'add_items' ? 'add' : 'enhance');
    try {
      const result = await assistActiveRecallEditorWithAi({
        mode,
        examTitle: draftExamTitle,
        subject: draftSubject || draftTitle,
        gameType: draftType,
        difficulty: draftDifficulty,
        currentPayloadJson: currentJson,
        currentNotesSummary: draftNotes,
        instruction: copilotDirection.trim() || undefined,
        addCount: 3,
      });
      const pretty = JSON.stringify(JSON.parse(result.payloadJson), null, 2);
      setDraftPayloadJson(pretty);
      hydrateVisualEditorFromJson(draftType, pretty);
      if (result.notesSummary.length > 0) {
        setDraftNotes(result.notesSummary);
      }
      setCopilotDirection('');
      onNotify(result.message, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gemini AI Co-Pilot failed.', 'error');
    } finally {
      setCopilotBusy(null);
    }
  };

  const handleSaveGame = async () => {
    if (!draftTitle.trim()) {
      onNotify('Game title is required.', 'error');
      return;
    }
    const serialized = serializeVisualEditorToJson();
    let compactJson = serialized;
    try {
      const parsed = JSON.parse(serialized);
      if (!parsed || typeof parsed !== 'object' || !parsed.kind) {
        onNotify('Invalid game payload structure.', 'error');
        return;
      }
      compactJson = JSON.stringify(parsed);
    } catch {
      onNotify('Payload JSON has a syntax error. Fix before saving.', 'error');
      return;
    }

    const rootExam = draftNodeId ? getRootExamForNode(draftNodeId) : { id: draftExamId, title: draftExamTitle };
    const pathLabel = draftNodeId ? getNodePathLabel(draftNodeId) : undefined;

    setSaving(true);
    try {
      if (isTreeFallback) {
        await seedStarterActiveRecallGames();
      }
      await saveActiveRecallGame({
        id: editingGameId || `ar_${Date.now()}`,
        examId: (rootExam.id || draftExamId || 'upsc').trim().toLowerCase(),
        examTitle: (rootExam.title || draftExamTitle || 'Exam').trim(),
        nodeId: draftNodeId || undefined,
        nodePathLabel: pathLabel,
        subject: draftSubject.trim() || nodesById.get(draftNodeId)?.title || 'General',
        title: draftTitle.trim(),
        description: draftDesc.trim(),
        notesSummary: draftNotes.map((n) => n.trim()).filter(Boolean),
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
          ? `Published "${draftTitle.trim()}"${pathLabel ? ` under ${pathLabel}` : ''}!`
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
      await saveActiveRecallGame({ ...game, isPublished: !game.isPublished });
      onNotify(
        !game.isPublished ? `"${game.title}" is now live.` : `"${game.title}" moved to draft.`,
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
      onNotify(
        `Synced default Active Recall tree (Banking, SSC, UPSC, State PSC) & ${count} starter games!`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not seed starter tree & games.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const filteredGames = useMemo(() => {
    return games.filter((g) => {
      if (filterNodeId !== 'all' && g.nodeId !== filterNodeId) return false;
      if (filterType !== 'all' && g.gameType !== filterType) return false;
      return true;
    });
  }, [games, filterNodeId, filterType]);

  // Recursive renderer for Active Recall Hierarchy Tree
  const renderTreeBranch = (parentId: string, depth: number) => {
    const kids = childrenByParent.get(parentId) || [];
    if (kids.length === 0) return null;

    return (
      <div className={depth === 0 ? 'space-y-3' : 'pl-4 sm:pl-6 mt-2 space-y-2 border-l border-slate-200 dark:border-slate-800'}>
        {kids.map((node, idx) => {
          const grandKids = childrenByParent.get(node.id) || [];
          const expanded = expandedNodeIds[node.id] ?? depth < 2;
          const attachedGames = gamesCountByNodeId.get(node.id) || 0;
          const nextChildType: ActiveRecallNodeType =
            node.nodeType === 'exam' ? 'sub_exam' : 'section';
          const Icon =
            node.nodeType === 'exam'
              ? Brain
              : node.nodeType === 'sub_exam'
              ? GitBranch
              : FolderTree;

          return (
            <div key={node.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-3.5 sm:p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleExpand(node.id)}
                    className="mt-0.5 p-1 rounded-md text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                    aria-label={expanded ? 'Collapse branch' : 'Expand branch'}
                  >
                    {grandKids.length > 0 ? (
                      expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />
                    ) : (
                      <span className="w-4 h-4 inline-block" />
                    )}
                  </button>
                  <div className="w-8 h-8 rounded-lg bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-bold text-[#0F172A] dark:text-white text-sm">
                        {node.title}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        · {node.nodeType === 'exam' ? 'Exam' : node.nodeType === 'sub_exam' ? 'Sub-Exam' : 'Section'}
                      </span>
                      {attachedGames > 0 && (
                        <span className="font-mono text-[11px] font-bold text-amber-700 dark:text-[#FACC15]">
                          · {attachedGames} {attachedGames === 1 ? 'Game' : 'Games'}
                        </span>
                      )}
                      {node.isPublished === false && (
                        <span className="font-mono text-[11px] text-slate-400">· Hidden</span>
                      )}
                    </div>
                    {node.description && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                        {node.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                  <button
                    type="button"
                    onClick={() => openAddNodeModal(node.id, nextChildType)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-[#FEF9C3] dark:hover:bg-amber-500/20 text-[11px] font-bold text-[#0F172A] dark:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    + {nextChildType === 'sub_exam' ? 'Sub-Exam' : 'Section'}
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToCreateGameForNode(node)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[11px] font-extrabold text-[#0F172A] cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    + AI Game
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleReorderNode(parentId, idx, -1)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 disabled:opacity-30 cursor-pointer"
                    aria-label={`Move ${node.title} up`}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === kids.length - 1}
                    onClick={() => void handleReorderNode(parentId, idx, 1)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 disabled:opacity-30 cursor-pointer"
                    aria-label={`Move ${node.title} down`}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditNodeModal(node)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                    aria-label={`Edit ${node.title}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteNode(node)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                    aria-label={`Delete ${node.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {expanded && grandKids.length > 0 && renderTreeBranch(node.id, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* TOP HEADER + ROOT SWITCHER + 3-TAB STUDIO BAR */}
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 sm:p-7 space-y-5 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FACC15]">
              <Sparkles className="w-4 h-4" />
              Gemini 4 Active Recall Studio
            </p>
            <h2 className="font-display text-2xl font-extrabold">
              Build Exams, Sub-Exams, Sections &amp; Game-Format Notes
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Organize multi-level study sheets and use Gemini 4 AI to turn any topic or pasted study notes into Crosswords, Puzzles, Match Pairs, Flashcards, and Cloze drills.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {rootChoices.length > 1 && (
              <select
                value={activeRootId}
                onChange={(e) => setActiveRootId(e.target.value)}
                aria-label="Select Active Recall Root"
                className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs font-bold text-white"
              >
                {rootChoices.map((r) => (
                  <option key={r.id} value={r.id} className="bg-[#0F172A] text-white">
                    {r.label}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedStarters()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white border border-white/15 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {seeding ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />
              )}
              Seed Starter Tree &amp; Games
            </button>
          </div>
        </div>

        {/* Studio Mode Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(
            [
              { id: 'tree', label: '1. Exams & Sections Tree', icon: FolderTree },
              { id: 'ai_studio', label: '2. Gemini AI Game Creator', icon: Wand2 },
              { id: 'catalog', label: `3. Games Catalog (${games.length})`, icon: Grid3X3 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#FACC15] text-[#0F172A]'
                    : 'bg-white/8 text-slate-200 hover:bg-white/15'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* SECTION 1: MULTI-LEVEL HIERARCHY TREE BUILDER + GEMINI ARCHITECT     */}
      {/* ==================================================================== */}
      {section === 'tree' && (
        <div className="space-y-6">
          {/* 1-Click Gemini AI Structure Architect */}
          <section className="rounded-3xl border border-amber-300/70 dark:border-[#FACC15]/30 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15] inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Gemini 4 Structure Architect
                </p>
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
                  Auto-Build Exam → Sub-Exams → Sections in One Click
                </h3>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={aiStructExamName}
                onChange={(e) => setAiStructExamName(e.target.value)}
                placeholder="Exam name (e.g. Railways, Defence, Teaching)"
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-semibold text-[#0F172A] dark:text-white"
              />
              <input
                type="text"
                value={aiStructInstructions}
                onChange={(e) => setAiStructInstructions(e.target.value)}
                placeholder="Optional: specific sub-exams or sections..."
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white"
              />
              <button
                type="button"
                disabled={aiStructLoading}
                onClick={() => void handleAiArchitectTree()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {aiStructLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Designing Tree...
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    Generate Hierarchy with Gemini AI
                  </>
                )}
              </button>
            </div>

            {aiStructPreview && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15]">
                      Proposed Structure Preview
                    </p>
                    <h4 className="font-bold text-sm text-[#0F172A] dark:text-white">
                      {aiStructPreview.exam.title} ({aiStructPreview.exam.shortCode})
                    </h4>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAiStructPreview(null)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      disabled={aiStructSaving}
                      onClick={() => void handleApplyAiStructure()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {aiStructSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Save Entire Tree
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {aiStructPreview.subExams.map((sub, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5"
                    >
                      <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                        {sub.title}
                      </p>
                      <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                        {sub.sections.map((sec, sIdx) => (
                          <li key={sIdx}>· {sec.title}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Add / Edit Folder Node Drawer */}
          {nodeModalOpen && (
            <section className="rounded-3xl border-2 border-[#EAB308] bg-white dark:bg-slate-900 p-6 space-y-4 shadow-md">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15]">
                    {editingNode ? 'Edit Folder' : `New ${nodeType.replace('_', ' ')}`}
                  </p>
                  <h4 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
                    {nodeParentId === activeRootId
                      ? 'Top-Level Exam'
                      : `Inside: ${getNodePathLabel(nodeParentId)}`}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setNodeModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="block text-[11px] font-bold text-slate-500 uppercase">Title *</span>
                  <input
                    type="text"
                    value={nodeTitle}
                    onChange={(e) => setNodeTitle(e.target.value)}
                    placeholder="e.g., Banking, SBI, Banking Awareness"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold text-[#0F172A] dark:text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-bold text-slate-500 uppercase">Short Code</span>
                  <input
                    type="text"
                    value={nodeShortCode}
                    onChange={(e) => setNodeShortCode(e.target.value)}
                    placeholder="e.g., SBI, IBPS, POL"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono text-[#0F172A] dark:text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-bold text-slate-500 uppercase">Visibility</span>
                  <select
                    value={nodePublished ? 'published' : 'hidden'}
                    onChange={(e) => setNodePublished(e.target.value === 'published')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                  >
                    <option value="published">Visible to Students</option>
                    <option value="hidden">Hidden Draft</option>
                  </select>
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="block text-[11px] font-bold text-slate-500 uppercase">Short Description</span>
                <input
                  type="text"
                  value={nodeDesc}
                  onChange={(e) => setNodeDesc(e.target.value)}
                  placeholder="One crisp line shown on the card"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNodeModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingNode}
                  onClick={() => void handleSaveTreeNode()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {savingNode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Save
                </button>
              </div>
            </section>
          )}

          {/* Live Multi-Level Hierarchy List */}
          <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
                  Active Recall Hierarchy ({flatTreeOptions.length} Folders)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add unlimited Exams, Sub-Exams, and nested Sections. Click &ldquo;+ AI Game&rdquo; on any level to create playable notes right there.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openAddNodeModal(activeRootId, 'exam')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add Top-Level Exam
              </button>
            </div>

            {(childrenByParent.get(activeRootId) || []).length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-2">
                <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                  No exams in this Active Recall root yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click &ldquo;Add Top-Level Exam&rdquo; or use Gemini 4 Structure Architect above.
                </p>
              </div>
            ) : (
              renderTreeBranch(activeRootId, 0)
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SECTION 2: GEMINI 4 AI GAME & NOTES CREATOR (TOPIC OR NOTES-TO-GAME) */}
      {/* ==================================================================== */}
      {section === 'ai_studio' && (
        <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Powered by Gemini 4 High / XHigh Reasoning
              </p>
              <h3 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white">
                Create Game-Format Active Recall Notes with Gemini AI
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenManualGame(botGameType, targetNodeId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Build Manually
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="space-y-1.5 sm:col-span-2">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Target Location (Exam → Sub-Exam → Section)
              </span>
              <select
                value={targetNodeId}
                onChange={(e) => {
                  setTargetNodeId(e.target.value);
                  const chosen = nodesById.get(e.target.value);
                  if (chosen) setBotSubject(chosen.title);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
              >
                {flatTreeOptions.map((opt) => (
                  <option key={opt.node.id} value={opt.node.id}>
                    {opt.pathLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Game Format
              </span>
              <select
                value={botGameType}
                onChange={(e) => setBotGameType(e.target.value as ActiveRecallGameType)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
              >
                {GAME_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1.5">
                <span className="block text-[11px] font-bold text-slate-500 uppercase">Level</span>
                <select
                  value={botDifficulty}
                  onChange={(e) => setBotDifficulty(e.target.value as ActiveRecallDifficulty)}
                  className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                >
                  <option value="foundation">Foundation</option>
                  <option value="moderate">Moderate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </label>
              <label className="space-y-1.5">
                <span className="block text-[11px] font-bold text-slate-500 uppercase">Items</span>
                <input
                  type="number"
                  min={4}
                  max={12}
                  value={botItemCount}
                  onChange={(e) =>
                    setBotItemCount(Math.max(4, Math.min(12, Number(e.target.value) || 8)))
                  }
                  className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Topic / Chapter Name
              </span>
              <input
                type="text"
                value={botSubject}
                onChange={(e) => setBotSubject(e.target.value)}
                placeholder="e.g., RBI Monetary Policy, Mughal Chronology"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-semibold text-[#0F172A] dark:text-white"
              />
            </label>
            <label className="space-y-1.5 sm:col-span-2">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Special Instructions for Gemini AI
              </span>
              <input
                type="text"
                value={botRequirement}
                onChange={(e) => setBotRequirement(e.target.value)}
                placeholder="e.g., Focus on tricky PYQ traps, include short mnemonics and dates"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white"
              />
            </label>
          </div>

          {/* Notes-to-Game Paster */}
          <label className="space-y-1.5 block">
            <span className="block text-[11px] font-bold text-slate-500 uppercase">
              Paste Study Notes (Optional — Gemini AI converts your notes directly into this game + revision bullets)
            </span>
            <textarea
              rows={5}
              value={botSourceNotes}
              onChange={(e) => setBotSourceNotes(e.target.value)}
              placeholder="Paste bullet notes, NCERT excerpts, RBI circulars, or lecture summaries here..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm text-[#0F172A] dark:text-white leading-relaxed"
            />
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={deepReasoning}
                onChange={(e) => setDeepReasoning(e.target.checked)}
                className="w-4 h-4 accent-[#0F172A] dark:accent-[#FACC15]"
              />
              <span className="text-xs font-bold text-[#0F172A] dark:text-white">
                Gemini 4 Deep Reasoning (XHigh)
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Extra-deep verification for hard exams
              </span>
            </label>

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateWithGemini()}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold cursor-pointer disabled:opacity-60 shadow-md whitespace-nowrap"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Gemini 4 Crafting {botGameType.replace('_', ' ')}...
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4" />
                  Generate Game &amp; Notes with Gemini AI
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* ==================================================================== */}
      {/* VISUAL GAME & STUDY NOTES EDITOR WITH INLINE GEMINI AI CO-PILOT      */}
      {/* ==================================================================== */}
      {editorOpen && (
        <section className="rounded-3xl border-2 border-[#EAB308] bg-white dark:bg-slate-900 p-6 space-y-6 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15]">
                {draftCreatedByBot ? 'Gemini AI Draft Ready' : 'Visual Active Recall Editor'} ·{' '}
                {draftType.replace('_', ' ').toUpperCase()}
              </p>
              <h3 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white">
                {draftTitle || 'Untitled Game'}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!showRawJson) {
                    setDraftPayloadJson(serializeVisualEditorToJson());
                    setShowRawJson(true);
                  } else {
                    hydrateVisualEditorFromJson(draftType, draftPayloadJson);
                    setShowRawJson(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showRawJson ? 'Visual Editor' : 'Raw JSON'}
              </button>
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
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                Save &amp; {draftPublished ? 'Publish' : 'Save Draft'}
              </button>
            </div>
          </div>

          {/* Inline Gemini AI Co-Pilot Bar */}
          <div className="rounded-2xl bg-[#0F172A] text-white p-4 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#FACC15] shrink-0">
              <Sparkles className="w-4 h-4" />
              Gemini AI Co-Pilot
            </div>
            <input
              type="text"
              value={copilotDirection}
              onChange={(e) => setCopilotDirection(e.target.value)}
              placeholder="Optional instruction (e.g., add harder RBI clues, add mnemonics, sharpen explanations)..."
              className="flex-1 px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-slate-400"
            />
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={copilotBusy !== null}
                onClick={() => void handleCopilotAssist('add_items')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {copilotBusy === 'add' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                AI Add +3 Items
              </button>
              <button
                type="button"
                disabled={copilotBusy !== null}
                onClick={() => void handleCopilotAssist('enhance_all')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 text-white border border-white/15 text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {copilotBusy === 'enhance' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 text-[#FACC15]" />
                )}
                AI Polish Clues &amp; Notes
              </button>
            </div>
          </div>

          {/* Core Metadata Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="space-y-1 sm:col-span-2">
              <span className="block text-[11px] font-bold text-slate-500">
                Active Recall Hierarchy Location
              </span>
              <select
                value={draftNodeId}
                onChange={(e) => {
                  const nid = e.target.value;
                  setDraftNodeId(nid);
                  const rootExam = getRootExamForNode(nid);
                  setDraftExamId(rootExam.id);
                  setDraftExamTitle(rootExam.title);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
              >
                <option value="">Unassigned (Root)</option>
                {flatTreeOptions.map((opt) => (
                  <option key={opt.node.id} value={opt.node.id}>
                    {opt.pathLabel}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-500">Subject / Tag</span>
              <input
                type="text"
                value={draftSubject}
                onChange={(e) => setDraftSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-500">Visibility</span>
              <select
                value={draftPublished ? 'published' : 'draft'}
                onChange={(e) => setDraftPublished(e.target.value === 'published')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value="published">Published (Live)</option>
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
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold text-[#0F172A] dark:text-white"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-500">Mins</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={draftMinutes}
                  onChange={(e) => setDraftMinutes(Number(e.target.value) || 5)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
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
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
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
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
            />
          </label>

          {/* Study Notes Sheet Bullets Editor */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A] dark:text-white">
                <BookOpen className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
                Quick Revision Study Notes ({draftNotes.length})
              </span>
              <button
                type="button"
                onClick={() => setDraftNotes((prev) => [...prev, ''])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-[#0F172A] dark:text-white cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Note Bullet
              </button>
            </div>
            {draftNotes.length === 0 ? (
              <p className="text-xs text-slate-400">
                No revision notes yet. Add bullets manually or click &ldquo;AI Polish Clues &amp; Notes&rdquo; above.
              </p>
            ) : (
              <div className="space-y-2">
                {draftNotes.map((note, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-slate-400 w-5">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={note}
                      onChange={(e) =>
                        setDraftNotes((prev) =>
                          prev.map((item, i) => (i === idx ? e.target.value : item))
                        )
                      }
                      placeholder="Key exam fact or formula..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setDraftNotes((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg cursor-pointer"
                      aria-label="Remove note bullet"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Visual Format-Specific Game Editor OR Raw JSON */}
          {showRawJson ? (
            <label className="space-y-1 block">
              <span className="block text-[11px] font-bold text-slate-500">
                Interactive Game Payload JSON
              </span>
              <textarea
                rows={10}
                value={draftPayloadJson}
                onChange={(e) => setDraftPayloadJson(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-emerald-300 font-mono text-xs leading-relaxed"
              />
            </label>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
              {/* CROSSWORD VISUAL EDITOR */}
              {draftType === 'crossword' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Crossword Words &amp; Clues ({cwWords.length}) — Intersecting grid auto-builds on save
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setCwWords((prev) => [...prev, { answer: '', clue: '', hint: '' }])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Word
                    </button>
                  </div>
                  <div className="space-y-2">
                    {cwWords.map((w, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={w.answer}
                          onChange={(e) =>
                            setCwWords((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, answer: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') }
                                  : item
                              )
                            )
                          }
                          placeholder="ANSWER"
                          className="sm:col-span-3 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs font-bold uppercase text-[#0F172A] dark:text-white"
                        />
                        <input
                          type="text"
                          value={w.clue}
                          onChange={(e) =>
                            setCwWords((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, clue: e.target.value } : item))
                            )
                          }
                          placeholder="Exam clue..."
                          className="sm:col-span-5 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                        />
                        <input
                          type="text"
                          value={w.hint}
                          onChange={(e) =>
                            setCwWords((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, hint: e.target.value } : item))
                            )
                          }
                          placeholder="Optional hint"
                          className="sm:col-span-3 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setCwWords((prev) => prev.filter((_, i) => i !== idx))}
                          className="sm:col-span-1 p-2 text-red-500 hover:bg-red-50 rounded-lg justify-self-end cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={cwFactNote}
                    onChange={(e) => setCwFactNote(e.target.value)}
                    placeholder="Completion fact note shown after solving crossword..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                  />
                </div>
              )}

              {/* PUZZLE VISUAL EDITOR */}
              {draftType === 'puzzle' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Sequence Steps in TRUE Order ({pzItems.length})
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setPzItems((prev) => [
                          ...prev,
                          { id: `p_${Date.now()}`, label: '', sublabel: '', detail: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Step
                    </button>
                  </div>
                  <input
                    type="text"
                    value={pzInstruction}
                    onChange={(e) => setPzInstruction(e.target.value)}
                    placeholder="Instruction (e.g., Arrange chronologically from earliest to latest)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-[#0F172A] dark:text-white"
                  />
                  {pzItems.map((it, idx) => (
                    <div key={it.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <span className="sm:col-span-1 font-mono text-xs font-bold text-slate-400">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={it.label}
                        onChange={(e) =>
                          setPzItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                          )
                        }
                        placeholder="Step label"
                        className="sm:col-span-4 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                      />
                      <input
                        type="text"
                        value={it.detail || ''}
                        onChange={(e) =>
                          setPzItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, detail: e.target.value } : x))
                          )
                        }
                        placeholder="Year / Explanation revealed after check"
                        className="sm:col-span-6 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setPzItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="sm:col-span-1 p-2 text-red-500 justify-self-end cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <input
                    type="text"
                    value={pzExplanation}
                    onChange={(e) => setPzExplanation(e.target.value)}
                    placeholder="Overall summary explanation..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                  />
                </div>
              )}

              {/* MATCH PAIRS VISUAL EDITOR */}
              {draftType === 'match_pairs' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Match Pairs ({mpPairs.length})
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setMpPairs((prev) => [
                          ...prev,
                          { id: `m_${Date.now()}`, left: '', right: '', explanation: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Pair
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={mpLeftLabel}
                      onChange={(e) => setMpLeftLabel(e.target.value)}
                      placeholder="Left column label"
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                    />
                    <input
                      type="text"
                      value={mpRightLabel}
                      onChange={(e) => setMpRightLabel(e.target.value)}
                      placeholder="Right column label"
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                    />
                  </div>
                  {mpPairs.map((p, idx) => (
                    <div key={p.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={p.left}
                        onChange={(e) =>
                          setMpPairs((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, left: e.target.value } : x))
                          )
                        }
                        placeholder="Left term"
                        className="sm:col-span-4 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                      />
                      <input
                        type="text"
                        value={p.right}
                        onChange={(e) =>
                          setMpPairs((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, right: e.target.value } : x))
                          )
                        }
                        placeholder="Right match"
                        className="sm:col-span-4 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                      />
                      <input
                        type="text"
                        value={p.explanation || ''}
                        onChange={(e) =>
                          setMpPairs((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, explanation: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Short note"
                        className="sm:col-span-3 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-[#0F172A] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setMpPairs((prev) => prev.filter((_, i) => i !== idx))}
                        className="sm:col-span-1 p-2 text-red-500 justify-self-end cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* FLASHCARDS VISUAL EDITOR */}
              {draftType === 'flashcards' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Flashcards ({fcCards.length})
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setFcCards((prev) => [
                          ...prev,
                          { id: `fc_${Date.now()}`, front: '', back: '', mnemonic: '', tag: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Card
                    </button>
                  </div>
                  {fcCards.map((c, idx) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-400">
                          Card #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => setFcCards((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-red-500 text-xs font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                      <input
                        type="text"
                        value={c.front}
                        onChange={(e) =>
                          setFcCards((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, front: e.target.value } : x))
                          )
                        }
                        placeholder="Front question / prompt"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white"
                      />
                      <input
                        type="text"
                        value={c.back}
                        onChange={(e) =>
                          setFcCards((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, back: e.target.value } : x))
                          )
                        }
                        placeholder="Back answer"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                      />
                      <input
                        type="text"
                        value={c.mnemonic || ''}
                        onChange={(e) =>
                          setFcCards((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, mnemonic: e.target.value } : x))
                          )
                        }
                        placeholder="Memory trick / Mnemonic (optional)"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-amber-800 dark:text-[#FACC15]"
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* CLOZE VISUAL EDITOR */}
              {draftType === 'cloze' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Cloze Blanks ({clItems.length})
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setClItems((prev) => [
                          ...prev,
                          {
                            id: `cl_${Date.now()}`,
                            promptBefore: '',
                            blankAnswer: '',
                            promptAfter: '',
                            options: ['', '', '', ''],
                            explanation: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Blank
                    </button>
                  </div>
                  {clItems.map((it, idx) => (
                    <div
                      key={it.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-400">
                          Blank #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => setClItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-red-500 text-xs font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={it.promptBefore}
                          onChange={(e) =>
                            setClItems((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, promptBefore: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Sentence before blank..."
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                        />
                        <input
                          type="text"
                          value={it.blankAnswer}
                          onChange={(e) =>
                            setClItems((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, blankAnswer: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Exact blank answer"
                          className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-[#FACC15]/50 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white"
                        />
                        <input
                          type="text"
                          value={it.promptAfter}
                          onChange={(e) =>
                            setClItems((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, promptAfter: e.target.value } : x
                              )
                            )
                          }
                          placeholder="...sentence after blank"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                        />
                      </div>
                      <input
                        type="text"
                        value={(it.options || []).join(', ')}
                        onChange={(e) =>
                          setClItems((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    options: e.target.value
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  }
                                : x
                            )
                          )
                        }
                        placeholder="Comma-separated 4 choices (include answer)"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                      />
                      <input
                        type="text"
                        value={it.explanation}
                        onChange={(e) =>
                          setClItems((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, explanation: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Explanation shown after answering"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ==================================================================== */}
      {/* SECTION 3: LIVE GAMES CATALOG                                        */}
      {/* ==================================================================== */}
      {section === 'catalog' && (
        <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
                Active Recall Games ({filteredGames.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Edit, polish with Gemini AI Co-Pilot, toggle visibility, or reassign to any folder.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterNodeId}
                onChange={(e) => setFilterNodeId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold max-w-[240px]"
              >
                <option value="all">All Folders</option>
                {flatTreeOptions.map((opt) => (
                  <option key={opt.node.id} value={opt.node.id}>
                    {opt.pathLabel}
                  </option>
                ))}
              </select>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as ActiveRecallGameType | 'all')}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
              >
                <option value="all">All Formats</option>
                {GAME_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredGames.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-2">
              <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                No Active Recall games match this filter yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Seed Starter Tree &amp; Games&rdquo; above or generate one in Gemini AI Game Creator.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredGames.map((game) => {
                const parsed = parseActiveRecallPayload(game);
                const meta = GAME_TYPE_OPTIONS.find((o) => o.value === game.gameType);
                const Icon = meta?.icon || Grid3X3;
                const folderPath = game.nodeId ? getNodePathLabel(game.nodeId) : game.examTitle;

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
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-bold text-amber-700 dark:text-[#FACC15]">
                            {folderPath || game.examTitle}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="uppercase font-mono text-slate-500">
                            {game.gameType.replace('_', ' ')}
                          </span>
                          {game.notesSummary && game.notesSummary.length > 0 && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="font-mono text-slate-500">
                                {game.notesSummary.length} Notes
                              </span>
                            </>
                          )}
                          {game.createdByBot && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="font-bold text-indigo-600 dark:text-indigo-300">
                                Gemini AI
                              </span>
                            </>
                          )}
                          {!parsed && (
                            <span className="font-bold text-red-600">· Invalid JSON</span>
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
                        {game.isPublished ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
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
      )}
    </div>
  );
};

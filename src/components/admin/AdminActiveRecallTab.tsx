import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderPlus,
  Layers,
  Loader2,
  Lock,
  Plus,
  Sheet,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  ACTIVE_RECALL_ROOT_ID,
  DEFAULT_ACTIVE_RECALL_TREE,
} from '../../data/seedActiveRecall';
import {
  deleteActiveRecallGame,
  deleteActiveRecallTreeNodeCascade,
  reorderActiveRecallTreeSiblings,
  saveActiveRecallGame,
  saveActiveRecallTreeNode,
  seedStarterActiveRecallGames,
} from '../../lib/activeRecallService';
import {
  DEFAULT_HUB_BUTTONS,
  deleteHubButton,
  saveHubButton,
  seedDefaultHubButtons,
} from '../../lib/hubButtonsService';
import {
  parseActiveRecallSheetFileAsync,
  SAMPLE_ACTIVE_RECALL_CSV,
  SAMPLE_ACTIVE_RECALL_JSON,
  type ActiveRecallSheetImportResult,
} from '../../lib/questionParsers';
import type {
  ActiveRecallGame,
  ActiveRecallNodeType,
  ActiveRecallTreeNode,
  HubButtonConfig,
  UpscTreeNode,
} from '../../types/platform';
import { VisualDataTree, type VisualTreeNode } from './VisualDataTree';
import { ExcelBulkImportModal } from './ExcelBulkImportModal';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';
import { downloadSampleExcelTemplate } from '../../lib/excelBulkImporter';

interface AdminActiveRecallTabProps {
  games: ActiveRecallGame[];
  treeNodes?: ActiveRecallTreeNode[];
  hubButtons?: HubButtonConfig[];
  upscNodes: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const SHEET_TYPE_LABELS: Record<string, string> = {
  flashcards: 'Recall Sheet',
  crossword: 'Crossword',
  puzzle: 'Sequence',
  match_pairs: 'Match Pairs',
  cloze: 'Cloze',
};

type ActiveModal =
  | null
  | { kind: 'hub_button'; editing?: HubButtonConfig }
  | { kind: 'folder'; parentId: string; nodeType: ActiveRecallNodeType; editing?: ActiveRecallTreeNode }
  | { kind: 'import_sheet'; parentNodeId: string; editingGame?: ActiveRecallGame };

export const AdminActiveRecallTab: React.FC<AdminActiveRecallTabProps> = ({
  games,
  treeNodes = [],
  hubButtons = [],
  upscNodes,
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
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [sheetsSyncOpen, setSheetsSyncOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingSheetId, setTogglingSheetId] = useState<string | null>(null);

  // Page 2 Hub Button modal fields
  const [btnTitle, setBtnTitle] = useState('');
  const [btnSubtitle, setBtnSubtitle] = useState('');
  const [btnTag, setBtnTag] = useState('Recall');

  // Folder (Exam / Sub-Exam / Section) modal fields
  const [folderTitle, setFolderTitle] = useState('');
  const [folderDesc, setFolderDesc] = useState('');
  const [folderPublished, setFolderPublished] = useState(true);

  // Direct Active Recall Sheet CSV / JSON Importer modal state
  const sheetFileInputRef = useRef<HTMLInputElement | null>(null);
  const [sheetNodeId, setSheetNodeId] = useState('');
  const [sheetTitle, setSheetTitle] = useState('');
  const [sheetSubject, setSheetSubject] = useState('');
  const [sheetDescription, setSheetDescription] = useState('');
  const [sheetIsFree, setSheetIsFree] = useState(true);
  const [sheetPublished, setSheetPublished] = useState(true);
  const [sheetFileName, setSheetFileName] = useState('');
  const [sheetImportResult, setSheetImportResult] = useState<ActiveRecallSheetImportResult | null>(
    null
  );
  const [sheetImportError, setSheetImportError] = useState<string | null>(null);
  const [sheetParsing, setSheetParsing] = useState(false);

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

  const openImportSheetModal = (parentNodeId: string, editingGame?: ActiveRecallGame) => {
    const fallbackNodeId =
      parentNodeId ||
      effectiveNodes.find((n) => n.nodeType === 'section')?.id ||
      effectiveNodes[0]?.id ||
      '';
    const targetNode = nodesById.get(fallbackNodeId);
    setSheetNodeId(editingGame?.nodeId || fallbackNodeId);
    setSheetTitle(editingGame?.title || '');
    setSheetSubject(editingGame?.subject || targetNode?.title || '');
    setSheetDescription(editingGame?.description || '');
    setSheetIsFree(editingGame ? editingGame.isFree !== false : true);
    setSheetPublished(editingGame ? editingGame.isPublished : true);
    setSheetFileName('');
    setSheetImportResult(null);
    setSheetImportError(null);
    setModal({ kind: 'import_sheet', parentNodeId: fallbackNodeId, editingGame });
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
        subtitle: btnSubtitle.trim() || 'Interactive flashcards & Active Recall sheets',
        badgeText: btnTag.trim() || 'Recall',
        iconKey: editing?.iconKey || 'brain',
        targetType: editing?.targetType || 'custom_tree',
        treeMode: 'active_recall',
        rootNodeId:
          (editing?.targetType || 'custom_tree') === 'custom_tree'
            ? editing?.rootNodeId || `custom_root_${nextId}`
            : undefined,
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

  const triggerDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSampleRecallCsv = () => {
    triggerDownload(
      SAMPLE_ACTIVE_RECALL_CSV,
      'scorevault_active_recall_sample.csv',
      'text/csv;charset=utf-8;'
    );
    onNotify('Downloaded Sample Active Recall CSV.', 'success');
  };

  const handleDownloadSampleRecallJson = () => {
    triggerDownload(
      SAMPLE_ACTIVE_RECALL_JSON,
      'scorevault_active_recall_sample.json',
      'application/json;charset=utf-8;'
    );
    onNotify('Downloaded Sample Active Recall JSON.', 'success');
  };

  const handleSheetFileUpload = async (file: File | null) => {
    if (!file) return;
    setSheetParsing(true);
    setSheetImportError(null);
    setSheetFileName(file.name);
    try {
      const text = await file.text();
      const isJson =
        file.name.toLowerCase().endsWith('.json') ||
        file.type.includes('json') ||
        text.trim().startsWith('[') ||
        text.trim().startsWith('{');
      const result = await parseActiveRecallSheetFileAsync(
        text,
        isJson ? 'json' : 'csv',
        sheetSubject.trim() || nodesById.get(sheetNodeId)?.title || 'Revision'
      );
      setSheetImportResult(result);
      if (!sheetTitle.trim()) {
        const clean = file.name.replace(/\.(csv|json)$/i, '').replace(/[_-]+/g, ' ').trim();
        if (clean) setSheetTitle(clean);
      }
      if (!sheetSubject.trim() && result.topics.length > 0) {
        setSheetSubject(result.topics[0]);
      }
      if (result.validCount === 0) {
        setSheetImportError(
          'No valid recall cards found. Include columns: topic, front, back, hint, tags.'
        );
      }
    } catch (err) {
      setSheetImportResult(null);
      setSheetImportError(err instanceof Error ? err.message : 'Could not parse uploaded file.');
    } finally {
      setSheetParsing(false);
      if (sheetFileInputRef.current) {
        sheetFileInputRef.current.value = '';
      }
    }
  };

  const handlePublishImportedSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modal?.kind !== 'import_sheet') return;
    if (!sheetNodeId) {
      onNotify('Select a folder in the Active Recall tree.', 'error');
      return;
    }
    if (!sheetTitle.trim()) {
      onNotify('Enter an Active Recall Sheet Title.', 'error');
      return;
    }
    const editing = modal.editingGame;
    if (!editing && (!sheetImportResult || sheetImportResult.validCount === 0)) {
      onNotify('Upload a valid CSV or JSON Active Recall file first.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (isTreeFallback) await seedStarterActiveRecallGames();
      const targetNode = nodesById.get(sheetNodeId);
      const rootExam = getRootExam(sheetNodeId);
      const cardCount = sheetImportResult?.validCount ?? 6;
      const estimatedMinutes = Math.max(2, Math.min(30, Math.ceil(cardCount / 2)));

      await saveActiveRecallGame({
        id: editing?.id || `ar_sheet_${Date.now().toString(36)}`,
        examId: rootExam.id,
        examTitle: rootExam.title,
        nodeId: sheetNodeId,
        nodePathLabel: getPathLabel(sheetNodeId) || targetNode?.title || rootExam.title,
        subject: sheetSubject.trim() || targetNode?.title || rootExam.title,
        title: sheetTitle.trim(),
        description:
          sheetDescription.trim() ||
          `Interactive recall sheet with ${cardCount} flashcard${cardCount === 1 ? '' : 's'}.`,
        notesSummary: sheetImportResult?.notesSummary || editing?.notesSummary || [],
        gameType: sheetImportResult ? 'flashcards' : editing?.gameType || 'flashcards',
        difficulty: editing?.difficulty || 'moderate',
        estimatedMinutes: sheetImportResult ? estimatedMinutes : editing?.estimatedMinutes || 4,
        isFree: sheetIsFree,
        isPublished: sheetPublished,
        sortOrder: editing?.sortOrder ?? games.length + 1,
        createdByBot: false,
        botPrompt: '',
        payloadJson: sheetImportResult
          ? JSON.stringify(sheetImportResult.payload)
          : editing!.payloadJson,
      });

      setModal(null);
      onNotify(
        `${editing ? 'Updated' : sheetPublished ? 'Published' : 'Saved'} "${sheetTitle.trim()}" (${sheetIsFree ? 'Free' : 'Paid'}).`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save Active Recall sheet.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSheetFree = async (game: ActiveRecallGame) => {
    if (togglingSheetId) return;
    const nextIsFree = !(game.isFree !== false);
    setTogglingSheetId(game.id);
    try {
      await saveActiveRecallGame({ ...game, isFree: nextIsFree });
      onNotify(
        nextIsFree
          ? `Marked "${game.title}" as Free — opens immediately.`
          : `Marked "${game.title}" as Paid — requires an active Pass.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update access tier.', 'error');
    } finally {
      setTogglingSheetId(null);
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
      const sheetType = SHEET_TYPE_LABELS[game.gameType] || 'Recall Sheet';
      const isFree = game.isFree !== false;
      return {
        id: `game:${game.id}`,
        parentId: parentNode.id,
        kindLabel: sheetType,
        title: game.title,
        subtitle: game.description,
        meta: [
          isFree ? 'Free' : 'Paid',
          `${game.estimatedMinutes}m`,
          game.isPublished ? 'Live' : 'Draft',
        ],
        accent: 'indigo',
        paused: !game.isPublished,
        actions: [
          {
            id: `toggle-free-${game.id}`,
            label: togglingSheetId === game.id ? 'Updating...' : isFree ? 'Set Paid' : 'Set Free',
            tone: isFree ? 'subtle' : 'primary',
            icon: isFree ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />,
            onClick: () => void handleToggleSheetFree(game),
          },
        ],
        iconActions: [
          {
            id: 'toggle',
            label: game.isPublished ? 'Hide' : 'Publish',
            icon: game.isPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />,
            onClick: () =>
              void saveActiveRecallGame({ ...game, isPublished: !game.isPublished })
                .then(() =>
                  onNotify(
                    game.isPublished ? `Hid "${game.title}".` : `Published "${game.title}".`,
                    'success'
                  )
                )
                .catch((err) =>
                  onNotify(
                    err instanceof Error ? err.message : 'Could not update game visibility.',
                    'error'
                  )
                ),
          },
          {
            id: 'edit',
            label: 'Edit / Replace CSV or JSON',
            icon: <Edit3 className="w-3.5 h-3.5" />,
            onClick: () => openImportSheetModal(parentNode.id, game),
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
                    void deleteActiveRecallGame(game.id)
                      .then(() => onNotify(`Deleted "${game.title}".`, 'success'))
                      .catch((err) =>
                        onNotify(
                          err instanceof Error ? err.message : 'Could not delete game.',
                          'error'
                        )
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
          `${attachedGames.length} ${attachedGames.length === 1 ? 'sheet' : 'sheets'}`,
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
            id: 'import-sheet',
            label: 'Import Excel (.xlsx)',
            tone: 'primary' as const,
            icon: <FileSpreadsheet className="w-3 h-3" />,
            onClick: () => setExcelImportOpen(true),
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
                    void deleteActiveRecallTreeNodeCascade(node.id, effectiveNodes)
                      .then(() => onNotify(`Deleted "${node.title}".`, 'success'))
                      .catch((err) =>
                        onNotify(
                          err instanceof Error ? err.message : 'Could not delete branch.',
                          'error'
                        )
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
                    void deleteHubButton(btn.id)
                      .then(() => onNotify(`Removed "${btn.title}" button.`, 'success'))
                      .catch((err) =>
                        onNotify(
                          err instanceof Error ? err.message : 'Could not remove button.',
                          'error'
                        )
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
  }, [effectiveButtons, childrenByParent, gamesByNodeId, confirmDeleteId, effectiveNodes, togglingSheetId]);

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
            Active Recall Tree &amp; Sheet Importer
          </h2>
          <p className="text-xs text-slate-300">
            Upload Excel (.xlsx / .xls) workbooks to auto-create folders and merge Active Recall sheets without wiping existing data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSheetsSyncOpen(true)}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#FACC15] border border-amber-400/30 text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            <Sheet className="w-3.5 h-3.5" />
            Google Sheets Sync
          </button>
          <button
            type="button"
            onClick={() => setExcelImportOpen(true)}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Import Excel (.xlsx / .xls)
          </button>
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
            {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5 text-[#FACC15]" />}
            Sync Starter Sheets
          </button>
        </div>
      </div>

      {/* Unified Interactive Visual Tree */}
      <VisualDataTree
        roots={visualRoots}
        defaultLayout="diagram"
        searchPlaceholder="Search exams, sections, or recall sheets..."
        legendItems={[
          { label: 'Page 2 Button', colorClass: 'bg-[#0F172A]' },
          { label: 'Exam', colorClass: 'bg-amber-400' },
          { label: 'Sub-Exam', colorClass: 'bg-amber-200' },
          { label: 'Section', colorClass: 'bg-emerald-500' },
          { label: 'Active Recall Sheet', colorClass: 'bg-indigo-500' },
        ]}
        legendHint="Click Import Excel (.xlsx / .xls) to auto-create folders & sheets · Use Free/Paid toggle to control access"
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
                  placeholder="e.g., 5-minute flashcards & Active Recall sheets"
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
                  placeholder="e.g., Recall Sheets"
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

      {/* MODAL 3: Direct CSV / JSON Active Recall Sheet Importer */}
      {modal?.kind === 'import_sheet' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px] overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border-2 border-[#FACC15] shadow-2xl overflow-hidden my-auto">
            <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#FACC15] truncate">
                    {getPathLabel(sheetNodeId || modal.parentNodeId) || 'Active Recall Tree'}
                  </p>
                  <h3 className="text-base font-extrabold">
                    {modal.editingGame
                      ? `Edit / Replace "${modal.editingGame.title}"`
                      : 'Legacy Active Recall Import (CSV / JSON)'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handlePublishImportedSheet(e)}
              className="p-5 space-y-4 max-h-[82vh] overflow-y-auto"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Active Recall Folder *
                  </label>
                  <select
                    required
                    value={sheetNodeId}
                    onChange={(e) => setSheetNodeId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  >
                    {effectiveNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {getPathLabel(n.id) || n.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Sheet Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={sheetTitle}
                    onChange={(e) => setSheetTitle(e.target.value)}
                    placeholder="e.g., RBI Monetary Tools — Rapid Recall"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Topic / Subject
                  </label>
                  <input
                    type="text"
                    value={sheetSubject}
                    onChange={(e) => setSheetSubject(e.target.value)}
                    placeholder="e.g., Banking Awareness"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Short Description
                  </label>
                  <input
                    type="text"
                    value={sheetDescription}
                    onChange={(e) => setSheetDescription(e.target.value)}
                    placeholder="Shown on sheet card"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Access Tier
                  </label>
                  <div className="grid grid-cols-2 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-800 h-10">
                    <button
                      type="button"
                      onClick={() => setSheetIsFree(true)}
                      className={`text-xs font-extrabold cursor-pointer transition-colors ${
                        sheetIsFree
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Free
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetIsFree(false)}
                      className={`text-xs font-extrabold cursor-pointer transition-colors ${
                        !sheetIsFree
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Paid
                    </button>
                  </div>
                </div>
              </div>

              {/* File Upload + Sample CSV/JSON Download */}
              <div className="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                      {modal.editingGame
                        ? 'Upload New CSV / JSON File (optional if only changing Free/Paid or details)'
                        : 'Upload Active Recall Sheet (.csv or .json)'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                      topic, front, back, hint, tags (also accepts prompt, answer, explanation, shortcutTip)
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        downloadSampleExcelTemplate('active_recall');
                        onNotify('Downloaded Sample Active Recall Excel (.xlsx).', 'success');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 hover:border-emerald-600 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-600" />
                      Sample Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadSampleRecallCsv}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Legacy CSV
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadSampleRecallJson}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Legacy JSON
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={sheetFileInputRef}
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    onChange={(ev) => void handleSheetFileUpload(ev.target.files?.[0] || null)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={sheetParsing}
                    onClick={() => sheetFileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] hover:opacity-90 text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                  >
                    {sheetParsing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {sheetFileName ? `Replace File (${sheetFileName})` : 'Choose .CSV or .JSON File'}
                  </button>

                  {sheetImportResult && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      {sheetImportResult.validCount} valid card{sheetImportResult.validCount === 1 ? '' : 's'}
                      {sheetImportResult.skippedCount > 0 ? ` · ${sheetImportResult.skippedCount} skipped` : ''}
                    </span>
                  )}
                </div>

                {sheetImportError && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{sheetImportError}</span>
                  </div>
                )}
              </div>

              {/* Skipped Diagnostics */}
              {sheetImportResult && sheetImportResult.skippedCount > 0 && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/25 p-3 space-y-1">
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    Skipped Rows ({sheetImportResult.skippedCount})
                  </p>
                  <ul className="space-y-1 max-h-24 overflow-y-auto text-[11px] text-amber-900 dark:text-amber-200">
                    {sheetImportResult.diagnostics
                      .filter((d) => d.status === 'skipped')
                      .map((d) => (
                        <li key={d.rowNumber} className="font-mono">
                          Row {d.rowNumber}: {d.reason} — &ldquo;{d.preview}&rdquo;
                        </li>
                      ))}
                  </ul>
                </div>
              )}

              {/* Preview Table */}
              {sheetImportResult && sheetImportResult.previewRows.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="bg-slate-100 dark:bg-slate-800 px-3 py-2 flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-white">
                    <span>Preview ({sheetImportResult.validCount} Flashcards)</span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {sheetFileName}
                    </span>
                  </div>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 sticky top-0 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="px-2.5 py-2 font-bold">#</th>
                          <th className="px-2.5 py-2 font-bold">Topic</th>
                          <th className="px-2.5 py-2 font-bold min-w-[180px]">Front</th>
                          <th className="px-2.5 py-2 font-bold min-w-[180px]">Back</th>
                          <th className="px-2.5 py-2 font-bold min-w-[120px]">Hint</th>
                          <th className="px-2.5 py-2 font-bold">Tags</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                        {sheetImportResult.previewRows.slice(0, 60).map((row) => (
                          <tr key={row.rowNumber} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-2.5 py-2 font-mono font-bold">{row.rowNumber}</td>
                            <td className="px-2.5 py-2 font-semibold whitespace-nowrap">{row.topic}</td>
                            <td className="px-2.5 py-2 font-medium">{row.front}</td>
                            <td className="px-2.5 py-2">{row.back}</td>
                            <td className="px-2.5 py-2 text-slate-500 dark:text-slate-400">{row.hint}</td>
                            <td className="px-2.5 py-2 font-mono text-[10px]">{row.tags}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sheetPublished}
                    onChange={(ev) => setSheetPublished(ev.target.checked)}
                    className="h-4 w-4 accent-[#0F172A] rounded"
                  />
                  Publish live to students right away
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving || (!modal.editingGame && (!sheetImportResult || sheetImportResult.validCount === 0))}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {modal.editingGame
                      ? 'Save Changes'
                      : sheetPublished
                      ? `Publish Sheet (${sheetImportResult?.validCount ?? 0} Cards)`
                      : `Save Draft (${sheetImportResult?.validCount ?? 0} Cards)`}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <ExcelBulkImportModal
        mode="active_recall"
        isOpen={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        existingRecallNodes={effectiveNodes}
        existingRecallGames={games}
        onNotify={onNotify}
        onLegacyFallback={() =>
          openImportSheetModal(
            effectiveNodes.find((n) => n.nodeType === 'section')?.id || effectiveNodes[0]?.id || ''
          )
        }
      />

      <GoogleSheetsSyncModal
        isOpen={sheetsSyncOpen}
        onClose={() => setSheetsSyncOpen(false)}
        existingUpscNodes={upscNodes}
        existingRecallNodes={effectiveNodes}
        existingRecallGames={games}
        defaultSelectedTab="Active_Recall"
        onNotify={onNotify}
      />
    </div>
  );
};

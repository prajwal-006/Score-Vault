import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  HubButtonConfig,
  HubButtonIconKey,
  HubButtonTargetType,
} from '../types/platform';
import { db, handleFirestoreError, OperationType } from './firebase';
import { LOCAL_CLOUD_KEYS, saveLocalSnapshot } from './localCloudCache';

export const HUB_BUTTONS_COLLECTION = 'upscTree';
export const HUB_BUTTONS_PARENT_ID = 'hub_buttons_root';
export const HUB_BUTTONS_SECTION_TAG = 'HUB_BUTTON';

export const DEFAULT_HUB_BUTTONS: HubButtonConfig[] = [
  {
    id: 'hub_btn_test_series',
    title: 'All Exams',
    subtitle: 'Category, Exam & Division mocks',
    badgeText: 'Mocks',
    iconKey: 'target',
    targetType: 'test_series',
    treeMode: 'test_series',
    rootNodeId: 'upsc_board',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'hub_btn_active_recall',
    title: 'Active Recall',
    subtitle: 'Crosswords, puzzles & game notes',
    badgeText: 'Games',
    iconKey: 'brain',
    targetType: 'active_recall',
    treeMode: 'active_recall',
    rootNodeId: 'active_recall_root',
    isPublished: true,
    sortOrder: 2,
  },
];

interface HubButtonCarrierMeta {
  kind?: string;
  targetType?: HubButtonTargetType;
  iconKey?: HubButtonIconKey;
  badgeText?: string;
  targetRoute?: HubButtonConfig['targetRoute'];
  treeMode?: 'test_series' | 'active_recall';
  rootNodeId?: string;
  btnPublished?: boolean;
}

const VALID_ICONS = new Set<HubButtonIconKey>([
  'brain',
  'target',
  'layers',
  'book',
  'sparkles',
  'trophy',
  'award',
  'compass',
  'calendar',
  'zap',
]);

const VALID_TARGETS = new Set<HubButtonTargetType>([
  'active_recall',
  'test_series',
  'custom_tree',
  'route',
]);

function decodeHubButtonDoc(
  docId: string,
  data: Record<string, unknown>
): HubButtonConfig | null {
  if (
    data.parentId !== HUB_BUTTONS_PARENT_ID &&
    data.sectionTag !== HUB_BUTTONS_SECTION_TAG
  ) {
    return null;
  }

  const prompts = Array.isArray(data.mainsPrompts) ? data.mainsPrompts : [];
  const meta = (
    prompts[0] && typeof prompts[0] === 'object' ? prompts[0] : {}
  ) as HubButtonCarrierMeta;

  const targetType: HubButtonTargetType = VALID_TARGETS.has(
    meta.targetType as HubButtonTargetType
  )
    ? (meta.targetType as HubButtonTargetType)
    : 'custom_tree';

  const iconKey: HubButtonIconKey = VALID_ICONS.has(meta.iconKey as HubButtonIconKey)
    ? (meta.iconKey as HubButtonIconKey)
    : targetType === 'active_recall'
      ? 'brain'
      : targetType === 'test_series'
        ? 'target'
        : 'layers';

  const treeMode: 'test_series' | 'active_recall' =
    meta.treeMode === 'active_recall' || targetType === 'active_recall'
      ? 'active_recall'
      : 'test_series';

  const defaultRoot =
    targetType === 'active_recall'
      ? 'active_recall_root'
      : targetType === 'test_series'
        ? 'upsc_board'
        : `custom_root_${docId}`;

  return {
    id: docId,
    title: typeof data.title === 'string' && data.title.trim() ? data.title : 'Explore',
    subtitle: typeof data.description === 'string' ? data.description : '',
    badgeText: typeof meta.badgeText === 'string' ? meta.badgeText : '',
    iconKey,
    targetType,
    targetRoute: meta.targetRoute,
    treeMode,
    rootNodeId:
      typeof meta.rootNodeId === 'string' && meta.rootNodeId.trim()
        ? meta.rootNodeId.trim()
        : defaultRoot,
    isPublished:
      typeof meta.btnPublished === 'boolean'
        ? meta.btnPublished
        : data.isPublished !== false,
    sortOrder:
      typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
        ? data.sortOrder
        : 1,
    createdAt: data.createdAt as HubButtonConfig['createdAt'],
    updatedAt: data.updatedAt as HubButtonConfig['updatedAt'],
  };
}

function buildHubButtonDocPayload(
  btn: Omit<HubButtonConfig, 'createdAt' | 'updatedAt'>,
  cleanId: string,
  existingCreatedAt?: unknown
): Record<string, unknown> {
  const safeTitle = (btn.title || 'Button').trim().slice(0, 120);
  const titleFinal = safeTitle.length >= 2 ? safeTitle : 'Explore';
  const rootNodeId =
    btn.targetType === 'active_recall'
      ? 'active_recall_root'
      : btn.targetType === 'test_series'
        ? 'upsc_board'
        : (btn.rootNodeId || `custom_root_${cleanId}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

  return {
    id: cleanId,
    nodeType: 'category',
    parentId: HUB_BUTTONS_PARENT_ID,
    title: titleFinal,
    shortCode: titleFinal.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16) || 'HUB',
    description: (btn.subtitle || '').trim().slice(0, 240),
    sectionTag: HUB_BUTTONS_SECTION_TAG,
    isPublished: true,
    sortOrder: Math.max(0, Math.min(10000, Math.round(Number(btn.sortOrder) || 1))),
    mainsPrompts: [
      {
        kind: 'hub_button_v1',
        targetType: btn.targetType,
        iconKey: btn.iconKey,
        badgeText: (btn.badgeText || '').trim().slice(0, 32),
        ...(btn.targetRoute ? { targetRoute: btn.targetRoute } : {}),
        treeMode: btn.treeMode || (btn.targetType === 'active_recall' ? 'active_recall' : 'test_series'),
        rootNodeId,
        btnPublished: Boolean(btn.isPublished),
      },
    ],
    createdAt: existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function subscribeToHubButtons(
  includeHidden: boolean,
  onData: (buttons: HubButtonConfig[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, HUB_BUTTONS_COLLECTION),
    where('parentId', '==', HUB_BUTTONS_PARENT_ID),
    limit(60)
  );

  return onSnapshot(
    q,
    (snap) => {
      const decoded = snap.docs
        .map((d) => decodeHubButtonDoc(d.id, d.data() as Record<string, unknown>))
        .filter((b): b is HubButtonConfig => Boolean(b))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));

      if (decoded.length === 0) {
        onData(DEFAULT_HUB_BUTTONS);
        return;
      }

      const resolved = includeHidden ? decoded : decoded.filter((b) => b.isPublished);
      if (!includeHidden && resolved.length > 0) {
        saveLocalSnapshot(LOCAL_CLOUD_KEYS.HUB_BUTTONS_PUB, resolved);
      }
      onData(resolved);
    },
    (error) => {
      try {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `${HUB_BUTTONS_COLLECTION}?parentId=${HUB_BUTTONS_PARENT_ID}`
        );
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function saveHubButton(
  btn: Omit<HubButtonConfig, 'createdAt' | 'updatedAt'>
): Promise<string> {
  const cleanId = btn.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!cleanId) {
    throw new Error('Invalid button ID.');
  }

  const ref = doc(db, HUB_BUTTONS_COLLECTION, cleanId);
  try {
    const existingSnap = await getDoc(ref);
    const existingCreatedAt = existingSnap.exists()
      ? existingSnap.data()?.createdAt
      : undefined;
    const payload = buildHubButtonDocPayload(btn, cleanId, existingCreatedAt);
    await setDoc(ref, payload);

    // If this is a custom Test Series tree button, ensure its dedicated board root exists
    if (btn.targetType === 'custom_tree' && btn.treeMode !== 'active_recall') {
      const rootId =
        (btn.rootNodeId || `custom_root_${cleanId}`)
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 120);
      const boardRef = doc(db, HUB_BUTTONS_COLLECTION, rootId);
      const existingBoard = await getDoc(boardRef);
      await setDoc(boardRef, {
        id: rootId,
        nodeType: 'board',
        parentId: '',
        title: (btn.title || 'Custom Section').trim().slice(0, 120),
        shortCode: (btn.title || 'SEC').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16) || 'SEC',
        description: (btn.subtitle || '').trim().slice(0, 360),
        isPublished: true,
        sortOrder: 0,
        createdAt: existingBoard.exists() ? existingBoard.data()?.createdAt ?? serverTimestamp() : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return cleanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${HUB_BUTTONS_COLLECTION}/${cleanId}`);
    return cleanId;
  }
}

export async function deleteHubButton(buttonId: string): Promise<void> {
  const cleanId = buttonId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!cleanId) return;
  try {
    await deleteDoc(doc(db, HUB_BUTTONS_COLLECTION, cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${HUB_BUTTONS_COLLECTION}/${cleanId}`);
  }
}

export async function deleteCustomHubButtonWithBoard(
  button: HubButtonConfig
): Promise<void> {
  const cleanId = button.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!cleanId) return;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, HUB_BUTTONS_COLLECTION, cleanId));
    if (
      button.targetType === 'custom_tree' &&
      button.treeMode !== 'active_recall' &&
      button.rootNodeId &&
      button.rootNodeId.startsWith('custom_root_')
    ) {
      batch.delete(doc(db, HUB_BUTTONS_COLLECTION, button.rootNodeId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${HUB_BUTTONS_COLLECTION}/${cleanId}`);
  }
}

export async function reorderHubButtons(orderedIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(orderedIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  try {
    const batch = writeBatch(db);
    uniqueIds.forEach((id, idx) => {
      batch.update(doc(db, HUB_BUTTONS_COLLECTION, id), {
        sortOrder: idx + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, HUB_BUTTONS_COLLECTION);
  }
}

export async function seedDefaultHubButtons(): Promise<number> {
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, HUB_BUTTONS_COLLECTION),
        where('parentId', '==', HUB_BUTTONS_PARENT_ID),
        limit(60)
      )
    );
    const createdById = new Map<string, unknown>(
      existingSnap.docs.map((d) => [d.id, d.data()?.createdAt])
    );
    const batch = writeBatch(db);
    let written = 0;
    for (const btn of DEFAULT_HUB_BUTTONS) {
      const ref = doc(db, HUB_BUTTONS_COLLECTION, btn.id);
      batch.set(ref, buildHubButtonDocPayload(btn, btn.id, createdById.get(btn.id)));
      written += 1;
    }
    await batch.commit();
    return written;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, HUB_BUTTONS_COLLECTION);
    return 0;
  }
}

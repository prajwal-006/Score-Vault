import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  SupportQueryCategory,
  SupportQueryStatus,
  SupportQueryTicket,
} from '../types/platform';

export const SUPPORT_QUERY_CATEGORY_LABELS: Record<SupportQueryCategory, string> = {
  course_payment: 'Course / Payment Query',
  test_technical: 'Test / Technical Issue',
  general: 'General Query',
  other: 'Other',
};

export const SUPPORT_QUERY_STATUS_LABELS: Record<SupportQueryStatus, string> = {
  open: 'Open',
  in_review: 'In Review',
  resolved: 'Resolved',
};

function generateReferenceId(): string {
  const num = 1000 + Math.floor(Math.random() * 9000);
  return `#SV-${num}`;
}

export async function submitSupportQuery(input: {
  category: SupportQueryCategory;
  message: string;
  contactInfo?: string;
}): Promise<{ id: string; referenceId: string }> {
  const cleanMessage = input.message.trim().slice(0, 1500);
  if (cleanMessage.length < 5) {
    throw new Error('Please describe your query in at least 5 characters.');
  }

  const cleanContact = (input.contactInfo || '').trim().slice(0, 200);
  const currentUid = auth.currentUser?.uid || '';
  const queryId = `qry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const referenceId = generateReferenceId();

  const payload = {
    id: queryId,
    referenceId,
    category: input.category,
    message: cleanMessage,
    contactInfo: cleanContact,
    userId: currentUid.slice(0, 128),
    status: 'open' as SupportQueryStatus,
    adminNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'support_queries', queryId), payload);
    return { id: queryId, referenceId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `support_queries/${queryId}`);
  }
}

export function subscribeToSupportQueries(
  onChange: (tickets: SupportQueryTicket[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'support_queries'),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as SupportQueryTicket),
        id: d.id,
      }));
      onChange(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'support_queries');
    }
  );
}

export async function updateSupportQueryTicket(
  queryId: string,
  updates: {
    status: SupportQueryStatus;
    adminNote: string;
    resolvedBy?: string;
  }
): Promise<void> {
  const cleanNote = updates.adminNote.trim().slice(0, 1500);
  const cleanResolvedBy = (updates.resolvedBy || auth.currentUser?.email || '').trim().slice(0, 200);

  try {
    await updateDoc(doc(db, 'support_queries', queryId), {
      status: updates.status,
      adminNote: cleanNote,
      resolvedBy: cleanResolvedBy,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `support_queries/${queryId}`);
  }
}

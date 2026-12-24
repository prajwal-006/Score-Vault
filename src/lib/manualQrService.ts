import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { adminGrantPricingPlanToUser } from './pricingService';
import type {
  CouponCode,
  ManualQrVerificationRequest,
  PricingPlan,
  UserProfile,
} from '../types/platform';

function toMillisSafe(ts?: { toMillis?: () => number } | null): number {
  if (!ts || typeof ts.toMillis !== 'function') return 0;
  try {
    return ts.toMillis();
  } catch {
    return 0;
  }
}

/**
 * Compresses an uploaded QR code image file cleanly into a crisp scannable
 * data URL (< 200 KB) suitable for direct storage in Firestore site settings.
 */
export async function compressQrImageToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload a valid PNG, JPG, or WebP QR code image.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image is too large (max 10 MB).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the uploaded QR image.'));
      el.src = bitmapUrl;
    });

    const maxSide = 600;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(64, Math.round((img.width || 300) * scale));
    const height = Math.max(64, Math.round((img.height || 300) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas unavailable to process QR image.');
    }

    // Crisp white canvas background so transparent PNG QR codes stay scannable
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer lossless PNG if compact; fallback to high-quality WebP/JPEG for heavy photos
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 260000) {
      dataUrl = canvas.toDataURL('image/webp', 0.9);
    }
    if (dataUrl.length > 260000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    }
    if (dataUrl.length > 340000) {
      throw new Error('QR image is still too dense after compression. Please crop closely around the QR square.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export async function submitManualQrVerification(params: {
  profile: UserProfile;
  plan: PricingPlan;
  utrReference: string;
  originalAmountInr: number;
  finalAmountInr: number;
  couponCode?: string;
  couponDiscountInr?: number;
  walletPointsUsedInr?: number;
}): Promise<string> {
  const cleanUtr = params.utrReference.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (cleanUtr.length < 4) {
    throw new Error('Please enter a valid UTR / Transaction Reference ID (at least 4 characters).');
  }

  const reqId = `qr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const payload: Record<string, unknown> = {
    id: reqId,
    userUid: params.profile.uid,
    userEmail: (params.profile.email || '').trim().slice(0, 200),
    userName: (params.profile.displayName || params.profile.email?.split('@')[0] || 'Student')
      .trim()
      .slice(0, 100),
    planId: params.plan.id.trim().slice(0, 100),
    planTitle: params.plan.title.trim().slice(0, 120),
    originalAmountInr: Math.max(0, Math.min(100000, Math.round(params.originalAmountInr))),
    finalAmountInr: Math.max(0, Math.min(100000, Math.round(params.finalAmountInr))),
    utrReference: cleanUtr,
    status: 'pending',
    adminNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.profile.username && params.profile.username.trim()) {
    payload.username = params.profile.username.trim().slice(0, 40);
  }
  if (params.couponCode && params.couponCode.trim()) {
    payload.couponCode = params.couponCode.trim().toUpperCase().slice(0, 32);
  }
  if (typeof params.couponDiscountInr === 'number' && params.couponDiscountInr > 0) {
    payload.couponDiscountInr = Math.min(100000, Math.round(params.couponDiscountInr));
  }
  if (typeof params.walletPointsUsedInr === 'number' && params.walletPointsUsedInr > 0) {
    payload.walletPointsUsedInr = Math.min(100000, Math.round(params.walletPointsUsedInr));
  }

  try {
    await setDoc(doc(db, 'manual_qr_verifications', reqId), payload);
    return reqId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `manual_qr_verifications/${reqId}`);
  }
}

export function subscribeToMyQrVerifications(
  uid: string,
  onData: (items: ManualQrVerificationRequest[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'manual_qr_verifications'),
    where('userUid', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ ...(d.data() as ManualQrVerificationRequest), id: d.id }))
        .sort((a, b) => toMillisSafe(b.createdAt) - toMillisSafe(a.createdAt));
      onData(list);
    },
    () => onData([])
  );
}

export function subscribeToAllQrVerificationsAdmin(
  onData: (items: ManualQrVerificationRequest[]) => void
): Unsubscribe {
  const q = query(collection(db, 'manual_qr_verifications'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const rank = (s: ManualQrVerificationRequest['status']) =>
        s === 'pending' ? 0 : s === 'approved' ? 1 : 2;
      const list = snap.docs
        .map((d) => ({ ...(d.data() as ManualQrVerificationRequest), id: d.id }))
        .sort((a, b) => {
          const rDiff = rank(a.status) - rank(b.status);
          if (rDiff !== 0) return rDiff;
          return toMillisSafe(b.createdAt) - toMillisSafe(a.createdAt);
        });
      onData(list);
    },
    () => onData([])
  );
}

export async function approveManualQrVerificationAdmin(params: {
  request: ManualQrVerificationRequest;
  targetUser: UserProfile;
  plan: PricingPlan;
  adminUid: string;
  adminEmail: string;
  coupons?: CouponCode[];
  adminNote?: string;
}): Promise<void> {
  // 1. Immediately unlock the selected pass in the user's active_passes & profile
  await adminGrantPricingPlanToUser({
    targetUser: params.targetUser,
    plan: params.plan,
  });

  // 2. Honor wallet points deduction if recorded on the verification request
  const walletUsed = Math.max(0, Math.round(params.request.walletPointsUsedInr || 0));
  if (walletUsed > 0) {
    try {
      await updateDoc(doc(db, 'users', params.targetUser.uid), {
        walletSpentInr: increment(walletUsed),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Wallet deduction failure is non-fatal when pass unlock already succeeded
    }
  }

  // 3. Honor coupon usage count if a valid coupon code was applied
  if (params.request.couponCode && params.coupons && params.coupons.length > 0) {
    const codeUpper = params.request.couponCode.trim().toUpperCase();
    const matchedCoupon = params.coupons.find((c) => c.code.trim().toUpperCase() === codeUpper);
    if (matchedCoupon) {
      try {
        await updateDoc(doc(db, 'coupons', matchedCoupon.id), {
          usedCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Coupon usage increment failure is non-fatal when pass unlock already succeeded
      }
    }
  }

  // 4. Mark verification request approved
  try {
    await updateDoc(doc(db, 'manual_qr_verifications', params.request.id), {
      status: 'approved',
      adminNote: (params.adminNote || 'Payment verified & pass unlocked.').trim().slice(0, 500),
      grantedByUid: params.adminUid.slice(0, 128),
      grantedByEmail: params.adminEmail.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `manual_qr_verifications/${params.request.id}`
    );
  }
}

export async function rejectManualQrVerificationAdmin(params: {
  requestId: string;
  adminNote: string;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'manual_qr_verifications', params.requestId), {
      status: 'rejected',
      adminNote: (params.adminNote || 'Payment reference could not be verified.').trim().slice(0, 500),
      grantedByUid: params.adminUid.slice(0, 128),
      grantedByEmail: params.adminEmail.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `manual_qr_verifications/${params.requestId}`
    );
  }
}

export async function deleteManualQrVerificationAdmin(requestId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'manual_qr_verifications', requestId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `manual_qr_verifications/${requestId}`
    );
  }
}

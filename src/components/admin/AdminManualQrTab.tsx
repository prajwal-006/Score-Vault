import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { doc, getDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  Copy,
  ImagePlus,
  Loader2,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { FIXED_BANKING_PRICING_PLANS } from '../../data/scoreVaultCatalog';
import { auth, db } from '../../lib/firebase';
import { saveSiteSettings } from '../../lib/platformService';
import { adminGrantPricingPlanToUser } from '../../lib/pricingService';
import {
  approveManualQrVerificationAdmin,
  compressQrImageToDataUrl,
  deleteManualQrVerificationAdmin,
  rejectManualQrVerificationAdmin,
  subscribeToAllQrVerificationsAdmin,
} from '../../lib/manualQrService';
import type {
  AdminAccessContext,
  CouponCode,
  ManualQrVerificationRequest,
  PricingPlan,
  SiteSettings,
  UserProfile,
} from '../../types/platform';

interface AdminManualQrTabProps {
  siteSettings: SiteSettings;
  adminAccess: AdminAccessContext;
  users: UserProfile[];
  pricingPlans: PricingPlan[];
  coupons: CouponCode[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  embeddedMode?: boolean;
}

function formatDateTime(ts?: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  try {
    return ts.toDate().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recent';
  }
}

export function AdminManualQrTab({
  siteSettings,
  adminAccess,
  users,
  pricingPlans,
  coupons,
  onNotify,
  embeddedMode = false,
}: AdminManualQrTabProps) {
  const [requests, setRequests] = useState<ManualQrVerificationRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<'pending' | 'all' | 'approved' | 'rejected'>(
    'pending'
  );
  const [searchReq, setSearchReq] = useState('');

  // QR config form state
  const [qrEnabled, setQrEnabled] = useState(Boolean(siteSettings.manualQrModeEnabled));
  const [qrImage, setQrImage] = useState(siteSettings.manualQrImageDataUrl || '');
  const [payeeName, setPayeeName] = useState(
    siteSettings.manualQrPayeeName || 'SCORE VAULT · Varijakshi K'
  );
  const [upiId, setUpiId] = useState(siteSettings.manualQrUpiId || '');
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Action busy state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Direct manual grant state
  const [directUserQuery, setDirectUserQuery] = useState('');
  const [selectedUserUid, setSelectedUserUid] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState(FIXED_BANKING_PRICING_PLANS[0].id);
  const [grantingDirect, setGrantingDirect] = useState(false);

  useEffect(() => {
    setQrEnabled(Boolean(siteSettings.manualQrModeEnabled));
    setQrImage(siteSettings.manualQrImageDataUrl || '');
    setPayeeName(siteSettings.manualQrPayeeName || 'SCORE VAULT · Varijakshi K');
    setUpiId(siteSettings.manualQrUpiId || '');
  }, [
    siteSettings.manualQrModeEnabled,
    siteSettings.manualQrImageDataUrl,
    siteSettings.manualQrPayeeName,
    siteSettings.manualQrUpiId,
  ]);

  useEffect(() => {
    const cleanUpi = upiId.trim();
    if (!cleanUpi || qrImage) {
      setPreviewQrDataUrl('');
      return;
    }
    let active = true;
    const params = new URLSearchParams({
      pa: cleanUpi,
      pn: (payeeName.trim() || 'SCORE VAULT').slice(0, 48),
      cu: 'INR',
    });
    void QRCode.toDataURL(`upi://pay?${params.toString()}`, {
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setPreviewQrDataUrl(url);
      })
      .catch(() => {
        if (active) setPreviewQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiId, payeeName, qrImage]);

  useEffect(() => {
    return subscribeToAllQrVerificationsAdmin(setRequests);
  }, []);

  const allPlans = useMemo<PricingPlan[]>(() => {
    const map = new Map<string, PricingPlan>();
    FIXED_BANKING_PRICING_PLANS.forEach((p) => map.set(p.id, p));
    pricingPlans.forEach((p) => {
      map.set(p.id, p);
    });
    return Array.from(map.values()).sort((a, b) => a.sortOrder - b.sortOrder || a.priceINR - b.priceINR);
  }, [pricingPlans]);

  const userByUid = useMemo(() => {
    const m = new Map<string, UserProfile>();
    users.forEach((u) => m.set(u.uid, u));
    return m;
  }, [users]);

  const matchingDirectUsers = useMemo(() => {
    const q = directUserQuery.trim().toLowerCase();
    if (!q) return users.slice(0, 8);
    return users
      .filter((u) =>
        `${u.displayName} ${u.email} ${u.username || ''}`.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [users, directUserQuery]);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = searchReq.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const hay = `${r.userName} ${r.userEmail} ${r.username || ''} ${r.planTitle} ${r.utrReference} ${r.couponCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, statusFilter, searchReq]);

function formatAdminError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || '';
  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // fall through
    }
  }
  return raw || fallback;
}

  const handleToggleMode = async (next: boolean) => {
    setQrEnabled(next);
    setSavingConfig(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: next,
        manualQrImageDataUrl: qrImage,
        manualQrPayeeName: payeeName,
        manualQrUpiId: upiId,
      });
      onNotify(
        next
          ? 'Manual QR & User Verification Mode enabled. Pass purchases now route through QR verification.'
          : 'Manual QR Mode disabled. Pass purchases now route directly through automated Razorpay checkout.'
      );
    } catch (err) {
      setQrEnabled(!next);
      onNotify(formatAdminError(err, 'Failed to toggle Manual QR mode.'), 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleQrFileSelected = async (file: File | null) => {
    if (!file) return;
    setUploadingQr(true);
    try {
      const dataUrl = await compressQrImageToDataUrl(file);
      setQrImage(dataUrl);
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: qrEnabled,
        manualQrImageDataUrl: dataUrl,
        manualQrPayeeName: payeeName,
        manualQrUpiId: upiId,
      });
      onNotify('Payment QR code uploaded and saved.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Could not upload QR code.'), 'error');
    } finally {
      setUploadingQr(false);
    }
  };

  const handleSavePaymentDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: qrEnabled,
        manualQrImageDataUrl: qrImage,
        manualQrPayeeName: payeeName.trim(),
        manualQrUpiId: upiId.trim(),
      });
      onNotify('Payment QR details saved.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Failed to save payment details.'), 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApproveRequest = async (req: ManualQrVerificationRequest) => {
    const plan = allPlans.find((p) => p.id === req.planId);
    if (!plan) {
      onNotify('Selected pass not found in catalog.', 'error');
      return;
    }
    setBusyId(req.id);
    try {
      let targetUser = userByUid.get(req.userUid);
      if (!targetUser) {
        const snap = await getDoc(doc(db, 'users', req.userUid));
        if (snap.exists()) {
          targetUser = { ...(snap.data() as UserProfile), uid: snap.id };
        }
      }
      if (!targetUser) {
        onNotify('Student account record could not be loaded.', 'error');
        return;
      }
      await approveManualQrVerificationAdmin({
        request: req,
        targetUser,
        plan,
        adminUid: auth.currentUser?.uid || adminAccess.email || 'admin',
        adminEmail: adminAccess.email,
        coupons,
      });
      onNotify(`Granted ${plan.title} to ${targetUser.displayName || targetUser.email}.`);
    } catch (err) {
      onNotify(formatAdminError(err, 'Failed to grant access.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (reqId: string) => {
    setBusyId(reqId);
    try {
      await rejectManualQrVerificationAdmin({
        requestId: reqId,
        adminNote: rejectReason.trim() || 'UTR could not be matched with payment.',
        adminUid: auth.currentUser?.uid || adminAccess.email || 'admin',
        adminEmail: adminAccess.email,
      });
      setRejectingId(null);
      setRejectReason('');
      onNotify('Verification request marked rejected.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Failed to reject request.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRequest = async (reqId: string) => {
    setBusyId(reqId);
    try {
      await deleteManualQrVerificationAdmin(reqId);
      onNotify('Verification entry deleted.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Could not delete entry.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDirectGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = userByUid.get(selectedUserUid);
    const plan = allPlans.find((p) => p.id === selectedPlanId);
    if (!targetUser || !plan) {
      onNotify('Select both a student and a pass.', 'error');
      return;
    }
    setGrantingDirect(true);
    try {
      await adminGrantPricingPlanToUser({ targetUser, plan });
      onNotify(`Unlocked ${plan.title} for ${targetUser.displayName || targetUser.email}.`);
      setSelectedUserUid('');
      setDirectUserQuery('');
    } catch (err) {
      onNotify(formatAdminError(err, 'Failed to grant pass.'), 'error');
    } finally {
      setGrantingDirect(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Master Mode Toggle Card (hidden when embedded in unified Payments & QR page) */}
      {!embeddedMode && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                qrEnabled
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Manual QR &amp; User Verification Mode
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    qrEnabled
                      ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {qrEnabled ? 'ON · QR Verification Active' : 'OFF · Automated Razorpay Active'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {qrEnabled
                  ? 'Pass checkout shows your uploaded QR code and collects UTR verification requests.'
                  : 'Manual QR flow is hidden; pass purchases route directly through Razorpay checkout.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={qrEnabled}
            disabled={savingConfig}
            onClick={() => void handleToggleMode(!qrEnabled)}
            className={`relative inline-flex h-8 w-16 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              qrEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform ${
                qrEnabled ? 'translate-x-9' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      )}

      {/* QR Code Upload + Direct Grant Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Payment QR Code & Payee Settings */}
        <form
          onSubmit={(e) => void handleSavePaymentDetails(e)}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Payment QR Code &amp; UPI Details
            </h3>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleQrFileSelected(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              disabled={uploadingQr}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer"
            >
              {uploadingQr ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" />
              )}
              {qrImage ? 'Replace QR' : 'Upload QR'}
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            <div className="w-36 h-36 rounded-2xl bg-white border border-slate-200 flex items-center justify-center p-2 shrink-0 overflow-hidden">
              {qrImage || previewQrDataUrl ? (
                <img
                  src={qrImage || previewQrDataUrl}
                  alt="Payment QR Preview"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-center text-slate-400 space-y-1">
                  <QrCode className="w-7 h-7 mx-auto opacity-50" />
                  <p className="text-[11px]">Enter UPI ID or upload QR</p>
                </div>
              )}
            </div>

            <div className="flex-1 w-full space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Payee Display Name
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="SCORE VAULT · Varijakshi K"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  UPI ID (Optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="merchant@upi"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingConfig ? 'Saving...' : 'Save Details'}
                </button>
                {qrImage && (
                  <button
                    type="button"
                    onClick={() => setQrImage('')}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                  >
                    Clear QR
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2">
            {FIXED_BANKING_PRICING_PLANS.map((p) => (
              <div
                key={p.id}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {p.title}
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                  ₹{p.priceINR.toLocaleString('en-IN')}
                </span>
              </div>
            ))}
          </div>
        </form>

        {/* Direct Grant Access / Add User */}
        <form
          onSubmit={(e) => void handleDirectGrant(e)}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Direct Grant Access / Add User
            </h3>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Find Student (Email, Name, or @username)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={directUserQuery}
                  onChange={(e) => setDirectUserQuery(e.target.value)}
                  placeholder="Search registered student..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                />
              </div>
              <div className="mt-2 max-h-32 overflow-y-auto space-y-1 pr-1">
                {matchingDirectUsers.map((u) => {
                  const chosen = selectedUserUid === u.uid;
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => setSelectedUserUid(u.uid)}
                      className={`w-full px-3 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        chosen
                          ? 'bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-500 text-emerald-900 dark:text-emerald-200'
                          : 'bg-slate-50 dark:bg-slate-950/60 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="font-semibold truncate">{u.displayName || 'Student'}</span>
                      <span className="font-mono text-[11px] opacity-75 truncate">{u.email}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Select Pass to Unlock
              </label>
              <select
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
              >
                {allPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} — ₹{p.priceINR.toLocaleString('en-IN')} ({p.validityDays} days)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={!selectedUserUid || grantingDirect}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {grantingDirect ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            {grantingDirect ? 'Unlocking Pass...' : 'Grant Access / Add User'}
          </button>
        </form>
      </div>

      {/* Verification Requests Inbox */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs overflow-x-auto max-w-full">
            {(
              [
                { id: 'pending', label: `Pending (${pendingCount})` },
                { id: 'all', label: `All (${requests.length})` },
                { id: 'approved', label: 'Approved' },
                { id: 'rejected', label: 'Rejected' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchReq}
              onChange={(e) => setSearchReq(e.target.value)}
              placeholder="Search UTR, email, pass..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {filteredRequests.length === 0 ? (
            <div className="p-10 text-center space-y-1.5">
              <QrCode className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                No verification requests in this view
              </p>
            </div>
          ) : (
            filteredRequests.map((req) => {
              const isBusy = busyId === req.id;
              return (
                <div key={req.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {req.userName}
                        </span>
                        {req.username && (
                          <span className="font-mono text-slate-500">@{req.username}</span>
                        )}
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {req.userEmail}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            req.status === 'approved'
                              ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : req.status === 'rejected'
                              ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {req.status === 'approved' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : req.status === 'rejected' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {req.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {req.planTitle}
                        </span>
                        <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          Paid: ₹{req.finalAmountInr.toLocaleString('en-IN')}
                        </span>
                        {req.couponCode && (
                          <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                            Coupon: {req.couponCode} (-₹{req.couponDiscountInr || 0})
                          </span>
                        )}
                        {req.walletPointsUsedInr ? (
                          <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                            Points: -₹{req.walletPointsUsedInr}
                          </span>
                        ) : null}
                        <span className="inline-flex items-center gap-1 font-mono bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                          UTR: {req.utrReference}
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(req.utrReference);
                              onNotify('UTR copied.');
                            }}
                            aria-label="Copy UTR"
                            className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {formatDateTime(req.createdAt)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {req.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveRequest(req)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5" />
                            )}
                            Grant Access / Add User
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingId(rejectingId === req.id ? null : req.id);
                              setRejectReason('');
                            }}
                            className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-bold cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteRequest(req.id)}
                        title="Delete request"
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {rejectingId === req.id && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Reason (e.g. UTR not found in bank statement)"
                        className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRejectRequest(req.id)}
                        className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

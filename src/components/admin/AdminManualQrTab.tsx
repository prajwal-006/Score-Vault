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
  Zap,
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
import { DoubleConfirmModal, useDoubleConfirm } from './DoubleConfirmModal';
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

type QrPanelTab = 'queue' | 'setup' | 'grant';

function formatDateTime(ts?: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  try {
    return ts.toDate().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recent';
  }
}

function formatAdminError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || '';
  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed.error) return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
    } catch {
      // fall through
    }
  }
  return raw || fallback;
}

function buildFallbackPlan(req: ManualQrVerificationRequest): PricingPlan {
  return {
    id: req.planId || `plan_${Date.now()}`,
    title: req.planTitle || 'Score Vault Pass',
    description: '',
    priceINR: Math.max(0, Math.round(req.originalAmountInr || req.finalAmountInr || 0)),
    validityDays: 365,
    isActive: true,
    sortOrder: 99,
    passType: 'all_access',
    accessScope: {
      isAllAccess: true,
      allowedCategories: [],
      allowedExams: [],
    },
  };
}

export function AdminManualQrTab({
  siteSettings,
  adminAccess,
  users,
  pricingPlans,
  coupons,
  onNotify,
}: AdminManualQrTabProps) {
  const [requests, setRequests] = useState<ManualQrVerificationRequest[]>([]);
  const hasQrConfigured = Boolean(
    siteSettings.manualQrImageDataUrl?.trim() || siteSettings.manualQrUpiId?.trim()
  );
  const [activeTab, setActiveTab] = useState<QrPanelTab>(hasQrConfigured ? 'queue' : 'setup');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'all' | 'approved' | 'rejected'>(
    'pending'
  );
  const [searchReq, setSearchReq] = useState('');

  // Gateway config state (single home for Razorpay & QR ON/OFF)
  const [razorpayConfigured, setRazorpayConfigured] = useState<boolean | null>(null);
  const [qrEnabled, setQrEnabled] = useState(Boolean(siteSettings.manualQrModeEnabled));
  const [razorpayEnabled, setRazorpayEnabled] = useState(siteSettings.razorpayEnabled !== false);
  const [qrImage, setQrImage] = useState(siteSettings.manualQrImageDataUrl || '');
  const [payeeName, setPayeeName] = useState(siteSettings.manualQrPayeeName || 'Score Vault');
  const [upiId, setUpiId] = useState(siteSettings.manualQrUpiId || '');
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingGateway, setSavingGateway] = useState<'qr' | 'razorpay' | null>(null);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Action busy state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const { doubleConfirmRequest, requestDoubleConfirm, closeDoubleConfirm } = useDoubleConfirm();

  // Direct grant state
  const [directUserQuery, setDirectUserQuery] = useState('');
  const [selectedUserUid, setSelectedUserUid] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState(FIXED_BANKING_PRICING_PLANS[0].id);
  const [grantingDirect, setGrantingDirect] = useState(false);

  useEffect(() => {
    setQrEnabled(Boolean(siteSettings.manualQrModeEnabled));
    setRazorpayEnabled(siteSettings.razorpayEnabled !== false);
    setQrImage(siteSettings.manualQrImageDataUrl || '');
    setPayeeName(siteSettings.manualQrPayeeName || 'Score Vault');
    setUpiId(siteSettings.manualQrUpiId || '');
  }, [
    siteSettings.manualQrModeEnabled,
    siteSettings.razorpayEnabled,
    siteSettings.manualQrImageDataUrl,
    siteSettings.manualQrPayeeName,
    siteSettings.manualQrUpiId,
  ]);

  useEffect(() => {
    let active = true;
    void fetch('/api/payments/config')
      .then((r) => r.json())
      .then((d: { razorpayConfigured?: boolean }) => {
        if (active) setRazorpayConfigured(Boolean(d.razorpayConfigured));
      })
      .catch(() => {
        if (active) setRazorpayConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const cleanUpi = upiId.trim();
    if (!cleanUpi || qrImage) {
      setPreviewQrDataUrl('');
      return;
    }
    let active = true;
    const params = new URLSearchParams({
      pa: cleanUpi,
      pn: (payeeName.trim() || 'Score Vault').slice(0, 48),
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
    pricingPlans.forEach((p) => map.set(p.id, p));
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
      .filter((u) => `${u.displayName} ${u.email} ${u.username || ''}`.toLowerCase().includes(q))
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

  const handleToggleQr = async () => {
    if (savingGateway) return;
    const nextQr = !qrEnabled;
    const nextRzp = nextQr ? razorpayEnabled : true;
    setSavingGateway('qr');
    try {
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: nextQr,
        razorpayEnabled: nextRzp,
        manualQrImageDataUrl: qrImage,
        manualQrPayeeName: payeeName.trim(),
        manualQrUpiId: upiId.trim(),
      });
      setQrEnabled(nextQr);
      setRazorpayEnabled(nextRzp);
      onNotify(nextQr ? 'QR payment ON.' : 'QR payment OFF.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Could not update QR setting.'), 'error');
    } finally {
      setSavingGateway(null);
    }
  };

  const handleToggleRazorpay = async () => {
    if (savingGateway) return;
    const nextRzp = !razorpayEnabled;
    const nextQr = nextRzp ? qrEnabled : true;
    setSavingGateway('razorpay');
    try {
      await saveSiteSettings({
        ...siteSettings,
        razorpayEnabled: nextRzp,
        manualQrModeEnabled: nextQr,
      });
      setRazorpayEnabled(nextRzp);
      setQrEnabled(nextQr);
      onNotify(
        nextRzp
          ? razorpayConfigured
            ? 'Razorpay ON.'
            : 'Razorpay ON (add keys later).'
          : 'Razorpay OFF. QR stays ON.'
      );
    } catch (err) {
      onNotify(formatAdminError(err, 'Could not update Razorpay setting.'), 'error');
    } finally {
      setSavingGateway(null);
    }
  };

  const handleQrFileSelected = async (file: File | null) => {
    if (!file) return;
    setUploadingQr(true);
    try {
      const dataUrl = await compressQrImageToDataUrl(file);
      const autoEnableQr = razorpayConfigured === false ? true : qrEnabled;
      setQrImage(dataUrl);
      setQrEnabled(autoEnableQr);
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: autoEnableQr,
        manualQrImageDataUrl: dataUrl,
        manualQrPayeeName: payeeName.trim(),
        manualQrUpiId: upiId.trim(),
      });
      onNotify(autoEnableQr && !qrEnabled ? 'QR uploaded & turned ON.' : 'QR saved.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Could not upload QR code.'), 'error');
    } finally {
      setUploadingQr(false);
    }
  };

  const handleClearQr = async () => {
    setSavingConfig(true);
    try {
      setQrImage('');
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: qrEnabled,
        manualQrImageDataUrl: '',
        manualQrPayeeName: payeeName.trim(),
        manualQrUpiId: upiId.trim(),
      });
      onNotify('QR image removed.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Could not remove QR image.'), 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSavePaymentDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const autoEnableQr =
        razorpayConfigured === false && (qrImage.trim() || upiId.trim()) ? true : qrEnabled;
      setQrEnabled(autoEnableQr);
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: autoEnableQr,
        manualQrImageDataUrl: qrImage,
        manualQrPayeeName: payeeName.trim(),
        manualQrUpiId: upiId.trim(),
      });
      onNotify('QR details saved.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Failed to save QR details.'), 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApproveRequest = async (req: ManualQrVerificationRequest) => {
    const plan = allPlans.find((p) => p.id === req.planId) || buildFallbackPlan(req);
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
        onNotify('Student record not found.', 'error');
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
      onNotify(`Approved ${targetUser.displayName || targetUser.email}.`);
    } catch (err) {
      onNotify(formatAdminError(err, 'Approval failed.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (reqId: string) => {
    setBusyId(reqId);
    try {
      await rejectManualQrVerificationAdmin({
        requestId: reqId,
        adminNote: rejectReason.trim() || 'UTR not matched.',
        adminUid: auth.currentUser?.uid || adminAccess.email || 'admin',
        adminEmail: adminAccess.email,
      });
      setRejectingId(null);
      setRejectReason('');
      onNotify('Request rejected.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Reject failed.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRequest = async (reqId: string) => {
    setBusyId(reqId);
    try {
      await deleteManualQrVerificationAdmin(reqId);
      onNotify('Deleted.');
    } catch (err) {
      onNotify(formatAdminError(err, 'Delete failed.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDirectGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = userByUid.get(selectedUserUid);
    const plan = allPlans.find((p) => p.id === selectedPlanId);
    if (!targetUser || !plan) {
      onNotify('Pick student and pass.', 'error');
      return;
    }
    setGrantingDirect(true);
    try {
      await adminGrantPricingPlanToUser({ targetUser, plan });
      onNotify(`Granted ${plan.title}.`);
      setSelectedUserUid('');
      setDirectUserQuery('');
    } catch (err) {
      onNotify(formatAdminError(err, 'Grant failed.'), 'error');
    } finally {
      setGrantingDirect(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Single-Place Payment Gateway Switches */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div
          className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 ${
            qrEnabled
              ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/45 dark:bg-emerald-500/5'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode className={`w-4 h-4 shrink-0 ${qrEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">UPI QR</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {qrEnabled ? 'Active' : 'Off'}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={qrEnabled}
            aria-label="Toggle UPI QR"
            disabled={savingGateway !== null}
            onClick={() => void handleToggleQr()}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
              qrEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            {savingGateway === 'qr' ? (
              <Loader2 className="w-3 h-3 animate-spin mx-auto text-white" />
            ) : (
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                  qrEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            )}
          </button>
        </div>

        <div
          className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 ${
            razorpayEnabled && razorpayConfigured
              ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/45 dark:bg-emerald-500/5'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Zap
              className={`w-4 h-4 shrink-0 ${
                razorpayEnabled && razorpayConfigured
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-400'
              }`}
            />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Razorpay</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {razorpayConfigured === false ? 'Keys pending' : razorpayEnabled ? 'Active' : 'Off'}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={razorpayEnabled}
            aria-label="Toggle Razorpay"
            disabled={savingGateway !== null}
            onClick={() => void handleToggleRazorpay()}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
              razorpayEnabled ? 'bg-slate-900 dark:bg-[#FACC15]' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            {savingGateway === 'razorpay' ? (
              <Loader2 className="w-3 h-3 animate-spin mx-auto text-white dark:text-slate-950" />
            ) : (
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-950 shadow-xs transition-transform ${
                  razorpayEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            )}
          </button>
        </div>
      </div>

      {/* Zero-Scroll 3-Tab Switcher */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs">
        {(
          [
            { id: 'queue', label: pendingCount > 0 ? `Queue (${pendingCount})` : 'Queue' },
            { id: 'setup', label: 'QR Setup' },
            { id: 'grant', label: 'Grant Pass' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`h-8 px-3.5 rounded-lg font-bold cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: QR SETUP */}
      {activeTab === 'setup' && (
        <form
          onSubmit={(e) => void handleSavePaymentDetails(e)}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 max-w-2xl"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">QR Code</h3>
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
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {uploadingQr ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" />
              )}
              {qrImage ? 'Replace' : 'Upload QR'}
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            <div className="w-36 h-36 rounded-2xl bg-white border border-slate-200 flex items-center justify-center p-2 shrink-0 overflow-hidden">
              {qrImage || previewQrDataUrl ? (
                <img
                  src={qrImage || previewQrDataUrl}
                  alt="Payment QR"
                  className="w-full h-full object-contain"
                />
              ) : (
                <QrCode className="w-8 h-8 text-slate-300" />
              )}
            </div>

            <div className="flex-1 w-full space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Payee Name
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="Score Vault"
                  className="w-full h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  UPI ID
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="name@upi"
                  className="w-full h-9 px-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingConfig ? 'Saving…' : 'Save'}
                </button>
                {qrImage && (
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => void handleClearQr()}
                    className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-50"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: DIRECT GRANT PASS */}
      {activeTab === 'grant' && (
        <form
          onSubmit={(e) => void handleDirectGrant(e)}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3.5 max-w-xl"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Grant Pass
          </h3>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={directUserQuery}
              onChange={(e) => setDirectUserQuery(e.target.value)}
              placeholder="Search student..."
              className="w-full h-9 pl-8 pr-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
          </div>

          <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
            {matchingDirectUsers.map((u) => {
              const chosen = selectedUserUid === u.uid;
              return (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => setSelectedUserUid(u.uid)}
                  className={`w-full px-3 py-2 rounded-lg text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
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

          <select
            value={selectedPlanId}
            onChange={(e) => setSelectedPlanId(e.target.value)}
            className="w-full h-9 px-3 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
          >
            {allPlans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} — ₹{p.priceINR.toLocaleString('en-IN')} ({p.validityDays}d)
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={!selectedUserUid || grantingDirect}
            className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {grantingDirect ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            {grantingDirect ? 'Granting…' : 'Grant Pass'}
          </button>
        </form>
      )}

      {/* TAB 3: APPROVAL QUEUE */}
      {activeTab === 'queue' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px] overflow-x-auto max-w-full">
              {(
                [
                  { id: 'pending', label: `Pending (${pendingCount})` },
                  { id: 'approved', label: 'Approved' },
                  { id: 'rejected', label: 'Rejected' },
                  { id: 'all', label: `All (${requests.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchReq}
                onChange={(e) => setSearchReq(e.target.value)}
                placeholder="Search UTR or email..."
                className="w-full h-8 pl-8 pr-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredRequests.length === 0 ? (
              <div className="p-10 text-center space-y-1">
                <QrCode className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  No requests
                </p>
              </div>
            ) : (
              filteredRequests.map((req) => {
                const isBusy = busyId === req.id;
                return (
                  <div key={req.id} className="p-4 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white truncate">
                            {req.userName}
                          </span>
                          <span className="font-mono text-slate-500 dark:text-slate-400 truncate">
                            {req.userEmail}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                              req.status === 'approved'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : req.status === 'rejected'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-amber-700 dark:text-amber-400'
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

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {req.planTitle}
                          </span>
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            ₹{req.finalAmountInr.toLocaleString('en-IN')}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md text-[11px]">
                            {req.utrReference}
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
                              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingId(rejectingId === req.id ? null : req.id);
                                setRejectReason('');
                              }}
                              className="h-8 px-3 rounded-lg border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            requestDoubleConfirm({
                              title: `QR Request (${req.utrReference || req.userName})`,
                              message: `Delete this request from "${req.userName || req.userEmail}"?`,
                              confirmLabel: 'Delete (2/2)',
                              onConfirm: () => handleDeleteRequest(req.id),
                            })
                          }
                          aria-label="Delete request"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {rejectingId === req.id && (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason..."
                          className="flex-1 h-8 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRejectRequest(req.id)}
                          className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirm
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      <DoubleConfirmModal request={doubleConfirmRequest} onClose={closeDoubleConfirm} />
    </div>
  );
}

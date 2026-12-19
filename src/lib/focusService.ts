import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  FocusRoomRecord,
  FocusSubjectTag,
  TestQuestion,
  UpscTreeNode,
  UserStudyStats,
} from '../types/platform';

const LOCAL_STUDY_STATS_KEY = 'sv_focus_study_stats_v1';

export interface CivilServiceQuote {
  text: string;
  author: string;
}

export const CIVIL_SERVICES_QUOTES: CivilServiceQuote[] = [
  {
    text: 'Discipline is quiet. Every uninterrupted hour today compounds into clarity on exam morning.',
    author: 'Score Vault Focus Philosophy',
  },
  {
    text: 'Arise, awake, and stop not until the goal is reached.',
    author: 'Swami Vivekananda',
  },
  {
    text: 'Small, steady chapters read with complete presence defeat frantic last-month revision.',
    author: 'Civil Services Preparation Maxim',
  },
  {
    text: 'The future depends on what you do today — calmly, consistently, without distraction.',
    author: 'Inspired by Mahatma Gandhi',
  },
  {
    text: 'Excellence is not an act, but a calm daily habit.',
    author: 'Aristotle',
  },
  {
    text: 'Read slowly enough to understand, revise deeply enough to recall under pressure.',
    author: 'Toppers Study Principle',
  },
];

export function getTodayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayDateKey(now = new Date()): string {
  const prev = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return getTodayDateKey(prev);
}

export function getMondayWeekKey(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return getTodayDateKey(d);
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe < 60) return `${safe}m`;
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins === 0 ? `${hrs}h` : `${hrs}h ${mins}m`;
}

export function createEmptyStudyStats(uid: string, usernameLower = ''): UserStudyStats {
  const todayKey = getTodayDateKey();
  const weekKey = getMondayWeekKey();
  return {
    uid,
    usernameLower: usernameLower.toLowerCase().slice(0, 24),
    todayDateKey: todayKey,
    todayMinutes: 0,
    weekKey,
    weeklyMinutes: 0,
    totalFocusMinutes: 0,
    totalFocusXp: 0,
    focusStreak: 0,
    lastFocusDateKey: '',
    currentFocusSubject: '',
    isFocusingNow: false,
  };
}

export function normalizeStudyStatsForToday(stats: UserStudyStats): UserStudyStats {
  const todayKey = getTodayDateKey();
  const yesterdayKey = getYesterdayDateKey();
  const weekKey = getMondayWeekKey();
  const todayMinutes = stats.todayDateKey === todayKey ? stats.todayMinutes : 0;
  const weeklyMinutes = stats.weekKey === weekKey ? stats.weeklyMinutes : 0;
  const streakStillAlive =
    stats.lastFocusDateKey === todayKey || stats.lastFocusDateKey === yesterdayKey;

  return {
    ...stats,
    todayDateKey: todayKey,
    todayMinutes,
    weekKey,
    weeklyMinutes,
    focusStreak: streakStillAlive ? stats.focusStreak : 0,
  };
}

export function loadLocalStudyStats(uid: string, usernameLower = ''): UserStudyStats {
  const fallback = createEmptyStudyStats(uid || 'guest', usernameLower);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STUDY_STATS_KEY}_${uid || 'guest'}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as UserStudyStats;
    return normalizeStudyStatsForToday({ ...fallback, ...parsed, uid: uid || 'guest' });
  } catch {
    return fallback;
  }
}

export function saveLocalStudyStats(stats: UserStudyStats): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${LOCAL_STUDY_STATS_KEY}_${stats.uid || 'guest'}`,
      JSON.stringify(stats)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchMyStudyStats(
  uid: string,
  usernameLower = ''
): Promise<UserStudyStats> {
  const local = loadLocalStudyStats(uid, usernameLower);
  if (!uid) return local;
  try {
    const snap = await getDoc(doc(db, 'user_study_stats', uid));
    if (!snap.exists()) return local;
    const data = snap.data() as UserStudyStats;
    const normalized = normalizeStudyStatsForToday(data);
    saveLocalStudyStats(normalized);
    return normalized;
  } catch {
    return local;
  }
}

/**
 * Executes ONLY ONE single Firestore write upon full session completion.
 * Awards Focus XP (1 XP per minute), increments daily & weekly study minutes,
 * and updates the learner's Focus Streak.
 */
export async function recordCompletedFocusSession(params: {
  uid: string | null;
  usernameLower: string;
  subject: FocusSubjectTag;
  durationMinutes: number;
  previousStats: UserStudyStats;
}): Promise<{ updatedStats: UserStudyStats; xpAwarded: number; syncedToCloud: boolean }> {
  const minutes = Math.max(1, Math.min(240, Math.round(params.durationMinutes)));
  const xpAwarded = minutes; // 1 Focus XP per completed minute
  const todayKey = getTodayDateKey();
  const yesterdayKey = getYesterdayDateKey();
  const weekKey = getMondayWeekKey();

  const normalizedPrev = normalizeStudyStatsForToday(params.previousStats);
  let nextStreak = normalizedPrev.focusStreak;
  if (normalizedPrev.lastFocusDateKey === todayKey) {
    nextStreak = Math.max(1, normalizedPrev.focusStreak);
  } else if (normalizedPrev.lastFocusDateKey === yesterdayKey) {
    nextStreak = normalizedPrev.focusStreak + 1;
  } else {
    nextStreak = 1;
  }

  const nextStats: UserStudyStats = {
    uid: params.uid || 'guest',
    usernameLower: (params.usernameLower || normalizedPrev.usernameLower || '')
      .toLowerCase()
      .slice(0, 24),
    todayDateKey: todayKey,
    todayMinutes: Math.min(1440, normalizedPrev.todayMinutes + minutes),
    weekKey,
    weeklyMinutes: Math.min(10080, normalizedPrev.weeklyMinutes + minutes),
    totalFocusMinutes: Math.min(1000000, normalizedPrev.totalFocusMinutes + minutes),
    totalFocusXp: Math.min(1000000, normalizedPrev.totalFocusXp + xpAwarded),
    focusStreak: Math.min(5000, nextStreak),
    lastFocusDateKey: todayKey,
    currentFocusSubject: params.subject,
    isFocusingNow: false,
  };

  saveLocalStudyStats(nextStats);

  if (!params.uid) {
    return { updatedStats: nextStats, xpAwarded, syncedToCloud: false };
  }

  try {
    // Strictly 1 single Firestore write upon session completion
    await setDoc(doc(db, 'user_study_stats', params.uid), {
      ...nextStats,
      updatedAt: serverTimestamp(),
    });
    return { updatedStats: nextStats, xpAwarded, syncedToCloud: true };
  } catch (err) {
    console.warn('Focus session cloud sync skipped:', err);
    return { updatedStats: nextStats, xpAwarded, syncedToCloud: false };
  }
}

// =========================================================================
// Silent Co-Study Room Helpers (/focus?room=CODE) — Zero Chat, Live Sync
// =========================================================================

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SV';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export async function createSilentFocusRoom(params: {
  hostUid: string;
  hostUsername: string;
  hostSubject: FocusSubjectTag;
  hostGoal: string;
  durationMinutes: number;
  strictMode: boolean;
  startImmediately?: boolean;
}): Promise<FocusRoomRecord> {
  const roomCode = generateRoomCode();
  const cleanHandle = (params.hostUsername || 'learner')
    .replace(/^@/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20) || 'learner';

  const nowMs = params.startImmediately ? Date.now() : 0;
  const payload = {
    id: roomCode,
    roomCode,
    hostUid: params.hostUid,
    hostUsername: cleanHandle,
    hostSubject: params.hostSubject,
    hostGoal: params.hostGoal.trim().slice(0, 150),
    durationMinutes: Math.max(5, Math.min(240, Math.round(params.durationMinutes))),
    strictMode: params.strictMode,
    status: params.startImmediately ? ('focusing' as const) : ('waiting' as const),
    startedAtMs: nowMs,
    guestUid: '',
    guestUsername: '',
    guestSubject: '',
    guestStatus: 'idle' as const,
    participantUids: [params.hostUid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'focus_rooms', roomCode), payload);
  return {
    ...payload,
    createdAt: undefined,
    updatedAt: undefined,
  };
}

export async function joinSilentFocusRoom(params: {
  roomCode: string;
  guestUid: string;
  guestUsername: string;
  guestSubject: FocusSubjectTag;
}): Promise<FocusRoomRecord | null> {
  const cleanCode = params.roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleanCode) return null;

  const ref = doc(db, 'focus_rooms', cleanCode);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;

  const room = snap.data() as FocusRoomRecord;
  if (room.hostUid === params.guestUid) {
    return room;
  }

  const cleanHandle = (params.guestUsername || 'study_partner')
    .replace(/^@/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20) || 'study_partner';

  if (room.guestUid === '' || room.guestUid === params.guestUid) {
    const nextStartedAtMs = room.startedAtMs > 0 ? room.startedAtMs : Date.now();
    const nextParticipants = room.participantUids.includes(params.guestUid)
      ? room.participantUids
      : [...room.participantUids, params.guestUid];

    await updateDoc(ref, {
      guestUid: params.guestUid,
      guestUsername: cleanHandle,
      guestSubject: params.guestSubject,
      guestStatus: 'focusing',
      participantUids: nextParticipants,
      status: room.status === 'waiting' ? 'focusing' : room.status,
      startedAtMs: nextStartedAtMs,
      updatedAt: serverTimestamp(),
    });

    return {
      ...room,
      guestUid: params.guestUid,
      guestUsername: cleanHandle,
      guestSubject: params.guestSubject,
      guestStatus: 'focusing',
      participantUids: nextParticipants,
      status: room.status === 'waiting' ? 'focusing' : room.status,
      startedAtMs: nextStartedAtMs,
    };
  }

  return room;
}

export async function updateSilentFocusRoomState(params: {
  roomCode: string;
  isHost: boolean;
  status?: 'waiting' | 'focusing' | 'completed';
  startedAtMs?: number;
  subject?: string;
  guestStatus?: 'idle' | 'focusing' | 'completed' | 'interrupted';
}): Promise<void> {
  const ref = doc(db, 'focus_rooms', params.roomCode);
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (params.status) patch.status = params.status;
  if (typeof params.startedAtMs === 'number') patch.startedAtMs = params.startedAtMs;
  if (params.isHost) {
    if (params.subject) patch.hostSubject = params.subject;
  } else {
    if (params.subject) patch.guestSubject = params.subject;
    if (params.guestStatus) patch.guestStatus = params.guestStatus;
  }
  await updateDoc(ref, patch);
}

export function subscribeToSilentFocusRoom(
  roomCode: string,
  onData: (room: FocusRoomRecord | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleanCode) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'focus_rooms', cleanCode),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as FocusRoomRecord);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

// =========================================================================
// 5-Question Subject Quick Recall Bank (Real DB Questions + Subject Fallback)
// =========================================================================

const SUBJECT_QUICK_RECALL_BANK: Record<FocusSubjectTag, TestQuestion[]> = {
  Polity: [
    {
      id: 'qr_pol_1',
      testId: 'focus_quick_recall_polity',
      examId: 'focus_recall',
      subjectId: 'polity',
      topic: 'Polity',
      prompt: 'Which Schedule of the Constitution of India contains provisions relating to Anti-Defection Law?',
      options: ['Eighth Schedule', 'Ninth Schedule', 'Tenth Schedule', 'Eleventh Schedule'],
      correctIndex: 2,
      explanation: 'The Tenth Schedule was inserted by the 52nd Constitutional Amendment Act of 1985 to deal with disqualification on the grounds of defection.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_pol_2',
      testId: 'focus_quick_recall_polity',
      examId: 'focus_recall',
      subjectId: 'polity',
      topic: 'Polity',
      prompt: 'A Money Bill can be introduced in Parliament only with the prior recommendation of:',
      options: ['Speaker of Lok Sabha', 'President of India', 'Prime Minister', 'Finance Commission'],
      correctIndex: 1,
      explanation: 'Under Article 117(1), a Money Bill can only be introduced in the Lok Sabha on the prior recommendation of the President of India.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_pol_3',
      testId: 'focus_quick_recall_polity',
      examId: 'focus_recall',
      subjectId: 'polity',
      topic: 'Polity',
      prompt: 'Who presides over a Joint Sitting of the two Houses of Parliament under Article 108?',
      options: ['Vice-President of India', 'President of India', 'Speaker of Lok Sabha', 'Senior-most Member of Parliament'],
      correctIndex: 2,
      explanation: 'The Speaker of the Lok Sabha presides over a joint sitting of Parliament; in their absence, the Deputy Speaker of Lok Sabha presides.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_pol_4',
      testId: 'focus_quick_recall_polity',
      examId: 'focus_recall',
      subjectId: 'polity',
      topic: 'Polity',
      prompt: 'Which writ is issued by a higher court to a lower court or tribunal to prevent it from exceeding its jurisdiction?',
      options: ['Mandamus', 'Prohibition', 'Quo Warranto', 'Habeas Corpus'],
      correctIndex: 1,
      explanation: 'Prohibition literally means "to forbid" and is issued by a higher court to a lower court or tribunal to prevent excess of jurisdiction.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_pol_5',
      testId: 'focus_quick_recall_polity',
      examId: 'focus_recall',
      subjectId: 'polity',
      topic: 'Polity',
      prompt: 'The power of Judicial Review in India is primarily derived from which Article?',
      options: ['Article 13', 'Article 19', 'Article 44', 'Article 280'],
      correctIndex: 0,
      explanation: 'Article 13 declares all laws inconsistent with or in derogation of Fundamental Rights void, forming the bedrock of judicial review.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
  Economy: [
    {
      id: 'qr_eco_1',
      testId: 'focus_quick_recall_economy',
      examId: 'focus_recall',
      subjectId: 'economy',
      topic: 'Economy',
      prompt: 'Which rate is the interest rate at which the RBI lends overnight funds to commercial banks against government securities?',
      options: ['Bank Rate', 'Repo Rate', 'Reverse Repo Rate', 'Cash Reserve Ratio'],
      correctIndex: 1,
      explanation: 'The Repo Rate is the policy rate at which RBI injects short-term liquidity into commercial banks against collateral of approved securities.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_eco_2',
      testId: 'focus_quick_recall_economy',
      examId: 'focus_recall',
      subjectId: 'economy',
      topic: 'Economy',
      prompt: 'Primary Deficit in the Union Budget equals:',
      options: [
        'Revenue Deficit minus Interest Payments',
        'Fiscal Deficit minus Interest Payments',
        'Fiscal Deficit plus Capital Expenditure',
        'Revenue Expenditure minus Tax Receipts',
      ],
      correctIndex: 1,
      explanation: 'Primary Deficit = Fiscal Deficit minus Interest Payments on past borrowings, showing current-year borrowing requirement excluding past debt servicing.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_eco_3',
      testId: 'focus_quick_recall_economy',
      examId: 'focus_recall',
      subjectId: 'economy',
      topic: 'Economy',
      prompt: 'The Consumer Price Index (CPI-Combined) used by the RBI for inflation targeting is compiled by:',
      options: ['RBI Monetary Policy Department', 'National Statistical Office (NSO)', 'Office of Economic Adviser', 'Labour Bureau'],
      correctIndex: 1,
      explanation: 'CPI (Rural, Urban, and Combined) is published monthly by the National Statistical Office (NSO) under MoSPI.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_eco_4',
      testId: 'focus_quick_recall_economy',
      examId: 'focus_recall',
      subjectId: 'economy',
      topic: 'Economy',
      prompt: 'Which of the following is included in the Capital Account of India’s Balance of Payments?',
      options: ['Software service exports', 'Remittances from diaspora', 'Foreign Direct Investment (FDI)', 'Merchandise crude oil imports'],
      correctIndex: 2,
      explanation: 'FDI, FPI, and external commercial borrowings alter asset/liability positions and therefore sit in the Capital Account.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_eco_5',
      testId: 'focus_quick_recall_economy',
      examId: 'focus_recall',
      subjectId: 'economy',
      topic: 'Economy',
      prompt: 'Stagflation refers to an economic situation characterized by:',
      options: [
        'High growth with falling prices',
        'Persistent high inflation combined with stagnant growth and unemployment',
        'Deflation with zero fiscal deficit',
        'Rapid appreciation of domestic currency',
      ],
      correctIndex: 1,
      explanation: 'Stagflation combines sluggish output/high unemployment with stubbornly rising price levels.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
  History: [
    {
      id: 'qr_his_1',
      testId: 'focus_quick_recall_history',
      examId: 'focus_recall',
      subjectId: 'history',
      topic: 'History',
      prompt: 'The "Poona Pact" of 1932 was signed between Mahatma Gandhi and:',
      options: ['Muhammad Ali Jinnah', 'Dr. B.R. Ambedkar', 'Subhas Chandra Bose', 'Tej Bahadur Sapru'],
      correctIndex: 1,
      explanation: 'Signed at Yerwada Central Jail in 1932, the Poona Pact replaced separate electorates for Depressed Classes with reserved seats in joint electorates.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_his_2',
      testId: 'focus_quick_recall_history',
      examId: 'focus_recall',
      subjectId: 'history',
      topic: 'History',
      prompt: 'Which Harappan site is renowned for its ancient tidal dockyard connected to the Bhogava River?',
      options: ['Kalibangan', 'Lothal', 'Banawali', 'Rakhigarhi'],
      correctIndex: 1,
      explanation: 'Lothal in Gujarat featured an engineered brick dockyard that facilitated maritime trade with Mesopotamia.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_his_3',
      testId: 'focus_quick_recall_history',
      examId: 'focus_recall',
      subjectId: 'history',
      topic: 'History',
      prompt: 'Which Ashokan Rock Edict explicitly records the Kalinga War and Ashoka’s remorse?',
      options: ['Major Rock Edict II', 'Major Rock Edict VII', 'Major Rock Edict XIII', 'Pillar Edict IV'],
      correctIndex: 2,
      explanation: 'Major Rock Edict XIII documents the conquest of Kalinga and Ashoka’s embrace of Dhamma Vijaya.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_his_4',
      testId: 'focus_quick_recall_history',
      examId: 'focus_recall',
      subjectId: 'history',
      topic: 'History',
      prompt: 'The Ilbert Bill controversy (1883) occurred during the tenure of which Viceroy of India?',
      options: ['Lord Lytton', 'Lord Ripon', 'Lord Curzon', 'Lord Dufferin'],
      correctIndex: 1,
      explanation: 'Lord Ripon supported the Ilbert Bill seeking to allow senior Indian magistrates to try European British subjects.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_his_5',
      testId: 'focus_quick_recall_history',
      examId: 'focus_recall',
      subjectId: 'history',
      topic: 'History',
      prompt: 'Who authored "Poverty and Un-British Rule in India", articulating the Drain of Wealth theory?',
      options: ['R.C. Dutt', 'Dadabhai Naoroji', 'M.G. Ranade', 'Gopal Krishna Gokhale'],
      correctIndex: 1,
      explanation: 'Dadabhai Naoroji systematically quantified economic drain from colonial India in his 1901 landmark work.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
  Geography: [
    {
      id: 'qr_geo_1',
      testId: 'focus_quick_recall_geography',
      examId: 'focus_recall',
      subjectId: 'geography',
      topic: 'Geography',
      prompt: 'Which ocean current is a cold current flowing along the western coast of South America?',
      options: ['Kuroshio Current', 'Agulhas Current', 'Humboldt (Peru) Current', 'Gulf Stream'],
      correctIndex: 2,
      explanation: 'The Humboldt (Peru) Current flows northward along Peru and Chile, creating arid coastal deserts and rich fisheries.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_geo_2',
      testId: 'focus_quick_recall_geography',
      examId: 'focus_recall',
      subjectId: 'geography',
      topic: 'Geography',
      prompt: 'The "Ten Degree Channel" separates which two island groups in India?',
      options: [
        'Minicoy and Maldives',
        'Andaman Islands and Nicobar Islands',
        'South Andaman and Little Andaman',
        'Lakshadweep and Malabar Coast',
      ],
      correctIndex: 1,
      explanation: 'The 10° N channel separates the Andaman group to the north from the Nicobar group to the south.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_geo_3',
      testId: 'focus_quick_recall_geography',
      examId: 'focus_recall',
      subjectId: 'geography',
      topic: 'Geography',
      prompt: 'Black Cotton Soils (Regur) of the Deccan Plateau are characterized by high water retention due to:',
      options: ['High silica sand content', 'Richness in clay minerals (montmorillonite)', 'High humus from evergreen forests', 'Glacial silt deposition'],
      correctIndex: 1,
      explanation: 'Regur soils formed from Deccan basaltic lava are clay-rich, swell when wet, and develop self-ploughing cracks when dry.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_geo_4',
      testId: 'focus_quick_recall_geography',
      examId: 'focus_recall',
      subjectId: 'geography',
      topic: 'Geography',
      prompt: 'Which Indian river rises in the Amarkantak Plateau and flows westward into the Gulf of Khambhat?',
      options: ['Son', 'Mahanadi', 'Narmada', 'Tapi'],
      correctIndex: 2,
      explanation: 'The Narmada originates at Amarkantak in Madhya Pradesh and flows westward through a rift valley into the Arabian Sea.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_geo_5',
      testId: 'focus_quick_recall_geography',
      examId: 'focus_recall',
      subjectId: 'geography',
      topic: 'Geography',
      prompt: 'Winter rainfall in northwestern India (Punjab, Haryana, Western UP) is primarily caused by:',
      options: ['Retreating Monsoon', 'Western Disturbances', 'Tropical Easterly Jet', 'Bay of Bengal Depressions'],
      correctIndex: 1,
      explanation: 'Extratropical cyclones originating over the Mediterranean region travel eastward via the subtropical westerly jet as Western Disturbances.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
  'Sci-Tech': [
    {
      id: 'qr_sci_1',
      testId: 'focus_quick_recall_scitech',
      examId: 'focus_recall',
      subjectId: 'scitech',
      topic: 'Sci-Tech',
      prompt: 'CRISPR-Cas9 technology is primarily used in biotechnology for:',
      options: ['Protein crystallization', 'Targeted genome editing', 'Radiocarbon dating', 'Quantum key distribution'],
      correctIndex: 1,
      explanation: 'CRISPR-Cas9 uses guide RNA to direct the Cas9 endonuclease to make precise cuts at specific DNA sequences.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_sci_2',
      testId: 'focus_quick_recall_scitech',
      examId: 'focus_recall',
      subjectId: 'scitech',
      topic: 'Sci-Tech',
      prompt: 'Lagrange Point L1, where India’s Aditya-L1 mission is stationed, lies:',
      options: ['Between Earth and Sun', 'Beyond Mars orbit', 'Behind the Moon', 'In Low Earth Orbit'],
      correctIndex: 0,
      explanation: 'Sun-Earth L1 is roughly 1.5 million km from Earth toward the Sun, offering an uninterrupted view of the solar corona.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_sci_3',
      testId: 'focus_quick_recall_scitech',
      examId: 'focus_recall',
      subjectId: 'scitech',
      topic: 'Sci-Tech',
      prompt: 'Which phenomenon explains why optical fibres transmit light signals over long distances with minimal loss?',
      options: ['Diffraction', 'Total Internal Reflection', 'Photoelectric Effect', 'Polarization'],
      correctIndex: 1,
      explanation: 'Light entering the higher-refractive-index core above the critical angle undergoes repeated total internal reflection.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_sci_4',
      testId: 'focus_quick_recall_scitech',
      examId: 'focus_recall',
      subjectId: 'scitech',
      topic: 'Sci-Tech',
      prompt: 'Green Hydrogen is produced through electrolysis of water powered specifically by:',
      options: ['Natural gas reforming', 'Coal gasification', 'Renewable energy sources', 'Diesel generators'],
      correctIndex: 2,
      explanation: 'Green hydrogen uses solar, wind, or hydro electricity to split water, resulting in near-zero lifecycle carbon emissions.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_sci_5',
      testId: 'focus_quick_recall_scitech',
      examId: 'focus_recall',
      subjectId: 'scitech',
      topic: 'Sci-Tech',
      prompt: 'mRNA vaccines work by instructing human cells to temporarily synthesize:',
      options: ['Live attenuated pathogens', 'Harmless target antigen protein to trigger immunity', 'Broad-spectrum antibiotics', 'Red blood cell enzymes'],
      correctIndex: 1,
      explanation: 'mRNA enters the cytoplasm (never the nucleus) so ribosomes build a harmless viral protein that trains adaptive immunity.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
  'Current Affairs': [
    {
      id: 'qr_ca_1',
      testId: 'focus_quick_recall_ca',
      examId: 'focus_recall',
      subjectId: 'ca',
      topic: 'Current Affairs',
      prompt: 'The "Loss and Damage Fund" operationalized at UNFCCC COP28 is intended to support:',
      options: [
        'Commercial airline fuel subsidies',
        'Climate-vulnerable nations facing irreversible climate impacts',
        'Deep-sea polymetallic mining',
        'Cryptocurrency reserve stabilization',
      ],
      correctIndex: 1,
      explanation: 'The Loss and Damage Fund helps developing nations recover from extreme weather and slow-onset climate disasters.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_ca_2',
      testId: 'focus_quick_recall_ca',
      examId: 'focus_recall',
      subjectId: 'ca',
      topic: 'Current Affairs',
      prompt: 'India’s Unified Payments Interface (UPI) is operated by which umbrella organization?',
      options: ['SEBI', 'NPCI', 'SIDBI', 'NABARD'],
      correctIndex: 1,
      explanation: 'The National Payments Corporation of India (NPCI) built and operates UPI, RuPay, and IMPS.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_ca_3',
      testId: 'focus_quick_recall_ca',
      examId: 'focus_recall',
      subjectId: 'ca',
      topic: 'Current Affairs',
      prompt: 'The "Kunming-Montreal Global Biodiversity Framework" sets a flagship 30×30 target to:',
      options: [
        'Cut tariffs by 30% in 30 countries',
        'Conserve at least 30% of Earth’s land and oceans by 2030',
        'Plant 30 million hectares of teak by 2030',
        'Double nuclear capacity by 2030',
      ],
      correctIndex: 1,
      explanation: 'Adopted at CBD COP15, the 30×30 target commits parties to effectively conserve 30% of terrestrial and marine areas by 2030.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_ca_4',
      testId: 'focus_quick_recall_ca',
      examId: 'focus_recall',
      subjectId: 'ca',
      topic: 'Current Affairs',
      prompt: 'The Digital Personal Data Protection (DPDP) Act in India establishes which statutory adjudicatory body?',
      options: ['Data Protection Board of India', 'Telecom Regulatory Commission', 'Cyber Sovereignty Tribunal', 'Information Technology Council'],
      correctIndex: 0,
      explanation: 'The DPDP Act establishes the Data Protection Board of India to inquire into personal data breaches and impose penalties.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_ca_5',
      testId: 'focus_quick_recall_ca',
      examId: 'focus_recall',
      subjectId: 'ca',
      topic: 'Current Affairs',
      prompt: 'Which regional grouping was granted permanent membership in the G20 during India’s 2023 Presidency?',
      options: ['ASEAN', 'African Union', 'Arab League', 'MERCOSUR'],
      correctIndex: 1,
      explanation: 'The African Union became a permanent member of the G20 at the New Delhi Leaders’ Summit in September 2023.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
  CSAT: [
    {
      id: 'qr_csat_1',
      testId: 'focus_quick_recall_csat',
      examId: 'focus_recall',
      subjectId: 'csat',
      topic: 'CSAT',
      prompt: 'If a train 150 m long crosses a stationary pole in 10 seconds, what is its speed in km/hr?',
      options: ['45 km/hr', '54 km/hr', '60 km/hr', '72 km/hr'],
      correctIndex: 1,
      explanation: 'Speed = 150 / 10 = 15 m/s. Converting to km/hr: 15 × (18/5) = 54 km/hr.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_csat_2',
      testId: 'focus_quick_recall_csat',
      examId: 'focus_recall',
      subjectId: 'csat',
      topic: 'CSAT',
      prompt: 'What is the unit digit of 7^25?',
      options: ['1', '3', '7', '9'],
      correctIndex: 2,
      explanation: 'Powers of 7 repeat unit digits in a cycle of 4 (7, 9, 3, 1). Since 25 ≡ 1 (mod 4), the unit digit is 7.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_csat_3',
      testId: 'focus_quick_recall_csat',
      examId: 'focus_recall',
      subjectId: 'csat',
      topic: 'CSAT',
      prompt: 'A can finish a task in 12 days and B in 18 days. Working together, how many days will they take?',
      options: ['6.5 days', '7.2 days', '7.5 days', '8 days'],
      correctIndex: 1,
      explanation: 'Combined daily rate = 1/12 + 1/18 = 5/36. Time taken = 36/5 = 7.2 days.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_csat_4',
      testId: 'focus_quick_recall_csat',
      examId: 'focus_recall',
      subjectId: 'csat',
      topic: 'CSAT',
      prompt: 'In a row of 40 students, Riya is 14th from the left end. What is her position from the right end?',
      options: ['25th', '26th', '27th', '28th'],
      correctIndex: 2,
      explanation: 'Position from right = Total − Position from left + 1 = 40 − 14 + 1 = 27th.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_csat_5',
      testId: 'focus_quick_recall_csat',
      examId: 'focus_recall',
      subjectId: 'csat',
      topic: 'CSAT',
      prompt: 'If the price of a book increases by 25%, by what percent must consumption drop to keep spending unchanged?',
      options: ['15%', '20%', '25%', '30%'],
      correctIndex: 1,
      explanation: 'Reduction = [25 / (100 + 25)] × 100 = (25/125) × 100 = 20%.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
  Optional: [
    {
      id: 'qr_opt_1',
      testId: 'focus_quick_recall_optional',
      examId: 'focus_recall',
      subjectId: 'optional',
      topic: 'Optional',
      prompt: 'Which research method relies on prolonged immersion inside a community to observe social practices firsthand?',
      options: ['Ethnography', 'Econometrics', 'Content Meta-Analysis', 'Bibliometrics'],
      correctIndex: 0,
      explanation: 'Ethnography uses participant observation and field immersion to document lived culture and institutions.',
      orderIndex: 0,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_opt_2',
      testId: 'focus_quick_recall_optional',
      examId: 'focus_recall',
      subjectId: 'optional',
      topic: 'Optional',
      prompt: 'Max Weber’s concept of "Ideal Type" in social sciences refers to:',
      options: [
        'A morally superior society',
        'An analytical construct highlighting key features for comparison',
        'A statistical average across census districts',
        'A legal constitution drafted by parliament',
      ],
      correctIndex: 1,
      explanation: 'Weber’s Ideal Type is a conceptual benchmark used to compare and analyze empirical social phenomena.',
      orderIndex: 1,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_opt_3',
      testId: 'focus_quick_recall_optional',
      examId: 'focus_recall',
      subjectId: 'optional',
      topic: 'Optional',
      prompt: 'In International Relations theory, "Complex Interdependence" was formulated by:',
      options: ['Hans Morgenthau', 'Robert Keohane & Joseph Nye', 'Kenneth Waltz', 'E.H. Carr'],
      correctIndex: 1,
      explanation: 'Keohane and Nye argued that multiple non-state channels and economic ties reduce reliance on pure military force.',
      orderIndex: 2,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_opt_4',
      testId: 'focus_quick_recall_optional',
      examId: 'focus_recall',
      subjectId: 'optional',
      topic: 'Optional',
      prompt: 'Herbert Simon’s concept of "Bounded Rationality" in Public Administration argues that decision-makers:',
      options: [
        'Always maximize utility with perfect information',
        'Satisfice within limits of time, cognition, and information',
        'Act purely on political ideology',
        'Eliminate hierarchy from bureaucracy',
      ],
      correctIndex: 1,
      explanation: 'Simon showed administrators select a "good enough" (satisficing) option given real-world cognitive and informational limits.',
      orderIndex: 3,
      isFreeSample: true,
      isPublished: true,
    },
    {
      id: 'qr_opt_5',
      testId: 'focus_quick_recall_optional',
      examId: 'focus_recall',
      subjectId: 'optional',
      topic: 'Optional',
      prompt: 'In structured Mains answer writing, the strongest way to substantiate a theoretical argument is:',
      options: [
        'Repeating the question stem twice',
        'Pairing a concise thinker/committee citation with a contemporary case example',
        'Writing a single unbroken paragraph without headings',
        'Avoiding diagrams and subheadings altogether',
      ],
      correctIndex: 1,
      explanation: 'Anchoring conceptual points with named thinkers, constitutional articles, or recent empirical cases elevates Optional marks.',
      orderIndex: 4,
      isFreeSample: true,
      isPublished: true,
    },
  ],
};

/**
 * Builds a 5-Question Quick Recall set for the finished Focus Vault subject,
 * prioritizing matching published questions from the live catalog first and
 * seamlessly topping up with curated subject recall questions.
 */
export function buildQuickRecallQuestionsForSubject(
  subject: FocusSubjectTag,
  upscNodes: UpscTreeNode[]
): TestQuestion[] {
  const needle = subject.toLowerCase();
  const matched: TestQuestion[] = [];

  for (const node of upscNodes) {
    if (node.nodeType !== 'test' || !node.isPublished || !Array.isArray(node.questions)) continue;
    const nodeText = `${node.title} ${node.description || ''} ${node.sectionTag || ''}`.toLowerCase();
    for (const q of node.questions) {
      const qTopic = (q.topic || '').toLowerCase();
      if (qTopic.includes(needle) || nodeText.includes(needle)) {
        matched.push({
          id: q.id || `node_qr_${matched.length}`,
          testId: `focus_quick_recall_${needle.replace(/[^a-z0-9]/g, '_')}`,
          examId: node.parentId || 'focus_recall',
          subjectId: needle,
          topic: q.topic || subject,
          prompt: q.prompt,
          options: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
          orderIndex: matched.length,
          isFreeSample: true,
          isPublished: true,
        });
      }
      if (matched.length >= 5) break;
    }
    if (matched.length >= 5) break;
  }

  const bank = SUBJECT_QUICK_RECALL_BANK[subject] || SUBJECT_QUICK_RECALL_BANK.Polity;
  const combined = [...matched];
  for (const fallbackQ of bank) {
    if (combined.length >= 5) break;
    if (!combined.some((q) => q.prompt === fallbackQ.prompt)) {
      combined.push({ ...fallbackQ, orderIndex: combined.length });
    }
  }
  return combined.slice(0, 5);
}

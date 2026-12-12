import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from './firebase';
import type { GovernanceLevel } from '../types/platform';

export const FOUNDER_EMAIL = 'scorevault47@gmail.com';
export const FOUNDER_USERNAME = 'scorevault';

export interface OfficialPublicProfile {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  avatarInitials: string;
  isOfficialAdmin?: boolean;
  adminTierLevel?: GovernanceLevel;
  isPrimaryFounder?: boolean;
  adminRoleTitle?: string;
}

export function isFounderEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === FOUNDER_EMAIL;
}

export function normalizeUsernameInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
}

export function getEffectiveUsername(user?: {
  email?: string | null;
  usernameLower?: string | null;
  username?: string | null;
} | null): string | null {
  if (!user) return null;
  if (isFounderEmail(user.email)) return FOUNDER_USERNAME;
  const raw = (user.usernameLower || user.username || '').trim().toLowerCase();
  return raw || null;
}

export async function fetchOfficialPublicProfiles(): Promise<OfficialPublicProfile[]> {
  try {
    const q = query(
      collection(db, 'public_profiles'),
      where('isOfficialAdmin', '==', true),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as OfficialPublicProfile);
  } catch {
    return [];
  }
}

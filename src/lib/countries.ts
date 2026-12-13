export const INDIAN_STATES = [
  'Karnataka',
  'Maharashtra',
  'Uttar Pradesh',
  'Bihar',
  'Delhi NCR',
  'Tamil Nadu',
  'Rajasthan',
  'Gujarat',
  'Madhya Pradesh',
  'West Bengal',
  'Andhra Pradesh',
  'Telangana',
  'Kerala',
  'Punjab',
  'Haryana',
  'Odisha',
  'Assam',
  'Jharkhand',
  'Chhattisgarh',
  'Uttarakhand',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Goa',
  'Other State / UT',
];

export interface CountryDialOption {
  country: string;
  code: string;
  dial: string;
}

/**
 * Curated global country list (popular exam-taker countries first, followed alphabetically)
 * with international telephone dial codes so learners from any country can register seamlessly.
 */
export const WORLD_COUNTRIES: CountryDialOption[] = [
  { country: 'India', code: 'IN', dial: '+91' },
  { country: 'United States', code: 'US', dial: '+1' },
  { country: 'United Kingdom', code: 'GB', dial: '+44' },
  { country: 'Canada', code: 'CA', dial: '+1' },
  { country: 'Australia', code: 'AU', dial: '+61' },
  { country: 'United Arab Emirates', code: 'AE', dial: '+971' },
  { country: 'Singapore', code: 'SG', dial: '+65' },
  { country: 'Germany', code: 'DE', dial: '+49' },
  { country: 'France', code: 'FR', dial: '+33' },
  { country: 'Nepal', code: 'NP', dial: '+977' },
  { country: 'Bangladesh', code: 'BD', dial: '+880' },
  { country: 'Sri Lanka', code: 'LK', dial: '+94' },
  { country: 'Pakistan', code: 'PK', dial: '+92' },
  { country: 'Saudi Arabia', code: 'SA', dial: '+966' },
  { country: 'Qatar', code: 'QA', dial: '+974' },
  { country: 'Kuwait', code: 'KW', dial: '+965' },
  { country: 'Oman', code: 'OM', dial: '+968' },
  { country: 'Bahrain', code: 'BH', dial: '+973' },
  { country: 'Malaysia', code: 'MY', dial: '+60' },
  { country: 'Indonesia', code: 'ID', dial: '+62' },
  { country: 'Philippines', code: 'PH', dial: '+63' },
  { country: 'Japan', code: 'JP', dial: '+81' },
  { country: 'South Korea', code: 'KR', dial: '+82' },
  { country: 'New Zealand', code: 'NZ', dial: '+64' },
  { country: 'Ireland', code: 'IE', dial: '+353' },
  { country: 'Netherlands', code: 'NL', dial: '+31' },
  { country: 'Switzerland', code: 'CH', dial: '+41' },
  { country: 'Spain', code: 'ES', dial: '+34' },
  { country: 'Italy', code: 'IT', dial: '+39' },
  { country: 'Portugal', code: 'PT', dial: '+351' },
  { country: 'Sweden', code: 'SE', dial: '+46' },
  { country: 'Norway', code: 'NO', dial: '+47' },
  { country: 'Denmark', code: 'DK', dial: '+45' },
  { country: 'Finland', code: 'FI', dial: '+358' },
  { country: 'Belgium', code: 'BE', dial: '+32' },
  { country: 'Austria', code: 'AT', dial: '+43' },
  { country: 'Poland', code: 'PL', dial: '+48' },
  { country: 'Czech Republic', code: 'CZ', dial: '+420' },
  { country: 'Greece', code: 'GR', dial: '+30' },
  { country: 'Turkey', code: 'TR', dial: '+90' },
  { country: 'Israel', code: 'IL', dial: '+972' },
  { country: 'Egypt', code: 'EG', dial: '+20' },
  { country: 'South Africa', code: 'ZA', dial: '+27' },
  { country: 'Kenya', code: 'KE', dial: '+254' },
  { country: 'Nigeria', code: 'NG', dial: '+234' },
  { country: 'Ghana', code: 'GH', dial: '+233' },
  { country: 'Tanzania', code: 'TZ', dial: '+255' },
  { country: 'Uganda', code: 'UG', dial: '+256' },
  { country: 'Ethiopia', code: 'ET', dial: '+251' },
  { country: 'Morocco', code: 'MA', dial: '+212' },
  { country: 'Brazil', code: 'BR', dial: '+55' },
  { country: 'Mexico', code: 'MX', dial: '+52' },
  { country: 'Argentina', code: 'AR', dial: '+54' },
  { country: 'Colombia', code: 'CO', dial: '+57' },
  { country: 'Chile', code: 'CL', dial: '+56' },
  { country: 'Peru', code: 'PE', dial: '+51' },
  { country: 'Thailand', code: 'TH', dial: '+66' },
  { country: 'Taiwan', code: 'TW', dial: '+886' },
  { country: 'Hong Kong', code: 'HK', dial: '+852' },
  { country: 'Bhutan', code: 'BT', dial: '+975' },
  { country: 'Maldives', code: 'MV', dial: '+960' },
  { country: 'Mauritius', code: 'MU', dial: '+230' },
  { country: 'Fiji', code: 'FJ', dial: '+679' },
  { country: 'Ukraine', code: 'UA', dial: '+380' },
  { country: 'Romania', code: 'RO', dial: '+40' },
  { country: 'Hungary', code: 'HU', dial: '+36' },
  { country: 'Jordan', code: 'JO', dial: '+962' },
  { country: 'Kazakhstan', code: 'KZ', dial: '+7' },
  { country: 'Uzbekistan', code: 'UZ', dial: '+998' },
  { country: 'Other Country', code: 'INTL', dial: '+' },
];

export const DIAL_CODE_OPTIONS: Array<{ dial: string; label: string }> = [
  { dial: '+91', label: '+91 (IN)' },
  { dial: '+1', label: '+1 (US/CA)' },
  { dial: '+44', label: '+44 (UK)' },
  { dial: '+61', label: '+61 (AU)' },
  { dial: '+971', label: '+971 (UAE)' },
  { dial: '+65', label: '+65 (SG)' },
  { dial: '+49', label: '+49 (DE)' },
  { dial: '+33', label: '+33 (FR)' },
  { dial: '+977', label: '+977 (NP)' },
  { dial: '+880', label: '+880 (BD)' },
  { dial: '+94', label: '+94 (LK)' },
  { dial: '+92', label: '+92 (PK)' },
  { dial: '+966', label: '+966 (SA)' },
  { dial: '+974', label: '+974 (QA)' },
  { dial: '+965', label: '+965 (KW)' },
  { dial: '+968', label: '+968 (OM)' },
  { dial: '+973', label: '+973 (BH)' },
  { dial: '+60', label: '+60 (MY)' },
  { dial: '+62', label: '+62 (ID)' },
  { dial: '+63', label: '+63 (PH)' },
  { dial: '+81', label: '+81 (JP)' },
  { dial: '+82', label: '+82 (KR)' },
  { dial: '+64', label: '+64 (NZ)' },
  { dial: '+353', label: '+353 (IE)' },
  { dial: '+31', label: '+31 (NL)' },
  { dial: '+41', label: '+41 (CH)' },
  { dial: '+34', label: '+34 (ES)' },
  { dial: '+39', label: '+39 (IT)' },
  { dial: '+27', label: '+27 (ZA)' },
  { dial: '+254', label: '+254 (KE)' },
  { dial: '+234', label: '+234 (NG)' },
  { dial: '+55', label: '+55 (BR)' },
  { dial: '+52', label: '+52 (MX)' },
  { dial: '+66', label: '+66 (TH)' },
  { dial: '+', label: '+ (Other)' },
];

/**
 * Formats Country + State/Region into the Firestore `state` string (<= 80 chars).
 * - India: saves the Indian State / UT (e.g. "Karnataka")
 * - Other countries: saves "State/Province, Country" (e.g. "Ontario, Canada") or "Country"
 */
export function formatCountryStateValue(country: string, stateOrRegion: string): string {
  const cleanCountry = country.trim();
  const cleanRegion = stateOrRegion.trim();
  if (!cleanCountry || cleanCountry === 'India') {
    return (cleanRegion || 'Other State / UT').slice(0, 80);
  }
  if (!cleanRegion || cleanRegion.toLowerCase() === cleanCountry.toLowerCase()) {
    return cleanCountry.slice(0, 80);
  }
  return `${cleanRegion}, ${cleanCountry}`.slice(0, 80);
}

/**
 * Parses a stored Firestore `state` value back into `{ country, region }` for Profile editing.
 */
export function parseCountryStateValue(storedState?: string | null): {
  country: string;
  region: string;
} {
  const raw = (storedState || '').trim();
  if (!raw || raw === 'Other State / UT') {
    return { country: 'India', region: '' };
  }
  if (INDIAN_STATES.includes(raw)) {
    return { country: 'India', region: raw };
  }
  // Check exact country match
  const exactCountry = WORLD_COUNTRIES.find(
    (c) => c.country.toLowerCase() === raw.toLowerCase()
  );
  if (exactCountry) {
    return { country: exactCountry.country, region: '' };
  }
  // Check "Region, Country" format
  const lastComma = raw.lastIndexOf(',');
  if (lastComma > 0) {
    const maybeRegion = raw.slice(0, lastComma).trim();
    const maybeCountry = raw.slice(lastComma + 1).trim();
    const matched = WORLD_COUNTRIES.find(
      (c) => c.country.toLowerCase() === maybeCountry.toLowerCase()
    );
    if (matched) {
      return { country: matched.country, region: maybeRegion };
    }
    return { country: maybeCountry || 'Other Country', region: maybeRegion };
  }
  return { country: 'Other Country', region: raw };
}

/**
 * Splits a stored international phone string like "+447700900123" into `{ dialCode, digits }`.
 */
export function splitInternationalPhone(rawPhone?: string | null): {
  dialCode: string;
  digits: string;
} {
  const cleaned = (rawPhone || '').replace(/[\s\-()]/g, '').trim();
  if (!cleaned) return { dialCode: '+91', digits: '' };
  if (cleaned.startsWith('+')) {
    // Match longest known dial code first
    const knownDials = DIAL_CODE_OPTIONS.map((o) => o.dial)
      .filter((d) => d.length > 1)
      .sort((a, b) => b.length - a.length);
    for (const dial of knownDials) {
      if (cleaned.startsWith(dial)) {
        return {
          dialCode: dial,
          digits: cleaned.slice(dial.length).replace(/\D/g, '').slice(0, 15),
        };
      }
    }
    return { dialCode: '+', digits: cleaned.slice(1).replace(/\D/g, '').slice(0, 15) };
  }
  return { dialCode: '+91', digits: cleaned.replace(/\D/g, '').slice(0, 15) };
}

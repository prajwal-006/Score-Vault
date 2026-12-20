/**
 * Ultra-Fast Full-Website Indian Language Translator for ScoreVault.
 *
 * Supports English + 12 major Indian languages with distinct widely-used scripts:
 * Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Malayalam,
 * Punjabi, Odia, Assamese, and Urdu.
 *
 * Performance Architecture:
 * - Instant 0ms application for any cached strings (persisted in localStorage).
 * - Parallel batch fetching (35 strings per request, up to 4 concurrent batches)
 *   to `/api/translate`, translating an entire screen in ~150-300ms.
 * - Epoch-based cancellation so switching languages mid-flight responds instantly.
 * - Translates every visible text node, input/textarea placeholder, and title
 *   attribute while strictly skipping any `.notranslate` or `translate="no"`
 *   elements (keeping the "Change Language" control permanently in English).
 */

export interface SiteLanguageOption {
  code: string;
  shortCode: string;
  name: string;
  nativeName: string;
  scriptName: string;
  group: 'default' | 'indian';
  rtl?: boolean;
}

export const SITE_LANGUAGES: SiteLanguageOption[] = [
  {
    code: 'en',
    shortCode: 'EN',
    name: 'English',
    nativeName: 'Default',
    scriptName: 'Latin',
    group: 'default',
  },
  {
    code: 'hi',
    shortCode: 'हिं',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    scriptName: 'Devanagari',
    group: 'indian',
  },
  {
    code: 'kn',
    shortCode: 'ಕ',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    scriptName: 'Kannada',
    group: 'indian',
  },
  {
    code: 'ta',
    shortCode: 'த',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    scriptName: 'Tamil',
    group: 'indian',
  },
  {
    code: 'te',
    shortCode: 'తె',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    scriptName: 'Telugu',
    group: 'indian',
  },
  {
    code: 'mr',
    shortCode: 'म',
    name: 'Marathi',
    nativeName: 'मराठी',
    scriptName: 'Devanagari',
    group: 'indian',
  },
  {
    code: 'bn',
    shortCode: 'বাং',
    name: 'Bengali',
    nativeName: 'বাংলা',
    scriptName: 'Bengali',
    group: 'indian',
  },
  {
    code: 'gu',
    shortCode: 'ગુ',
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    scriptName: 'Gujarati',
    group: 'indian',
  },
  {
    code: 'ml',
    shortCode: 'മ',
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    scriptName: 'Malayalam',
    group: 'indian',
  },
  {
    code: 'pa',
    shortCode: 'ਪੰ',
    name: 'Punjabi',
    nativeName: 'ਪੰਜਾਬੀ',
    scriptName: 'Gurmukhi',
    group: 'indian',
  },
  {
    code: 'or',
    shortCode: 'ଓ',
    name: 'Odia',
    nativeName: 'ଓଡ଼ିଆ',
    scriptName: 'Odia',
    group: 'indian',
  },
  {
    code: 'as',
    shortCode: 'অ',
    name: 'Assamese',
    nativeName: 'অসমীয়া',
    scriptName: 'Assamese',
    group: 'indian',
  },
  {
    code: 'ur',
    shortCode: 'ار',
    name: 'Urdu',
    nativeName: 'اردو',
    scriptName: 'Perso-Arabic',
    group: 'indian',
    rtl: true,
  },
];

const STORAGE_KEY = 'sv_site_language_v1';
const LANGUAGE_EVENT = 'sv-site-language-changed';
const CACHE_PREFIX = 'sv_tr_cache_v6_';
const LEGACY_CACHE_PREFIXES = ['sv_tr_cache_v5_', 'sv_tr_cache_v4_', 'sv_tr_cache_v3_'];
let legacyCachePruned = false;
let originalDocTitle: string | null = null;
let progressBarEl: HTMLDivElement | null = null;

function setTranslatingIndicator(active: boolean): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (active) {
    if (!progressBarEl) {
      const el = document.createElement('div');
      el.id = 'sv-translate-progress';
      el.className = 'notranslate';
      el.setAttribute('translate', 'no');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText =
        'position:fixed;top:0;left:0;right:0;height:3px;z-index:9999;pointer-events:none;' +
        'background:linear-gradient(90deg,#2563EB,#FACC15,#2563EB);background-size:200% 100%;' +
        'animation:svTrShimmer 1s linear infinite;';
      if (!document.getElementById('sv-translate-progress-style')) {
        const st = document.createElement('style');
        st.id = 'sv-translate-progress-style';
        st.textContent =
          '@keyframes svTrShimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}';
        document.head.appendChild(st);
      }
      progressBarEl = el;
    }
    if (!progressBarEl.isConnected) {
      document.body.appendChild(progressBarEl);
    }
  } else if (progressBarEl && progressBarEl.isConnected) {
    progressBarEl.remove();
  }
}

function pruneLegacyCaches(): void {
  if (legacyCachePruned || typeof localStorage === 'undefined') return;
  legacyCachePruned = true;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && LEGACY_CACHE_PREFIXES.some((p) => key.startsWith(p))) {
        toRemove.push(key);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

export function getLanguageOption(code: string): SiteLanguageOption {
  return SITE_LANGUAGES.find((l) => l.code === code) || SITE_LANGUAGES[0];
}

export function getSavedSiteLanguage(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && SITE_LANGUAGES.some((l) => l.code === saved)) {
      return saved;
    }
    if (saved) {
      localStorage.setItem(STORAGE_KEY, 'en');
    }
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

function saveSiteLanguage(code: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // Ignore storage errors
  }
}

function applyDocumentLangAndDir(code: string): void {
  if (typeof document === 'undefined') return;
  const opt = getLanguageOption(code);
  document.documentElement.lang = opt.code;
  document.documentElement.dir = opt.rtl ? 'rtl' : 'ltr';
}

function clearLegacyGoogleTranslateCookies(): void {
  if (typeof document === 'undefined') return;
  document.cookie =
    'googtrans=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
  const host = window.location.hostname;
  if (host && host.includes('.') && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    document.cookie = `googtrans=; domain=.${host}; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
  }
}

// -----------------------------------------------------------------------------
// Fast Parallel React-Safe DOM Translator
// -----------------------------------------------------------------------------
const originalTextMap = new WeakMap<Text, string>();
const lastAppliedTextMap = new WeakMap<Text, string>();
const trackedTextNodes = new Set<Text>();

const originalPlaceholderMap = new WeakMap<Element, string>();
const lastAppliedPlaceholderMap = new WeakMap<Element, string>();
const trackedPlaceholderEls = new Set<Element>();

const originalTitleMap = new WeakMap<Element, string>();
const lastAppliedTitleMap = new WeakMap<Element, string>();
const trackedTitleEls = new Set<Element>();

const memoryCache = new Map<string, Map<string, string>>();
const inFlightStrings = new Map<string, Set<string>>();
const failedCooldown = new Map<string, number>();

let domObserver: MutationObserver | null = null;
let activeLang = 'en';
let translationEpoch = 0;
let scheduledTimer: number | null = null;
let persistTimer: number | null = null;

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'CODE',
  'PRE',
  'SVG',
  'IFRAME',
  'CANVAS',
]);

const DO_NOT_TRANSLATE_EXACT = new Set([
  'SV',
  'ScoreVault',
  'Score Vault',
  'UPSC',
  'SSC',
  'IBPS',
  'SBI',
  'RBI',
  'RRB',
  'CAPF',
  'CDS',
  'NDA',
  'IAS',
  'IPS',
  'PCS',
  'GS',
  'CSAT',
  'MCQ',
  'OMR',
  'PDF',
  'AI',
  'UPI',
  'INR',
  'EN',
  'Settings',
  'Setting',
  'Change Language',
]);

function getLangCache(langCode: string): Map<string, string> {
  pruneLegacyCaches();
  let map = memoryCache.get(langCode);
  if (!map) {
    map = new Map<string, string>();
    try {
      const raw = localStorage.getItem(`${CACHE_PREFIX}${langCode}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === 'string' && v.trim() && v.trim() !== k.trim()) {
            map!.set(k, v);
          }
        });
      }
    } catch {
      // Ignore storage errors
    }
    memoryCache.set(langCode, map);
  }
  return map;
}

function persistCacheNow(langCode: string): void {
  const map = memoryCache.get(langCode);
  if (!map) return;
  try {
    const entries = Array.from(map.entries()).slice(-4000);
    localStorage.setItem(
      `${CACHE_PREFIX}${langCode}`,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore quota errors
  }
}

function schedulePersistCache(langCode: string): void {
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
  }
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    persistCacheNow(langCode);
  }, 120);
}

function getInFlightSet(langCode: string): Set<string> {
  let set = inFlightStrings.get(langCode);
  if (!set) {
    set = new Set<string>();
    inFlightStrings.set(langCode, set);
  }
  return set;
}

let adminLockDepth = 0;

function isAdminPanelLocked(): boolean {
  if (adminLockDepth > 0) return true;
  if (typeof document !== 'undefined' && document.querySelector('[data-admin-panel="true"]')) {
    return true;
  }
  return false;
}

function shouldSkipElement(el: Element | null, allowFormInput = false): boolean {
  if (isAdminPanelLocked()) return true;
  let cur: Element | null = el;
  while (cur) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (!allowFormInput && (cur.tagName === 'INPUT' || cur.tagName === 'TEXTAREA')) {
      return true;
    }
    if (
      cur.classList?.contains('notranslate') ||
      cur.getAttribute('translate') === 'no' ||
      cur.getAttribute('data-admin-panel') === 'true' ||
      cur.id === 'sv_google_translate_element'
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function isTranslatableText(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 2) return false;
  if (DO_NOT_TRANSLATE_EXACT.has(trimmed)) return false;
  if (/^[\d\s.,:%₹$€£¥+\-/*=<>()[\]{}|•·—–!?@#&]+$/.test(trimmed)) return false;
  if (/^@[a-z0-9_]+$/i.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return false;
  return /[A-Za-z]/.test(trimmed);
}

function collectVisibleTextNodes(): Text[] {
  if (typeof document === 'undefined' || !document.body) return [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const result: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    if (!shouldSkipElement(textNode.parentElement, false)) {
      const currentVal = textNode.nodeValue ?? '';
      const lastApplied = lastAppliedTextMap.get(textNode);

      if (
        lastApplied !== undefined &&
        currentVal !== lastApplied &&
        isTranslatableText(currentVal)
      ) {
        originalTextMap.set(textNode, currentVal);
        lastAppliedTextMap.delete(textNode);
      }

      const base = originalTextMap.get(textNode) ?? currentVal;
      if (isTranslatableText(base)) {
        if (!originalTextMap.has(textNode)) {
          originalTextMap.set(textNode, base);
          trackedTextNodes.add(textNode);
        }
        result.push(textNode);
      }
    }
    node = walker.nextNode();
  }
  return result;
}

function collectPlaceholderElements(): Element[] {
  if (typeof document === 'undefined' || !document.body) return [];
  const els = document.body.querySelectorAll('input[placeholder], textarea[placeholder]');
  const result: Element[] = [];
  els.forEach((el) => {
    if (shouldSkipElement(el, true)) return;
    const current = el.getAttribute('placeholder') || '';
    const lastApplied = lastAppliedPlaceholderMap.get(el);
    if (lastApplied !== undefined && current !== lastApplied && isTranslatableText(current)) {
      originalPlaceholderMap.set(el, current);
      lastAppliedPlaceholderMap.delete(el);
    }
    const base = originalPlaceholderMap.get(el) ?? current;
    if (isTranslatableText(base)) {
      if (!originalPlaceholderMap.has(el)) {
        originalPlaceholderMap.set(el, base);
        trackedPlaceholderEls.add(el);
      }
      result.push(el);
    }
  });
  return result;
}

function collectTitleElements(): Element[] {
  if (typeof document === 'undefined' || !document.body) return [];
  const els = document.body.querySelectorAll('[title]');
  const result: Element[] = [];
  els.forEach((el) => {
    if (shouldSkipElement(el, true)) return;
    const current = el.getAttribute('title') || '';
    const lastApplied = lastAppliedTitleMap.get(el);
    if (lastApplied !== undefined && current !== lastApplied && isTranslatableText(current)) {
      originalTitleMap.set(el, current);
      lastAppliedTitleMap.delete(el);
    }
    const base = originalTitleMap.get(el) ?? current;
    if (isTranslatableText(base)) {
      if (!originalTitleMap.has(el)) {
        originalTitleMap.set(el, base);
        trackedTitleEls.add(el);
      }
      result.push(el);
    }
  });
  return result;
}

function restoreAllNodesToEnglish(): void {
  trackedTextNodes.forEach((node) => {
    const orig = originalTextMap.get(node);
    if (orig !== undefined && node.isConnected && node.nodeValue !== orig) {
      node.nodeValue = orig;
    }
    lastAppliedTextMap.delete(node);
  });
  trackedPlaceholderEls.forEach((el) => {
    const orig = originalPlaceholderMap.get(el);
    if (orig !== undefined && el.isConnected) {
      el.setAttribute('placeholder', orig);
    }
    lastAppliedPlaceholderMap.delete(el);
  });
  trackedTitleEls.forEach((el) => {
    const orig = originalTitleMap.get(el);
    if (orig !== undefined && el.isConnected) {
      el.setAttribute('title', orig);
    }
    lastAppliedTitleMap.delete(el);
  });
  if (originalDocTitle !== null && typeof document !== 'undefined') {
    document.title = originalDocTitle;
  }
}

function stopObserver(): void {
  if (domObserver) {
    domObserver.disconnect();
    domObserver = null;
  }
  if (scheduledTimer !== null) {
    window.clearTimeout(scheduledTimer);
    scheduledTimer = null;
  }
  activeLang = 'en';
}

function applyCachedTranslationsToDom(
  nodes: Text[],
  placeholderEls: Element[],
  titleEls: Element[],
  cache: Map<string, string>,
  missingSet?: Set<string>
): void {
  for (const node of nodes) {
    const orig = originalTextMap.get(node);
    if (!orig) continue;
    const trimmed = orig.trim();
    const cached = cache.get(trimmed);
    if (cached !== undefined) {
      const leading = orig.match(/^\s*/)?.[0] || '';
      const trailing = orig.match(/\s*$/)?.[0] || '';
      const nextVal = `${leading}${cached}${trailing}`;
      if (node.nodeValue !== nextVal) {
        node.nodeValue = nextVal;
      }
      lastAppliedTextMap.set(node, nextVal);
    } else if (missingSet) {
      missingSet.add(trimmed);
    }
  }

  for (const el of placeholderEls) {
    const orig = originalPlaceholderMap.get(el);
    if (!orig) continue;
    const trimmed = orig.trim();
    const cached = cache.get(trimmed);
    if (cached !== undefined) {
      if (el.getAttribute('placeholder') !== cached) {
        el.setAttribute('placeholder', cached);
      }
      lastAppliedPlaceholderMap.set(el, cached);
    } else if (missingSet) {
      missingSet.add(trimmed);
    }
  }

  for (const el of titleEls) {
    const orig = originalTitleMap.get(el);
    if (!orig) continue;
    const trimmed = orig.trim();
    const cached = cache.get(trimmed);
    if (cached !== undefined) {
      if (el.getAttribute('title') !== cached) {
        el.setAttribute('title', cached);
      }
      lastAppliedTitleMap.set(el, cached);
    } else if (missingSet) {
      missingSet.add(trimmed);
    }
  }
}

async function runTranslationPass(
  targetLang: string,
  epoch: number,
  ignoreCooldown = false
): Promise<{ translatedCount: number; failedCount: number }> {
  if (targetLang === 'en' || activeLang !== targetLang || epoch !== translationEpoch) {
    return { translatedCount: 0, failedCount: 0 };
  }

  const nodes = collectVisibleTextNodes();
  const placeholderEls = collectPlaceholderElements();
  const titleEls = collectTitleElements();
  const cache = getLangCache(targetLang);
  const inFlight = getInFlightSet(targetLang);
  const missingSet = new Set<string>();

  // 1. Apply all cached translations immediately (0ms)
  applyCachedTranslationsToDom(nodes, placeholderEls, titleEls, cache, missingSet);

  // Include document.title so the browser tab matches the active language
  if (typeof document !== 'undefined' && document.title) {
    if (originalDocTitle === null && /[A-Za-z]/.test(document.title)) {
      originalDocTitle = document.title;
    }
    if (originalDocTitle && isTranslatableText(originalDocTitle)) {
      const hitTitle = cache.get(originalDocTitle.trim());
      if (hitTitle) {
        if (document.title !== hitTitle) document.title = hitTitle;
      } else {
        missingSet.add(originalDocTitle.trim());
      }
    }
  }

  const now = Date.now();
  const missing = Array.from(missingSet).filter((text) => {
    if (inFlight.has(text)) return false;
    if (!ignoreCooldown) {
      const until = failedCooldown.get(`${targetLang}::${text}`);
      if (until && until > now) return false;
    }
    return true;
  });
  if (missing.length === 0) {
    setTranslatingIndicator(false);
    return { translatedCount: nodes.length > 0 && missingSet.size === 0 ? nodes.length : 0, failedCount: 0 };
  }

  setTranslatingIndicator(true);
  // Mark as in-flight so duplicate observer ticks don't re-request the same phrases
  missing.forEach((s) => inFlight.add(s));

  let translatedCount = 0;
  let failedCount = 0;

  // Send larger coordinated batches (90 items) so almost an entire screen completes together
  const BATCH_SIZE = 90;
  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    batches.push(missing.slice(i, i + BATCH_SIZE));
  }

  const fetchBatch = async (batch: string[]) => {
    try {
      const resp = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetLang, texts: batch }),
      });
      if (!resp.ok) {
        failedCount += batch.length;
        const retryAt = Date.now() + 4000;
        batch.forEach((src) => failedCooldown.set(`${targetLang}::${src}`, retryAt));
        return;
      }
      const data = (await resp.json()) as {
        translations?: string[];
        translatedFlags?: boolean[];
      };
      if (Array.isArray(data.translations)) {
        let added = 0;
        batch.forEach((src, idx) => {
          const tr = data.translations?.[idx];
          const ok = Array.isArray(data.translatedFlags)
            ? Boolean(data.translatedFlags[idx])
            : typeof tr === 'string' && tr.trim().length > 0 && tr.trim() !== src.trim();
          if (ok && typeof tr === 'string' && tr.trim()) {
            cache.set(src, tr.trim());
            failedCooldown.delete(`${targetLang}::${src}`);
            added += 1;
            translatedCount += 1;
          } else {
            failedCount += 1;
            failedCooldown.set(`${targetLang}::${src}`, Date.now() + 4000);
          }
        });
        if (added > 0) {
          persistCacheNow(targetLang);
          schedulePersistCache(targetLang);
        }

        // Paint newly translated strings immediately onto the live DOM + tab title
        if (epoch === translationEpoch && activeLang === targetLang && added > 0) {
          applyCachedTranslationsToDom(
            collectVisibleTextNodes(),
            collectPlaceholderElements(),
            collectTitleElements(),
            cache
          );
          if (originalDocTitle && cache.get(originalDocTitle.trim())) {
            document.title = cache.get(originalDocTitle.trim())!;
          }
        }
      }
    } catch {
      failedCount += batch.length;
      const retryAt = Date.now() + 4000;
      batch.forEach((src) => failedCooldown.set(`${targetLang}::${src}`, retryAt));
    } finally {
      batch.forEach((s) => inFlight.delete(s));
    }
  };

  try {
    const PARALLEL = 3;
    for (let i = 0; i < batches.length; i += PARALLEL) {
      if (epoch !== translationEpoch || activeLang !== targetLang) break;
      await Promise.all(batches.slice(i, i + PARALLEL).map((b) => fetchBatch(b)));
    }
  } finally {
    if (epoch === translationEpoch) {
      setTranslatingIndicator(false);
    }
  }

  return { translatedCount, failedCount };
}

function scheduleTranslationPass(targetLang: string, epoch: number, delayMs = 60): void {
  if (scheduledTimer !== null) {
    window.clearTimeout(scheduledTimer);
  }
  scheduledTimer = window.setTimeout(() => {
    scheduledTimer = null;
    void runTranslationPass(targetLang, epoch);
  }, delayMs);
}

function startDomTranslator(targetLang: string, epoch: number): void {
  stopObserver();
  activeLang = targetLang;
  if (typeof document === 'undefined' || !document.body) return;

  domObserver = new MutationObserver((mutations) => {
    if (activeLang !== targetLang || epoch !== translationEpoch) return;
    let needsPass = false;
    for (const m of mutations) {
      if (m.type === 'childList' && m.addedNodes.length > 0) {
        needsPass = true;
        break;
      }
      if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
        const tNode = m.target as Text;
        if (lastAppliedTextMap.get(tNode) !== tNode.nodeValue) {
          needsPass = true;
          break;
        }
      }
      if (m.type === 'attributes' && m.target instanceof Element) {
        const attr = m.attributeName;
        if (
          attr === 'placeholder' &&
          lastAppliedPlaceholderMap.get(m.target) !== m.target.getAttribute('placeholder')
        ) {
          needsPass = true;
          break;
        }
        if (
          attr === 'title' &&
          lastAppliedTitleMap.get(m.target) !== m.target.getAttribute('title')
        ) {
          needsPass = true;
          break;
        }
      }
    }
    if (needsPass) {
      scheduleTranslationPass(targetLang, epoch, 50);
    }
  });

  domObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['placeholder', 'title'],
  });
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------
export function setAdminTranslationLock(locked: boolean): void {
  if (locked) {
    adminLockDepth += 1;
    translationEpoch += 1;
    stopObserver();
    restoreAllNodesToEnglish();
    applyDocumentLangAndDir('en');
    return;
  }

  adminLockDepth = Math.max(0, adminLockDepth - 1);
  if (adminLockDepth === 0) {
    const saved = getSavedSiteLanguage();
    if (saved && saved !== 'en') {
      window.setTimeout(() => {
        if (!isAdminPanelLocked()) {
          void applySiteLanguage(saved);
        }
      }, 60);
    }
  }
}

export async function applySiteLanguage(langCode: string): Promise<{
  code: string;
  engine: 'indian-dom' | 'default';
  translatedCount: number;
  failedCount: number;
}> {
  const opt = getLanguageOption(langCode);
  const prevLang = activeLang;
  const myEpoch = ++translationEpoch;
  saveSiteLanguage(opt.code);
  clearLegacyGoogleTranslateCookies();

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LANGUAGE_EVENT, { detail: { code: opt.code } }));
  }

  // Always keep Admin Panel strictly in English
  if (isAdminPanelLocked() || opt.code === 'en') {
    applyDocumentLangAndDir('en');
    stopObserver();
    restoreAllNodesToEnglish();
    return { code: 'en', engine: 'default', translatedCount: 0, failedCount: 0 };
  }

  // Cleanly reset previous language text so stale words from another script never linger
  if (prevLang !== 'en' && prevLang !== opt.code) {
    restoreAllNodesToEnglish();
  }

  applyDocumentLangAndDir(opt.code);
  startDomTranslator(opt.code, myEpoch);
  let stats = await runTranslationPass(opt.code, myEpoch, true);
  // One fast automatic retry sweep if any string didn't finish on round 1
  if (stats.failedCount > 0 && myEpoch === translationEpoch && activeLang === opt.code) {
    await new Promise((r) => setTimeout(r, 450));
    if (myEpoch === translationEpoch && activeLang === opt.code) {
      const retryStats = await runTranslationPass(opt.code, myEpoch, true);
      stats = {
        translatedCount: stats.translatedCount + retryStats.translatedCount,
        failedCount: retryStats.failedCount,
      };
    }
  }
  return {
    code: opt.code,
    engine: 'indian-dom',
    translatedCount: stats.translatedCount,
    failedCount: stats.failedCount,
  };
}

export function initSavedSiteLanguage(): void {
  const saved = getSavedSiteLanguage();
  clearLegacyGoogleTranslateCookies();
  if (isAdminPanelLocked()) {
    applyDocumentLangAndDir('en');
    return;
  }
  applyDocumentLangAndDir(saved);
  if (saved !== 'en') {
    window.setTimeout(() => {
      if (!isAdminPanelLocked()) {
        void applySiteLanguage(saved);
      }
    }, 150);
  }
}

export function subscribeSiteLanguage(callback: (code: string) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (e: Event) => {
    const code = (e as CustomEvent<{ code?: string }>).detail?.code || getSavedSiteLanguage();
    callback(code);
  };
  window.addEventListener(LANGUAGE_EVENT, handler);
  return () => window.removeEventListener(LANGUAGE_EVENT, handler);
}

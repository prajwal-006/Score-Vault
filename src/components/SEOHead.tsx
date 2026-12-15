import { useEffect } from 'react';

export const CANONICAL_ORIGIN = 'https://scorevault.web.app';
export const DEFAULT_BRAND_NAME = 'SCORE VAULT';
export const DEFAULT_SEO_DESCRIPTION =
  'SCORE VAULT — Indian competitive exam mock tests, previous year question papers (PYQs), and structured passes for SBI Clerk, IBPS Clerk, SBI PO, IBPS PO & UPSC.';

export interface SEOHeadProps {
  title: string;
  description: string;
  canonicalPath?: string;
  keywords?: string;
  ogType?: 'website' | 'article' | 'profile';
  noIndex?: boolean;
  /** When true, uses `title` verbatim without appending `| SCORE VAULT`. */
  rawTitle?: boolean;
  /** Optional Schema.org JSON-LD object injected for rich search snippets. */
  structuredData?: Record<string, unknown> | null;
}

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLd(data: Record<string, unknown> | null | undefined): void {
  if (typeof document === 'undefined') return;
  const staticScript = document.getElementById('sv-static-seo-jsonld');
  const scriptId = 'sv-dynamic-seo-jsonld';
  const existing = document.getElementById(scriptId);
  if (!data) {
    if (existing) existing.remove();
    return;
  }
  if (staticScript) {
    staticScript.remove();
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

function normalizePath(path?: string): string {
  if (!path || path === '/home') return '/';
  return path.startsWith('/') ? path : `/${path}`;
}

/**
 * Dynamic SEO & OpenGraph head manager for SCORE VAULT.
 * Syncs page titles, meta descriptions, canonical URLs, OpenGraph/Twitter share cards,
 * and Schema.org JSON-LD per exam, PYQ section, and test deep link.
 */
export function SEOHead({
  title,
  description,
  canonicalPath = '/',
  keywords,
  ogType = 'website',
  noIndex = false,
  rawTitle = false,
  structuredData = null,
}: SEOHeadProps) {
  const cleanTitle = title.trim();
  const formattedTitle =
    rawTitle || cleanTitle.toLowerCase().includes('scorevault') || cleanTitle.toLowerCase().includes('score vault')
      ? cleanTitle
      : `${cleanTitle} | ${DEFAULT_BRAND_NAME}`;
  const cleanDescription = (description || DEFAULT_SEO_DESCRIPTION).trim().slice(0, 165);
  const safePath = normalizePath(canonicalPath);
  const runtimeOrigin =
    typeof window !== 'undefined' && window.location.origin && !window.location.origin.startsWith('null')
      ? window.location.origin
      : CANONICAL_ORIGIN;
  const canonicalUrl = `${runtimeOrigin}${safePath === '/' ? '' : safePath}`;
  const jsonLdKey = structuredData ? JSON.stringify(structuredData) : '';

  useEffect(() => {
    document.title = formattedTitle;

    upsertMetaTag('name', 'description', cleanDescription);
    if (keywords && keywords.trim()) {
      upsertMetaTag('name', 'keywords', keywords.trim());
    }
    upsertMetaTag('name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow');

    upsertCanonicalLink(canonicalUrl);

    // OpenGraph tags for WhatsApp, Telegram, LinkedIn, Facebook previews
    upsertMetaTag('property', 'og:type', ogType);
    upsertMetaTag('property', 'og:site_name', DEFAULT_BRAND_NAME);
    upsertMetaTag('property', 'og:title', formattedTitle);
    upsertMetaTag('property', 'og:description', cleanDescription);
    upsertMetaTag('property', 'og:url', canonicalUrl);

    // Twitter / X share cards
    upsertMetaTag('name', 'twitter:card', 'summary_large_image');
    upsertMetaTag('name', 'twitter:title', formattedTitle);
    upsertMetaTag('name', 'twitter:description', cleanDescription);

    // Schema.org JSON-LD
    upsertJsonLd(jsonLdKey ? (JSON.parse(jsonLdKey) as Record<string, unknown>) : null);
  }, [formattedTitle, cleanDescription, keywords, noIndex, canonicalUrl, ogType, jsonLdKey]);

  return null;
}

import { useEffect } from 'react';

export const CANONICAL_ORIGIN = 'https://scorevault.web.app';
export const DEFAULT_BRAND_NAME = 'Score Vault';
export const DEFAULT_OG_IMAGE = `${CANONICAL_ORIGIN}/og-image.jpg`;
export const DEFAULT_SEO_DESCRIPTION =
  'Attempt SBI Clerk, IBPS PO & UPSC mock tests, PYQs, TCS iON CBT & OMR papers with time-trap analytics & Mistake Vault on Score Vault.';

export interface SEOHeadProps {
  title: string;
  description: string;
  canonicalPath?: string;
  keywords?: string;
  ogType?: 'website' | 'article' | 'profile';
  ogImage?: string;
  noIndex?: boolean;
  /** When true, uses `title` verbatim without appending `| Score Vault`. */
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
 * Dynamic SEO & OpenGraph head manager for Score Vault.
 * Syncs page titles ("{Page Title} | Score Vault"), meta descriptions,
 * canonical URLs (https://scorevault.web.app{canonicalPath}), OpenGraph/Twitter
 * share cards, and Schema.org JSON-LD across all public pages.
 */
export function SEOHead({
  title,
  description,
  canonicalPath = '/',
  keywords,
  ogType = 'website',
  ogImage = DEFAULT_OG_IMAGE,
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
  const canonicalUrl = `${CANONICAL_ORIGIN}${safePath}`;
  const activeOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin.replace(/\/+$/, '')
      : CANONICAL_ORIGIN;
  const resolvedImage =
    ogImage === DEFAULT_OG_IMAGE
      ? `${activeOrigin}/og-image.jpg`
      : ogImage.startsWith('http')
        ? ogImage
        : `${activeOrigin}${ogImage.startsWith('/') ? '' : '/'}${ogImage}`;
  const jsonLdKey = structuredData ? JSON.stringify(structuredData) : '';

  useEffect(() => {
    document.title = formattedTitle;

    upsertMetaTag('name', 'description', cleanDescription);
    if (keywords && keywords.trim()) {
      upsertMetaTag('name', 'keywords', keywords.trim());
    }
    upsertMetaTag(
      'name',
      'robots',
      noIndex
        ? 'noindex, nofollow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    );

    upsertCanonicalLink(canonicalUrl);

    // OpenGraph tags for WhatsApp, Telegram, LinkedIn, Facebook & AI search previews
    upsertMetaTag('property', 'og:type', ogType);
    upsertMetaTag('property', 'og:locale', 'en_IN');
    upsertMetaTag('property', 'og:site_name', DEFAULT_BRAND_NAME);
    upsertMetaTag('property', 'og:title', formattedTitle);
    upsertMetaTag('property', 'og:description', cleanDescription);
    upsertMetaTag('property', 'og:url', canonicalUrl);
    upsertMetaTag('property', 'og:image', resolvedImage);
    upsertMetaTag('property', 'og:image:secure_url', resolvedImage);
    if (resolvedImage.endsWith('.jpg') || resolvedImage.endsWith('.jpeg')) {
      upsertMetaTag('property', 'og:image:type', 'image/jpeg');
      upsertMetaTag('property', 'og:image:width', '1200');
      upsertMetaTag('property', 'og:image:height', '630');
    } else if (resolvedImage.endsWith('.png')) {
      upsertMetaTag('property', 'og:image:type', 'image/png');
    }
    upsertMetaTag('property', 'og:image:alt', formattedTitle);

    // Twitter / X share cards
    upsertMetaTag('name', 'twitter:card', 'summary_large_image');
    upsertMetaTag('name', 'twitter:title', formattedTitle);
    upsertMetaTag('name', 'twitter:description', cleanDescription);
    upsertMetaTag('name', 'twitter:image', resolvedImage);
    upsertMetaTag('name', 'twitter:image:alt', formattedTitle);

    // Schema.org JSON-LD
    upsertJsonLd(jsonLdKey ? (JSON.parse(jsonLdKey) as Record<string, unknown>) : null);
  }, [formattedTitle, cleanDescription, keywords, noIndex, canonicalUrl, ogType, resolvedImage, jsonLdKey]);

  return null;
}

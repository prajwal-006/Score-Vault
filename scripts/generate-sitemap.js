import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SITE_ORIGIN = (process.env.PUBLIC_SITE_URL || 'https://scorevault.web.app').replace(/\/+$/, '');
const TODAY = new Date().toISOString().slice(0, 10);

// Strictly public, indexable semantic routes (zero private/account/runner/admin URLs)
const STATIC_PUBLIC_ROUTES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/explore', changefreq: 'weekly', priority: '0.9' },
  { path: '/exams', changefreq: 'daily', priority: '0.95' },
  { path: '/exams/sbi-clerk', changefreq: 'weekly', priority: '0.9' },
  { path: '/exams/sbi-clerk/pyq', changefreq: 'weekly', priority: '0.88' },
  { path: '/exams/ibps-clerk', changefreq: 'weekly', priority: '0.9' },
  { path: '/exams/ibps-clerk/pyq', changefreq: 'weekly', priority: '0.88' },
  { path: '/exams/sbi-po', changefreq: 'weekly', priority: '0.9' },
  { path: '/exams/sbi-po/pyq', changefreq: 'weekly', priority: '0.88' },
  { path: '/exams/ibps-po', changefreq: 'weekly', priority: '0.9' },
  { path: '/exams/ibps-po/pyq', changefreq: 'weekly', priority: '0.88' },
  { path: '/exams/upsc-cse', changefreq: 'weekly', priority: '0.88' },
  { path: '/exams/upsc-cse/pyq', changefreq: 'weekly', priority: '0.86' },
  { path: '/pricing', changefreq: 'weekly', priority: '0.95' },
  { path: '/passes', changefreq: 'weekly', priority: '0.95' },
  { path: '/active-recall', changefreq: 'weekly', priority: '0.82' },
  { path: '/rivals', changefreq: 'daily', priority: '0.85' },
  { path: '/planner', changefreq: 'weekly', priority: '0.75' },
  { path: '/refer', changefreq: 'monthly', priority: '0.65' },
  { path: '/about', changefreq: 'monthly', priority: '0.7' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.45' },
  { path: '/terms', changefreq: 'yearly', priority: '0.45' },
  { path: '/refunds', changefreq: 'yearly', priority: '0.45' },
  { path: '/legal/about', changefreq: 'monthly', priority: '0.7' },
  { path: '/legal/contact', changefreq: 'monthly', priority: '0.7' },
  { path: '/legal/terms', changefreq: 'yearly', priority: '0.45' },
  { path: '/legal/privacy', changefreq: 'yearly', priority: '0.45' },
  { path: '/legal/refund', changefreq: 'yearly', priority: '0.45' },
  { path: '/legal/disclaimer', changefreq: 'yearly', priority: '0.35' },
  { path: '/legal/grievance', changefreq: 'yearly', priority: '0.35' },
];

function slugifySeo(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

function readFileSafe(relPath) {
  const abs = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(abs)) return '';
  return fs.readFileSync(abs, 'utf8');
}

function extractSemanticExamRoutes() {
  const dynamicRoutes = [];

  // 1. Parse hierarchical tree exams, sub-exams, and mock tests from src/lib/upscTreeService.ts
  const upscSrc = readFileSafe('src/lib/upscTreeService.ts');
  if (upscSrc) {
    const nodeRegex =
      /id:\s*'([a-zA-Z0-9_-]+)'[^}]*?nodeType:\s*'(exam|sub_exam|test)'[^}]*?title:\s*'([^']+)'/g;
    let match;
    while ((match = nodeRegex.exec(upscSrc)) !== null) {
      const [, , nodeType, title] = match;
      const slug = slugifySeo(title);
      if (!slug) continue;
      if (nodeType === 'exam') {
        dynamicRoutes.push({ path: `/exams/${slug}`, changefreq: 'weekly', priority: '0.88' });
        dynamicRoutes.push({ path: `/exams/${slug}/pyq`, changefreq: 'weekly', priority: '0.85' });
      } else if (nodeType === 'test') {
        dynamicRoutes.push({ path: `/mock-test/${slug}`, changefreq: 'weekly', priority: '0.78' });
      }
    }
  }

  // 2. Parse catalog exams & presets from officialExamPatterns.ts and platformService.ts
  const examCatalogSources = [
    readFileSafe('src/data/officialExamPatterns.ts'),
    readFileSafe('src/lib/platformService.ts'),
  ].join('\n');
  if (examCatalogSources) {
    const legacyExamRegex =
      /id:\s*'([a-zA-Z0-9_-]+)'[\s\S]{0,160}?nodeType:\s*'(category|organization|exam)'[\s\S]{0,160}?name:\s*'([^']+)'/g;
    let exMatch;
    while ((exMatch = legacyExamRegex.exec(examCatalogSources)) !== null) {
      const [, id, nodeType, name] = exMatch;
      if (nodeType === 'exam') {
        dynamicRoutes.push({ path: `/exam/${encodeURIComponent(id)}`, changefreq: 'weekly', priority: '0.84' });
      }
      const slug = slugifySeo(name);
      if (slug && nodeType === 'exam') {
        dynamicRoutes.push({ path: `/exams/${slug}`, changefreq: 'weekly', priority: '0.85' });
      }
    }
  }

  return dynamicRoutes;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSitemapXml() {
  const entries = [...STATIC_PUBLIC_ROUTES, ...extractSemanticExamRoutes()];
  const seen = new Set();
  const uniqueEntries = entries.filter((entry) => {
    if (seen.has(entry.path)) return false;
    seen.add(entry.path);
    return true;
  });

  const urlNodes = uniqueEntries
    .map(
      (entry) => `  <url>
    <loc>${escapeXml(`${SITE_ORIGIN}${entry.path === '/' ? '/' : entry.path}`)}</loc>
    <lastmod>${TODAY}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlNodes}
</urlset>
`;
}

function main() {
  const xml = buildSitemapXml();
  const publicDir = path.join(ROOT_DIR, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  const publicSitemap = path.join(publicDir, 'sitemap.xml');
  fs.writeFileSync(publicSitemap, xml, 'utf8');

  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    fs.writeFileSync(path.join(distDir, 'sitemap.xml'), xml, 'utf8');
  }

  const urlCount = (xml.match(/<url>/g) || []).length;
  console.log(`[sitemap] Generated sitemap.xml with ${urlCount} public semantic URLs.`);
}

main();

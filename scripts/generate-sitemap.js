import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SITE_ORIGIN = 'https://scorevault.web.app';
const TODAY = new Date().toISOString().slice(0, 10);

const STATIC_ROUTES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/rivals', changefreq: 'daily', priority: '0.8' },
  { path: '/about', changefreq: 'monthly', priority: '0.7' },
  { path: '/pricing', changefreq: 'weekly', priority: '0.9' },
  { path: '/passes', changefreq: 'weekly', priority: '0.9' },
  { path: '/leaderboard', changefreq: 'daily', priority: '0.8' },
  { path: '/planner', changefreq: 'weekly', priority: '0.7' },
  { path: '/faq', changefreq: 'monthly', priority: '0.6' },
  { path: '/refer', changefreq: 'monthly', priority: '0.6' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.4' },
  { path: '/terms', changefreq: 'yearly', priority: '0.4' },
  { path: '/refunds', changefreq: 'yearly', priority: '0.4' },
  { path: '/legal/disclaimer', changefreq: 'yearly', priority: '0.3' },
  { path: '/legal/grievance', changefreq: 'yearly', priority: '0.3' },
];

function readFileSafe(relPath) {
  const abs = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(abs)) return '';
  return fs.readFileSync(abs, 'utf8');
}

function extractExamAndTestIds() {
  const examIds = new Set();
  const testIds = new Set();

  // 1. Extract UPSC & competitive tree exam/sub_exam/test node IDs from upscTreeService.ts
  const upscSrc = readFileSafe('src/lib/upscTreeService.ts');
  if (upscSrc) {
    const nodeBlockRegex =
      /id:\s*'([a-zA-Z0-9_-]+)'[\s\S]{0,220}?nodeType:\s*'(exam|sub_exam|category|test)'/g;
    let match;
    while ((match = nodeBlockRegex.exec(upscSrc)) !== null) {
      const [, id, nodeType] = match;
      if (nodeType === 'exam' || nodeType === 'sub_exam') {
        examIds.add(id);
      } else if (nodeType === 'test') {
        testIds.add(id);
      }
    }
  }

  // 2. Extract seeded exam & mock test IDs from seedPlatform.ts
  const seedSrc = readFileSafe('src/data/seedPlatform.ts');
  if (seedSrc) {
    const idRegex = /id:\s*'(exam_[a-zA-Z0-9_-]+|cat_[a-zA-Z0-9_-]+|org_[a-zA-Z0-9_-]+|test_[a-zA-Z0-9_-]+)'/g;
    let match;
    while ((match = idRegex.exec(seedSrc)) !== null) {
      const id = match[1];
      if (id.startsWith('test_')) {
        testIds.add(id);
      } else {
        examIds.add(id);
      }
    }
  }

  return {
    examIds: Array.from(examIds).sort(),
    testIds: Array.from(testIds).sort(),
  };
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
  const { examIds, testIds } = extractExamAndTestIds();
  const entries = [...STATIC_ROUTES];

  for (const examId of examIds) {
    entries.push({
      path: `/exam/${encodeURIComponent(examId)}`,
      changefreq: 'weekly',
      priority: '0.85',
    });
  }

  for (const testId of testIds) {
    entries.push({
      path: `/runner/${encodeURIComponent(testId)}`,
      changefreq: 'weekly',
      priority: '0.75',
    });
  }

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

  // Also mirror into dist/ when running post-build
  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    fs.writeFileSync(path.join(distDir, 'sitemap.xml'), xml, 'utf8');
  }

  const urlCount = (xml.match(/<url>/g) || []).length;
  console.log(`[sitemap] Generated sitemap.xml with ${urlCount} URLs.`);
}

main();

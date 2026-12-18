import type { SEOHeadProps } from '../components/SEOHead';
import type { ExplorerScreenView } from '../components/UpscExplorerFlow';
import { FIXED_BANKING_COURSES, SCORE_VAULT_BUSINESS } from '../data/scoreVaultCatalog';
import type { AppRoute, Exam, PricingPlan, UpscTreeNode } from '../types/platform';

export interface DeepLinkResolution {
  explorerView: ExplorerScreenView;
  pathIds: string[];
  categoryId: string | null;
  highlightedTestId: string | null;
}

/**
 * Converts an exam, section, or test heading into a clean, lowercase,
 * search-engine-friendly URL slug (e.g. "SBI Clerk" -> "sbi-clerk").
 */
export function slugifySeo(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

/**
 * Produces a concise canonical segment slug for a category node so
 * Previous Year Papers always resolve cleanly to `/pyq`, Full Length to
 * `/full-length`, and Sectional Tests to `/sectional-test`.
 */
export function getCategorySeoSlug(node: UpscTreeNode): string {
  const titleLower = node.title.toLowerCase();
  if (
    node.categoryType === 'pyp' ||
    /\b(pyq|pyp|previous\s*year)\b/i.test(titleLower)
  ) {
    return 'pyq';
  }
  if (
    node.categoryType === 'full' ||
    /\b(full\s*length|full\s*mock|full\s*test)\b/i.test(titleLower)
  ) {
    return 'full-length';
  }
  if (
    node.categoryType === 'sectional' ||
    /\b(sectional|subject\s*wise|topic\s*wise)\b/i.test(titleLower)
  ) {
    return 'sectional-test';
  }
  return slugifySeo(node.title) || node.id;
}

export function getNodeSeoSlug(node: UpscTreeNode): string {
  if (node.nodeType === 'category') {
    return getCategorySeoSlug(node);
  }
  return slugifySeo(node.title) || node.id;
}

/**
 * Builds the canonical, shareable, Google-indexable browser URL path for the
 * current explorer screen, exam/sub-exam hierarchy, and active section (e.g. PYQ).
 */
export function buildExplorerSeoPath(
  explorerView: ExplorerScreenView,
  pathIds: string[],
  activeCategoryId: string | null,
  nodesById: Map<string, UpscTreeNode>,
  highlightedTestId?: string | null
): string {
  if (explorerView === 'portal') return '/';
  if (explorerView === 'hub') return '/explore';
  if (explorerView === 'exams') return '/exams';
  if (explorerView === 'active_recall') return '/active-recall';

  if (explorerView === 'branch') {
    if (highlightedTestId) {
      const testNode = nodesById.get(highlightedTestId);
      if (testNode && testNode.nodeType === 'test') {
        const testSlug = slugifySeo(testNode.title) || testNode.id;
        return `/mock-test/${testSlug}`;
      }
    }

    const segments = pathIds
      .map((id) => nodesById.get(id))
      .filter((n): n is UpscTreeNode => Boolean(n))
      .map((n) => getNodeSeoSlug(n));

    if (segments.length === 0) return '/exams';

    if (activeCategoryId && activeCategoryId !== '__all__') {
      const catNode = nodesById.get(activeCategoryId);
      if (catNode) {
        const catSlug = getCategorySeoSlug(catNode);
        if (segments[segments.length - 1] !== catSlug) {
          segments.push(catSlug);
        }
      }
    }

    return `/exams/${segments.join('/')}`;
  }

  return '/';
}

/**
 * Resolves a purchased pass / pricing plan into the target Explore Exams
 * screen (`view`, `pathIds`, and optional `categoryId`) so the learner lands
 * directly on the exam page for the pass they just unlocked.
 */
export function resolveExplorerTargetForPlan(
  plan: PricingPlan | undefined | null,
  upscNodes: UpscTreeNode[]
): { explorerView: ExplorerScreenView; pathIds: string[]; categoryId: string | null } {
  if (!plan || upscNodes.length === 0 || plan.accessScope?.isAllAccess) {
    return { explorerView: 'exams', pathIds: [], categoryId: null };
  }

  const nodesById = new Map(upscNodes.map((n) => [n.id, n]));
  const isBoardNode = (n: UpscTreeNode) =>
    n.nodeType === 'board' || n.id === 'upsc_board' || n.id.startsWith('custom_root_');

  const buildBranchForNode = (
    target: UpscTreeNode
  ): { explorerView: ExplorerScreenView; pathIds: string[]; categoryId: string | null } => {
    let categoryId: string | null = null;
    let cursor: UpscTreeNode | undefined = target;
    if (cursor.nodeType === 'test') {
      cursor = nodesById.get(cursor.parentId);
    }
    if (cursor && cursor.nodeType === 'category') {
      categoryId = cursor.id;
      cursor = nodesById.get(cursor.parentId);
    }
    const chain: string[] = [];
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor.id) && !isBoardNode(cursor)) {
      seen.add(cursor.id);
      chain.unshift(cursor.id);
      cursor = nodesById.get(cursor.parentId);
    }
    if (chain.length === 0) {
      return { explorerView: 'exams', pathIds: [], categoryId: null };
    }
    return { explorerView: 'branch', pathIds: chain, categoryId };
  };

  const candidates = upscNodes.filter((n) => !isBoardNode(n));
  const examTokens = (plan.accessScope?.allowedExams || []).map((t) => t.trim()).filter(Boolean);

  for (const token of examTokens) {
    const exact = nodesById.get(token);
    if (exact && !isBoardNode(exact)) {
      return buildBranchForNode(exact);
    }
    const tokenSlug = slugifySeo(token);
    const matched = candidates.find(
      (n) => slugifySeo(n.id) === tokenSlug || slugifySeo(n.title) === tokenSlug
    );
    if (matched) {
      return buildBranchForNode(matched);
    }
  }

  // Fallback 1: match plan title against longest matching exam/sub-exam node title
  const planSlug = slugifySeo(plan.title);
  const byTitle = [...candidates]
    .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
    .sort((a, b) => b.title.length - a.title.length)
    .find((n) => {
      const nSlug = slugifySeo(n.title);
      return Boolean(nSlug) && planSlug.includes(nSlug);
    });
  if (byTitle) {
    return buildBranchForNode(byTitle);
  }

  // Fallback 2: match allowedCategories against top-level exam node title/id
  const cats = (plan.accessScope?.allowedCategories || []).map((c) => slugifySeo(String(c)));
  if (cats.length > 0) {
    const topMatch = candidates.find(
      (n) =>
        n.nodeType === 'exam' &&
        cats.some((cat) => slugifySeo(n.title).includes(cat) || slugifySeo(n.id).includes(cat))
    );
    if (topMatch) {
      return buildBranchForNode(topMatch);
    }
  }

  return { explorerView: 'exams', pathIds: [], categoryId: null };
}

/** Checks if a URL path should be resolved against the exam/PYQ/test hierarchy. */
export function isDeepLinkExplorerPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  return (
    clean === '/explore' ||
    clean === '/exams' ||
    clean.startsWith('/exams/') ||
    clean.startsWith('/pyq/') ||
    clean === '/pyq' ||
    clean.startsWith('/mock-test/')
  );
}

function getAncestorChain(
  node: UpscTreeNode,
  nodesById: Map<string, UpscTreeNode>
): UpscTreeNode[] {
  const chain: UpscTreeNode[] = [];
  const seen = new Set<string>();
  let cur: UpscTreeNode | undefined = node;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.nodeType !== 'board') {
      chain.unshift(cur);
    }
    cur = cur.parentId ? nodesById.get(cur.parentId) : undefined;
  }
  return chain;
}

function scoreNodeSegmentMatch(node: UpscTreeNode, rawSegment: string): number {
  const seg = slugifySeo(decodeURIComponent(rawSegment));
  if (!seg) return 0;

  if (node.id.toLowerCase() === seg) return 100;

  const titleSlug = slugifySeo(node.title);
  if (titleSlug === seg) return 96;

  if (node.nodeType === 'category') {
    const catSlug = getCategorySeoSlug(node);
    if (catSlug === seg) return 95;
    if (
      (seg === 'pyq' || seg === 'pyqs' || seg === 'pyp' || seg === 'previous-year' || seg === 'previous-year-papers') &&
      (node.categoryType === 'pyp' || /\b(pyq|pyp|previous\s*year)\b/i.test(node.title))
    ) {
      return 94;
    }
    if (
      (seg === 'full-length' || seg === 'full-mock' || seg === 'full-tests' || seg === 'full') &&
      (node.categoryType === 'full' || /\b(full\s*length|full\s*mock)\b/i.test(node.title))
    ) {
      return 94;
    }
    if (
      (seg === 'sectional' || seg === 'sectional-test' || seg === 'sectional-tests' || seg === 'subject-wise') &&
      (node.categoryType === 'sectional' || /\b(sectional|subject)\b/i.test(node.title))
    ) {
      return 94;
    }
  }

  // Prefix / token match (e.g., "sbi" matches "SBI Clerk", "upsc" matches "UPSC CSE")
  if (titleSlug.startsWith(`${seg}-`) || titleSlug.endsWith(`-${seg}`)) return 78;
  if (titleSlug.includes(seg) && seg.length >= 3) return 68;

  const segTokens = seg.split('-').filter((t) => t.length >= 2);
  if (segTokens.length > 0) {
    const titleTokens = new Set(titleSlug.split('-'));
    const hits = segTokens.filter((t) => titleTokens.has(t)).length;
    if (hits === segTokens.length) return 82;
    if (hits > 0 && hits / segTokens.length >= 0.5) return 55 + Math.round((hits / segTokens.length) * 15);
  }

  return 0;
}

function findBestNodeMatch(candidates: UpscTreeNode[], rawSegment: string): UpscTreeNode | null {
  let best: UpscTreeNode | null = null;
  let bestScore = 0;
  for (const node of candidates) {
    const score = scoreNodeSegmentMatch(node, rawSegment);
    if (score > bestScore) {
      bestScore = score;
      best = node;
    }
  }
  return bestScore >= 55 ? best : null;
}

function findPyqCategoryUnderNode(
  rootId: string,
  childrenByParent: Map<string, UpscTreeNode[]>
): { ancestorSubExams: string[]; category: UpscTreeNode } | null {
  const queue: Array<{ nodeId: string; subPath: string[] }> = [{ nodeId: rootId, subPath: [] }];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const { nodeId, subPath } = queue.shift()!;
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);

    const children = childrenByParent.get(nodeId) || [];
    const pyqCat = children.find(
      (c) =>
        c.nodeType === 'category' &&
        (c.categoryType === 'pyp' || /\b(pyq|pyp|previous\s*year)\b/i.test(c.title))
    );
    if (pyqCat) {
      return { ancestorSubExams: subPath, category: pyqCat };
    }
    for (const child of children) {
      if (child.nodeType === 'sub_exam' || child.nodeType === 'exam') {
        queue.push({ nodeId: child.id, subPath: [...subPath, child.id] });
      }
    }
  }
  return null;
}

/**
 * Resolves any search-engine deep link (e.g. `/exams/sbi-clerk`, `/exams/sbi-clerk/pyq`,
 * `/exams/upsc-cse/prelims/pyq`, `/pyq/upsc-cse`, `/mock-test/<slug>`) directly into
 * the exact Exam, Sub-Exam, PYQ/Section tab, or highlighted Test without forcing the
 * visitor through Page 1.
 */
export function resolveDeepLinkFromPath(
  pathname: string,
  nodes: UpscTreeNode[]
): DeepLinkResolution | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const lower = clean.toLowerCase();

  if (lower === '/explore') {
    return { explorerView: 'hub', pathIds: [], categoryId: null, highlightedTestId: null };
  }
  if (lower === '/exams') {
    return { explorerView: 'exams', pathIds: [], categoryId: null, highlightedTestId: null };
  }

  if (nodes.length === 0) return null;

  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const childrenByParent = new Map<string, UpscTreeNode[]>();
  for (const n of nodes) {
    if (n.nodeType === 'board') continue;
    const list = childrenByParent.get(n.parentId) || [];
    list.push(n);
    childrenByParent.set(n.parentId, list);
  }

  const publishedNodes = nodes.filter((n) => n.isPublished !== false && n.nodeType !== 'board');

  // 1. Direct Mock Test deep link: /mock-test/<test-slug-or-id>
  if (lower.startsWith('/mock-test/')) {
    const slug = clean.slice('/mock-test/'.length).split('/')[0];
    const testNodes = publishedNodes.filter((n) => n.nodeType === 'test');
    const matchedTest = findBestNodeMatch(testNodes, slug);
    if (matchedTest) {
      const chain = getAncestorChain(matchedTest, nodesById);
      const examSubPath = chain
        .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
        .map((n) => n.id);
      const catNode = chain.find((n) => n.nodeType === 'category');
      return {
        explorerView: 'branch',
        pathIds: examSubPath.length > 0 ? examSubPath : [matchedTest.parentId],
        categoryId: catNode ? catNode.id : null,
        highlightedTestId: matchedTest.id,
      };
    }
    return { explorerView: 'exams', pathIds: [], categoryId: null, highlightedTestId: null };
  }

  // 2. Direct PYQ deep link: /pyq or /pyq/<exam-slug>
  if (lower === '/pyq' || lower.startsWith('/pyq/')) {
    const segs = clean
      .slice('/pyq'.length)
      .split('/')
      .filter(Boolean);
    if (segs.length === 0) {
      const firstPyqCat = publishedNodes.find(
        (n) =>
          n.nodeType === 'category' &&
          (n.categoryType === 'pyp' || /\b(pyq|pyp|previous\s*year)\b/i.test(n.title))
      );
      if (firstPyqCat) {
        const chain = getAncestorChain(firstPyqCat, nodesById);
        const branchPath = chain
          .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
          .map((n) => n.id);
        return {
          explorerView: 'branch',
          pathIds: branchPath,
          categoryId: firstPyqCat.id,
          highlightedTestId: null,
        };
      }
      return { explorerView: 'exams', pathIds: [], categoryId: null, highlightedTestId: null };
    }

    const examNodes = publishedNodes.filter(
      (n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam'
    );
    const matchedExam = findBestNodeMatch(examNodes, segs[0]);
    if (matchedExam) {
      const baseChain = getAncestorChain(matchedExam, nodesById)
        .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
        .map((n) => n.id);
      const pyqHit = findPyqCategoryUnderNode(matchedExam.id, childrenByParent);
      if (pyqHit) {
        return {
          explorerView: 'branch',
          pathIds: [...baseChain, ...pyqHit.ancestorSubExams],
          categoryId: pyqHit.category.id,
          highlightedTestId: null,
        };
      }
      return {
        explorerView: 'branch',
        pathIds: baseChain,
        categoryId: null,
        highlightedTestId: null,
      };
    }
    return { explorerView: 'exams', pathIds: [], categoryId: null, highlightedTestId: null };
  }

  // 3. Hierarchical Exam / Sub-Exam / Section / Test deep link: /exams/<seg1>/<seg2>/...
  if (lower.startsWith('/exams/')) {
    const segments = clean
      .slice('/exams/'.length)
      .split('/')
      .filter(Boolean);

    if (segments.length === 0) {
      return { explorerView: 'exams', pathIds: [], categoryId: null, highlightedTestId: null };
    }

    const examCandidates = publishedNodes.filter((n) => n.nodeType === 'exam');
    const allBranchCandidates = publishedNodes.filter(
      (n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam'
    );

    const firstMatch =
      findBestNodeMatch(examCandidates, segments[0]) ||
      findBestNodeMatch(allBranchCandidates, segments[0]);

    if (!firstMatch) {
      // Fallback: check if the first segment directly matches a test title
      const directTest = findBestNodeMatch(
        publishedNodes.filter((n) => n.nodeType === 'test'),
        segments[0]
      );
      if (directTest) {
        const chain = getAncestorChain(directTest, nodesById);
        return {
          explorerView: 'branch',
          pathIds: chain
            .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
            .map((n) => n.id),
          categoryId: chain.find((n) => n.nodeType === 'category')?.id ?? null,
          highlightedTestId: directTest.id,
        };
      }
      return { explorerView: 'exams', pathIds: [], categoryId: null, highlightedTestId: null };
    }

    const pathIds = getAncestorChain(firstMatch, nodesById)
      .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
      .map((n) => n.id);
    let currentParentId = firstMatch.id;
    let categoryId: string | null = null;
    let highlightedTestId: string | null = null;

    for (let i = 1; i < segments.length; i += 1) {
      const seg = segments[i];
      const segSlug = slugifySeo(decodeURIComponent(seg));
      const directChildren = (childrenByParent.get(currentParentId) || []).filter(
        (c) => c.isPublished !== false
      );

      // Direct child match (sub-exam, category, or test)
      const directHit = findBestNodeMatch(directChildren, seg);
      if (directHit) {
        if (directHit.nodeType === 'exam' || directHit.nodeType === 'sub_exam') {
          pathIds.push(directHit.id);
          currentParentId = directHit.id;
        } else if (directHit.nodeType === 'category') {
          categoryId = directHit.id;
          currentParentId = directHit.id;
        } else if (directHit.nodeType === 'test') {
          highlightedTestId = directHit.id;
        }
        continue;
      }

      // Smart shortcut: e.g. `/exams/upsc-cse/pyq` jumps straight into nested Prelims -> PYQ
      if (
        segSlug === 'pyq' ||
        segSlug === 'pyqs' ||
        segSlug === 'pyp' ||
        segSlug === 'previous-year'
      ) {
        const nestedPyq = findPyqCategoryUnderNode(currentParentId, childrenByParent);
        if (nestedPyq) {
          pathIds.push(...nestedPyq.ancestorSubExams);
          categoryId = nestedPyq.category.id;
          currentParentId = nestedPyq.category.id;
          continue;
        }
      }

      // Smart nested descendant search for any sub-exam, category, or test under current branch
      const descendants: UpscTreeNode[] = [];
      const q = [...directChildren];
      const seen = new Set<string>();
      while (q.length > 0) {
        const cur = q.shift()!;
        if (seen.has(cur.id)) continue;
        seen.add(cur.id);
        descendants.push(cur);
        const kids = (childrenByParent.get(cur.id) || []).filter((c) => c.isPublished !== false);
        q.push(...kids);
      }

      const descHit = findBestNodeMatch(descendants, seg);
      if (descHit) {
        const chain = getAncestorChain(descHit, nodesById);
        const branchIds = chain
          .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
          .map((n) => n.id);
        if (branchIds.length > 0) {
          pathIds.splice(0, pathIds.length, ...branchIds);
        }
        if (descHit.nodeType === 'category') {
          categoryId = descHit.id;
          currentParentId = descHit.id;
        } else if (descHit.nodeType === 'test') {
          const catAncestor = chain.find((n) => n.nodeType === 'category');
          if (catAncestor) categoryId = catAncestor.id;
          highlightedTestId = descHit.id;
        } else {
          currentParentId = descHit.id;
        }
      }
    }

    return {
      explorerView: 'branch',
      pathIds,
      categoryId,
      highlightedTestId,
    };
  }

  return null;
}

function buildBreadcrumbList(
  origin: string,
  items: Array<{ name: string; path: string }>
): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: `${origin}${item.path === '/' ? '/' : item.path}`,
    })),
  };
}

/**
 * Generates dynamic, search-optimized <title>, <meta name="description">, canonical path,
 * keywords, and Schema.org JSON-LD for every route, exam, PYQ section, pass, and test.
 * All structured data strictly matches visible on-page content. Never includes any phone number.
 */
export function buildSeoMetaForState(params: {
  route: AppRoute;
  explorerView: ExplorerScreenView;
  explorerPathIds: string[];
  explorerCategoryId: string | null;
  highlightedTestId: string | null;
  nodesById: Map<string, UpscTreeNode>;
  examsById?: Map<string, Exam>;
  pricingPlans?: PricingPlan[];
  origin?: string;
}): SEOHeadProps {
  const {
    route,
    explorerView,
    explorerPathIds,
    explorerCategoryId,
    highlightedTestId,
    nodesById,
    examsById,
    pricingPlans = [],
    origin = 'https://scorevault.web.app',
  } = params;

  const cleanOrigin = origin.replace(/\/+$/, '');

  const orgSchema = {
    '@type': ['Organization', 'EducationalOrganization'],
    name: SCORE_VAULT_BUSINESS.brandName,
    url: `${cleanOrigin}/`,
    email: SCORE_VAULT_BUSINESS.supportEmail,
    founder: {
      '@type': 'Person',
      name: SCORE_VAULT_BUSINESS.proprietor,
    },
    areaServed: 'IN',
    address: {
      '@type': 'PostalAddress',
      streetAddress:
        '677/A, Sri Laxminarayana Nilaya, Near Nagalingeshwara Temple, KHB Colony, 2nd Stage, Vinoba Nagar',
      addressLocality: 'Shivamogga',
      addressRegion: 'Karnataka',
      postalCode: '577204',
      addressCountry: 'IN',
    },
  };

  if (route.view === 'home') {
    if (explorerView === 'branch') {
      const pathNodes = explorerPathIds
        .map((id) => nodesById.get(id))
        .filter((n): n is UpscTreeNode => Boolean(n));
      const leafNode = pathNodes[pathNodes.length - 1];
      const catNode =
        explorerCategoryId && explorerCategoryId !== '__all__'
          ? nodesById.get(explorerCategoryId) ?? null
          : null;
      const testNode = highlightedTestId ? nodesById.get(highlightedTestId) ?? null : null;
      const canonicalPath = buildExplorerSeoPath(
        explorerView,
        explorerPathIds,
        explorerCategoryId,
        nodesById,
        highlightedTestId
      );

      const branchCrumbs: Array<{ name: string; path: string }> = [
        { name: 'Home', path: '/' },
        { name: 'Exams', path: '/exams' },
      ];
      let runningSegments = '';
      for (const node of pathNodes) {
        runningSegments += `/${getNodeSeoSlug(node)}`;
        branchCrumbs.push({ name: node.title, path: `/exams${runningSegments}` });
      }
      if (catNode) {
        const catSlug = getCategorySeoSlug(catNode);
        branchCrumbs.push({ name: catNode.title, path: `/exams${runningSegments}/${catSlug}` });
      }

      if (testNode) {
        const examLabel = leafNode?.title || 'Competitive Exam';
        branchCrumbs.push({ name: testNode.title, path: canonicalPath });
        return {
          title: `${testNode.title} — ${examLabel}`,
          description: `Attempt ${testNode.title} for ${examLabel} on SCORE VAULT with real exam timer, negative marking, instant score analysis, and detailed solutions.`,
          canonicalPath,
          keywords: `${testNode.title}, ${examLabel} mock test, ${examLabel} PYQ, SCORE VAULT`,
          structuredData: {
            '@context': 'https://schema.org',
            '@graph': [
              orgSchema,
              buildBreadcrumbList(cleanOrigin, branchCrumbs),
              {
                '@type': 'Quiz',
                name: testNode.title,
                educationalLevel: examLabel,
                url: `${cleanOrigin}${canonicalPath}`,
                provider: orgSchema,
              },
            ],
          },
        };
      }

      if (leafNode && catNode) {
        return {
          title: `${leafNode.title} ${catNode.title}`,
          description: `Practice ${leafNode.title} ${catNode.title} online on SCORE VAULT. Real exam interface, instant analytics, and detailed solutions.`,
          canonicalPath,
          keywords: `${leafNode.title}, ${leafNode.title} ${catNode.title}, ${leafNode.title} mock test, ${leafNode.title} PYQ, SCORE VAULT`,
          structuredData: {
            '@context': 'https://schema.org',
            '@graph': [
              orgSchema,
              buildBreadcrumbList(cleanOrigin, branchCrumbs),
              {
                '@type': 'CollectionPage',
                name: `${leafNode.title} ${catNode.title}`,
                url: `${cleanOrigin}${canonicalPath}`,
                isPartOf: { '@type': 'WebSite', name: 'SCORE VAULT', url: `${cleanOrigin}/` },
                publisher: orgSchema,
              },
            ],
          },
        };
      }

      if (leafNode) {
        return {
          title: `${leafNode.title} Mock Tests & PYQs`,
          description: `Direct access to ${leafNode.title} full-length mock tests, sectional tests, and previous year question papers (PYQ) on SCORE VAULT.`,
          canonicalPath,
          keywords: `${leafNode.title} mock test, ${leafNode.title} PYQ, ${leafNode.title} test series, SCORE VAULT`,
          structuredData: {
            '@context': 'https://schema.org',
            '@graph': [
              orgSchema,
              buildBreadcrumbList(cleanOrigin, branchCrumbs),
              {
                '@type': 'Course',
                name: `${leafNode.title} Test Series & PYQs`,
                description: `Online mock test series and previous year question papers for ${leafNode.title} on SCORE VAULT.`,
                url: `${cleanOrigin}${canonicalPath}`,
                provider: orgSchema,
              },
            ],
          },
        };
      }
    }

    if (explorerView === 'exams') {
      return {
        title: 'SCORE VAULT — Explore Banking & UPSC Mock Tests, PYQs & Passes',
        rawTitle: true,
        description:
          'Browse Banking (SBI Clerk, SBI CBO, SBI PO, IBPS Clerk, IBPS PO, RBI Grade B) and UPSC mock tests, sectional drills, and PYQs on SCORE VAULT.',
        canonicalPath: '/',
        keywords:
          'SBI Clerk mock test, IBPS PO mock test, UPSC CSE PYQ, competitive exam test series, SCORE VAULT',
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'WebSite',
              name: 'SCORE VAULT',
              url: `${cleanOrigin}/`,
              potentialAction: {
                '@type': 'SearchAction',
                target: `${cleanOrigin}/exams/{search_term_string}`,
                'query-input': 'required name=search_term_string',
              },
            },
            orgSchema,
            {
              '@type': 'CollectionPage',
              name: 'SCORE VAULT Explore Exams Directory',
              url: `${cleanOrigin}/`,
              publisher: orgSchema,
            },
          ],
        },
      };
    }

    if (explorerView === 'hub') {
      return {
        title: 'Explore Tracks — Test Series & Active Recall',
        description:
          'Choose your preparation track on SCORE VAULT: full-length mock tests, PYQs, and Active Recall drills.',
        canonicalPath: '/explore',
        keywords: 'SCORE VAULT explore, mock tests, active recall, PYQs',
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: 'Explore Tracks', path: '/explore' },
            ]),
          ],
        },
      };
    }

    if (explorerView === 'active_recall') {
      return {
        title: 'Active Recall Practice',
        description:
          'Sharpen retention with rapid Active Recall practice sets across Indian competitive exams on SCORE VAULT.',
        canonicalPath: '/active-recall',
        keywords: 'Active Recall, exam revision, SCORE VAULT',
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: 'Active Recall Practice', path: '/active-recall' },
            ]),
          ],
        },
      };
    }

    return {
      title: 'ScoreVault — Mock Tests, PYQs & Exam Prep',
      rawTitle: true,
      description:
        'Attempt SBI Clerk, IBPS PO & UPSC mock tests, PYQs, TCS iON CBT & OMR papers with time-trap analytics & Mistake Vault on ScoreVault.',
      canonicalPath: '/',
      keywords:
        'ScoreVault, SBI Clerk mock test, IBPS PO mock test, UPSC PYQ, Indian competitive exams, online test series, TCS iON CBT, Mistake Vault',
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            name: 'SCORE VAULT',
            alternateName: 'ScoreVault',
            url: `${cleanOrigin}/`,
            potentialAction: {
              '@type': 'SearchAction',
              target: `${cleanOrigin}/exams/{search_term_string}`,
              'query-input': 'required name=search_term_string',
            },
          },
          {
            '@type': 'WebApplication',
            name: 'ScoreVault',
            url: `${cleanOrigin}/`,
            applicationCategory: 'EducationalApplication',
            operatingSystem: 'Web, Android, iOS',
            inLanguage: ['en', 'hi'],
            featureList: [
              'Exam-Hall TCS iON CBT & Calm Warm-Paper Interface',
              'UPSC Prelims Paper Booklet with Digital OMR Bubble Sheet',
              'Bilingual EN/HI Instant Switch & Regional Exam Languages',
              'Negative-Mark Leakage & Confidence Calibration Analytics',
              '4-Quadrant Time-Trap vs Speed Matrix',
              'Filterable Solutions with Personal Notes & Mistake Vault',
            ],
            offers: {
              '@type': 'AggregateOffer',
              priceCurrency: 'INR',
              lowPrice: '0',
              highPrice: '1499',
            },
          },
          orgSchema,
          {
            '@type': 'FAQPage',
            mainEntity: [
              {
                '@type': 'Question',
                "name": 'Which exams are available on ScoreVault?',
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: 'ScoreVault provides full-length mock tests, sectional drills, and previous year question papers (PYQs) for SBI Clerk, IBPS Clerk, SBI PO, IBPS PO, UPSC CSE Prelims & Mains, and structured exam passes.',
                },
              },
              {
                '@type': 'Question',
                name: 'What exam-hall features does ScoreVault offer during a mock test?',
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: 'ScoreVault includes dual CBT themes (TCS iON Exam-Hall CBT and Calm Warm-Paper), Prelims Digital OMR with Booklet Seal, strict sectional timers, option strike-through elimination, 3-level confidence tags (100% Sure, 50:50 Logic, Guess), calculator, rough scratchpad, bilingual EN/HI toggle, and continuous auto-save recovery.',
                },
              },
              {
                '@type': 'Question',
                name: 'What post-test analytics and solution tools are included?',
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: 'After submitting a test, ScoreVault generates a Performance Autopsy with cutoff comparison, Negative-Mark Leakage meter, 4-Quadrant Time-Trap vs Speed matrix, topper pace comparison, test leaderboard, filterable step-by-step solutions, personal notes, and 1-click Mistake Vault revision drills.',
                },
              },
            ],
          },
        ],
      },
    };
  }

  switch (route.view) {
    case 'passes': {
      // Strictly synchronize Course + Offer JSON-LD with visible pass cards on /passes
      const overrideById = new Map(pricingPlans.map((p) => [p.id, p]));
      const visiblePassEntries: Array<{
        id: string;
        title: string;
        priceINR: number;
        description: string;
      }> = [];
      const seen = new Set<string>();

      for (const fixed of FIXED_BANKING_COURSES) {
        seen.add(fixed.id);
        const override = overrideById.get(fixed.id);
        if (override && override.isActive === false) continue;
        const inclusions =
          override?.highlights && override.highlights.length > 0
            ? override.highlights
            : fixed.inclusions;
        visiblePassEntries.push({
          id: fixed.id,
          title: override?.title?.trim() || fixed.title,
          priceINR: override?.priceINR ?? fixed.priceINR,
          description: inclusions.join(' · '),
        });
      }
      for (const plan of pricingPlans) {
        if (seen.has(plan.id) || !plan.isActive) continue;
        visiblePassEntries.push({
          id: plan.id,
          title: plan.title,
          priceINR: plan.priceINR,
          description:
            plan.highlights?.length ? plan.highlights.join(' · ') : plan.description || plan.title,
        });
      }

      const courseItems = visiblePassEntries.map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'Course',
          name: item.title,
          description: item.description,
          url: `${cleanOrigin}/passes`,
          provider: orgSchema,
          offers: {
            '@type': 'Offer',
            price: String(item.priceINR),
            priceCurrency: 'INR',
            availability: 'https://schema.org/InStock',
            url: `${cleanOrigin}/passes`,
            category: 'Exam Test Series Pass',
          },
        },
      }));

      return {
        title: 'Courses & Passes — Banking Exam Test Series Pricing',
        description:
          'SCORE VAULT exam passes in INR: SBI Clerk Pass (₹499), IBPS Clerk Pass (₹499), SBI PO & IBPS PO Pass (₹999), and Banking All-in-One Combo (₹1,499).',
        canonicalPath: '/passes',
        keywords:
          'SCORE VAULT passes, SBI Clerk Pass 499, IBPS Clerk Pass 499, SBI PO IBPS PO Pass 999, Banking All-in-One Combo 1499',
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: 'Courses & Passes', path: '/passes' },
            ]),
            {
              '@type': 'ItemList',
              name: 'SCORE VAULT Exam Passes',
              itemListElement: courseItems,
            },
          ],
        },
      };
    }
    case 'purchased_courses':
      return {
        title: 'My Unlocked Exams',
        description: 'Access your unlocked exam passes, mock tests, and PYQs on SCORE VAULT.',
        canonicalPath: '/courses',
        noIndex: true,
      };
    case 'revision':
      return {
        title: 'Mistake Vault',
        description: 'Review and master your saved exam mistakes inside SCORE VAULT.',
        canonicalPath: '/revision',
        noIndex: true,
      };
    case 'planner':
      return {
        title: 'Exam Calendar & Updates',
        description: 'Track upcoming exam dates, mock schedules, and notifications on SCORE VAULT.',
        canonicalPath: '/planner',
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: 'Exam Calendar', path: '/planner' },
            ]),
          ],
        },
      };
    case 'refer':
      return {
        title: 'Refer & Earn — SCORE VAULT',
        description: 'Invite fellow banking and competitive exam aspirants to SCORE VAULT.',
        canonicalPath: '/refer',
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: 'Refer & Earn', path: '/refer' },
            ]),
          ],
        },
      };
    case 'exam': {
      const exam = examsById?.get(route.examId);
      const examName = exam?.name?.trim() || route.examId.replace(/[_-]+/g, ' ').toUpperCase();
      const canonicalPath = `/exam/${encodeURIComponent(route.examId)}`;
      return {
        title: `${examName} Mock Tests & PYQs`,
        description:
          exam?.description?.trim() ||
          `Practice ${examName} full-length mock tests, sectional drills, and previous year question papers (PYQs) on ScoreVault.`,
        canonicalPath,
        keywords: `${examName} mock test, ${examName} PYQ, ${examName} test series, ScoreVault`,
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: 'Exams', path: '/exams' },
              { name: examName, path: canonicalPath },
            ]),
            {
              '@type': 'Course',
              name: `${examName} Test Series & PYQs`,
              description:
                exam?.description?.trim() ||
                `Complete ${examName} mock test series and PYQs on ScoreVault.`,
              url: `${cleanOrigin}${canonicalPath}`,
              provider: orgSchema,
            },
          ],
        },
      };
    }
    case 'rivals': {
      const cleanHandle = (route.query || '').trim().replace(/^@+/, '').toLowerCase();
      if (cleanHandle) {
        const canonicalPath = `/rivals/${encodeURIComponent(cleanHandle)}`;
        return {
          title: `@${cleanHandle} — Public Rival Profile`,
          description: `View @${cleanHandle}'s public competitive exam rating, tier, accuracy stats, and challenge scorecard on ScoreVault.`,
          canonicalPath,
          keywords: `${cleanHandle}, ScoreVault rival profile, UPSC ranker profile, banking aspirant leaderboard`,
          ogType: 'profile',
          noIndex: false,
          structuredData: {
            '@context': 'https://schema.org',
            '@graph': [
              orgSchema,
              buildBreadcrumbList(cleanOrigin, [
                { name: 'Home', path: '/' },
                { name: 'Rivals', path: '/rivals' },
                { name: `@${cleanHandle}`, path: canonicalPath },
              ]),
              {
                '@type': 'ProfilePage',
                name: `@${cleanHandle} — ScoreVault Rival Profile`,
                url: `${cleanOrigin}${canonicalPath}`,
                mainEntity: {
                  '@type': 'Person',
                  alternateName: `@${cleanHandle}`,
                },
              },
            ],
          },
        };
      }
      return {
        title: 'Rivals & Public Aspirant Profiles',
        description:
          'Search public aspirant profiles by @username, compare mock accuracy ratings, and connect with study rivals on ScoreVault.',
        canonicalPath: '/rivals',
        keywords: 'ScoreVault rivals, study friends, aspirant leaderboard, public rival profiles',
        noIndex: false,
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: 'Rivals', path: '/rivals' },
            ]),
            {
              '@type': 'CollectionPage',
              name: 'ScoreVault Public Rival Profiles',
              url: `${cleanOrigin}/rivals`,
              publisher: orgSchema,
            },
          ],
        },
      };
    }
    case 'profile':
    case 'settings':
    case 'history':
    case 'progress':
    case 'notifications':
    case 'runner':
    case 'blitz':
    case 'analysis':
      return {
        title: 'SCORE VAULT Workspace',
        description: 'Personal study workspace inside SCORE VAULT.',
        canonicalPath: `/${route.view}`,
        noIndex: true,
      };
    case 'legal': {
      const sectionTitles: Record<string, string> = {
        about: 'About Us',
        contact: 'Contact Us',
        terms: 'Terms & Conditions',
        privacy: 'Privacy Policy',
        refund: 'Refund & Cancellation Policy',
        grievance: 'Grievance Redressal',
        disclaimer: 'Disclaimer',
      };
      const sec = route.section || 'about';
      const label = sectionTitles[sec] || 'Legal & Policies';
      return {
        title: label,
        description: `${label} for SCORE VAULT (${SCORE_VAULT_BUSINESS.legalStructure}, Proprietor: ${SCORE_VAULT_BUSINESS.proprietor}, Shivamogga, Karnataka — ${SCORE_VAULT_BUSINESS.supportEmail}).`,
        canonicalPath: `/legal/${sec}`,
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [
            orgSchema,
            buildBreadcrumbList(cleanOrigin, [
              { name: 'Home', path: '/' },
              { name: label, path: `/legal/${sec}` },
            ]),
          ],
        },
      };
    }
    case 'admin':
      return {
        title: 'Admin Console',
        description: 'SCORE VAULT administrative panel.',
        canonicalPath: '/admin',
        noIndex: true,
      };
    default:
      return {
        title: 'SCORE VAULT — Mock Tests, PYQs & Exam Prep',
        rawTitle: true,
        description:
          'SCORE VAULT — Indian competitive exam mock tests, previous year papers (PYQs), and structured exam passes.',
        canonicalPath: '/',
        structuredData: {
          '@context': 'https://schema.org',
          '@graph': [orgSchema],
        },
      };
  }
}

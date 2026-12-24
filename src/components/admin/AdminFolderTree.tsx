import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Folder,
  FolderOpen,
  Gamepad2,
  KeyRound,
  Layers,
  LayoutGrid,
  Search,
  Settings,
  Shield,
  Tag,
  Users,
  X,
} from 'lucide-react';
import type { ExamSheetSource } from '../../lib/sheetAccessService';
import type { UpscTreeNode } from '../../types/platform';

export type TreeSectionId =
  | 'overview'
  | 'handbook'
  | 'exams'
  | 'free_mocks'
  | 'memory_games'
  | 'hub_buttons'
  | 'plans'
  | 'coupons'
  | 'referrals'
  | 'payments'
  | 'manual_qr'
  | 'notifications'
  | 'faqs'
  | 'students'
  | 'comments'
  | 'locations'
  | 'team'
  | 'features'
  | 'settings'
  | 'contact'
  | 'policies'
  | 'google_files'
  | 'env_vars'
  | 'errors';

export type TreeFolderId = 'content' | 'money' | 'people' | 'website';

export interface AdminTreeItem {
  id: TreeSectionId;
  label: string;
  hint: string;
  moduleKey?: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface AdminTreeFolder {
  id: TreeFolderId;
  label: string;
  summary: string;
  folderModuleKey?: string;
  items: AdminTreeItem[];
}

export const ADMIN_TREE_FOLDERS: ReadonlyArray<AdminTreeFolder> = [
  {
    id: 'content',
    label: 'Exams & Content',
    summary: '',
    folderModuleKey: 'exams_folder',
    items: [
      { id: 'exams', label: 'All Exams', hint: '', moduleKey: 'exams_folder', icon: Layers },
      { id: 'memory_games', label: 'Games', hint: '', moduleKey: 'memory_games', icon: Gamepad2 },
      { id: 'hub_buttons', label: 'Home Buttons', hint: '', moduleKey: 'hub_buttons', icon: LayoutGrid },
    ],
  },
  {
    id: 'money',
    label: 'Money & Offers',
    summary: '',
    items: [
      { id: 'plans', label: 'Passes & Coupons', hint: 'Prices, Coupons, Referrals', moduleKey: 'plans', icon: Tag },
      { id: 'payments', label: 'Payments & QR', hint: 'Orders, Ledger, UPI QR', moduleKey: 'payments', icon: CreditCard },
    ],
  },
  {
    id: 'people',
    label: 'Students & Alerts',
    summary: '',
    items: [
      { id: 'students', label: 'Students & Maps', hint: 'Activity History, Locations Map', moduleKey: 'students', icon: Users },
      { id: 'notifications', label: 'Alerts & Inbox', hint: 'Banners, Push, Queries, Reviews, FAQs', moduleKey: 'notifications', icon: Bell },
      { id: 'team', label: 'Team & Hierarchy', hint: 'Co-Owner + Admin Levels 3, 2, 1', moduleKey: 'team', icon: Shield },
    ],
  },
  {
    id: 'website',
    label: 'Website & Docs',
    summary: '',
    folderModuleKey: 'admin_root',
    items: [
      { id: 'settings', label: 'Settings & Look', hint: 'General, Features, Theme, Links', moduleKey: 'settings', icon: Settings },
      { id: 'google_files', label: 'Google Files & Sync', hint: 'Drive, Sync Status, Access, Handbook', moduleKey: 'admin_root', icon: FolderOpen },
      { id: 'env_vars', label: 'Env Vars', hint: '', icon: KeyRound },
      { id: 'errors', label: 'Errors', hint: '', moduleKey: 'error_logs', icon: AlertTriangle },
    ],
  },
];

const LEGACY_SECTION_OWNER: Partial<Record<TreeSectionId, TreeSectionId>> = {
  free_mocks: 'exams',
  coupons: 'plans',
  referrals: 'plans',
  manual_qr: 'payments',
  locations: 'students',
  faqs: 'notifications',
  comments: 'notifications',
  features: 'settings',
  contact: 'settings',
  policies: 'google_files',
  handbook: 'google_files',
};

export function resolveCanonicalTreeSection(sectionId: TreeSectionId): TreeSectionId {
  return LEGACY_SECTION_OWNER[sectionId] || sectionId;
}

export function findFolderForSection(sectionId: TreeSectionId): AdminTreeFolder | undefined {
  const canonical = resolveCanonicalTreeSection(sectionId);
  return ADMIN_TREE_FOLDERS.find((f) => f.items.some((it) => it.id === canonical));
}

export function findTreeItem(sectionId: TreeSectionId): AdminTreeItem | undefined {
  const canonical = resolveCanonicalTreeSection(sectionId);
  for (const folder of ADMIN_TREE_FOLDERS) {
    const hit = folder.items.find((it) => it.id === canonical);
    if (hit) return hit;
  }
  return undefined;
}

interface AdminTreeSidebarProps {
  activeSection: TreeSectionId;
  modulesMap: Record<string, string>;
  exams: UpscTreeNode[];
  examSources: ExamSheetSource[];
  onSelectSection: (id: TreeSectionId) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function AdminTreeSidebar({
  activeSection,
  exams,
  onSelectSection,
}: AdminTreeSidebarProps) {
  const [search, setSearch] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    content: true,
    money: false,
    people: false,
    website: false,
  });

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const q = search.trim().toLowerCase();
  const canonicalActive = resolveCanonicalTreeSection(activeSection);

  const visibleFolders = useMemo(() => {
    if (!q) return ADMIN_TREE_FOLDERS;
    return ADMIN_TREE_FOLDERS.map((folder) => ({
      ...folder,
      items: folder.items.filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.hint.toLowerCase().includes(q) ||
          folder.label.toLowerCase().includes(q)
      ),
    })).filter((f) => f.items.length > 0);
  }, [q]);

  const matchingExams = useMemo(() => {
    if (!q) return exams;
    return exams.filter((e) => e.title.toLowerCase().includes(q));
  }, [exams, q]);

  return (
    <nav className="p-3 pb-16 space-y-2.5 overflow-y-auto overscroll-contain h-full">
      {/* Search Box */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find folder, file or exam..."
          aria-label="Search admin folders and files"
          className="w-full h-9 pl-8 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Root Home */}
      <button
        type="button"
        onClick={() => onSelectSection('overview')}
        className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
          activeSection === 'overview'
            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
            : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <FolderOpen className="w-4 h-4 shrink-0 text-amber-500" />
        <span className="truncate">All Folders</span>
      </button>

      {/* Nested Folder Tree */}
      <div className="space-y-1">
        {visibleFolders.map((folder) => {
          const isOpen = q ? true : Boolean(expandedFolders[folder.id]);
          const folderHasActive = folder.items.some((it) => it.id === canonicalActive);

          return (
            <div key={folder.id} className="space-y-0.5">
              {/* Folder Row */}
              <button
                type="button"
                onClick={() => toggleFolder(folder.id)}
                className={`w-full flex items-center gap-1.5 px-2 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                  folderHasActive && !isOpen
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
                {isOpen ? (
                  <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span className="text-xs font-semibold truncate flex-1">{folder.label}</span>
                <span className="text-[11px] tabular-nums text-slate-400 shrink-0">{folder.items.length}</span>
              </button>

              {/* Children inside Folder */}
              {isOpen && (
                <div className="ml-4 pl-2.5 border-l border-slate-200 dark:border-slate-800 space-y-0.5">
                  {folder.items.map((item) => {
                    const Icon = item.icon;
                    const active = canonicalActive === item.id;

                    return (
                      <div key={item.id} className="space-y-0.5">
                        <div
                          className={`group flex items-center gap-1 rounded-lg transition-colors ${
                            active
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectSection(item.id)}
                            className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 text-left cursor-pointer"
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-xs font-medium truncate">{item.label}</span>
                          </button>
                        </div>

                        {/* Navigation-only exam list (links live strictly inside All Exams) */}
                        {item.id === 'exams' && matchingExams.length > 0 && (
                          <div className="ml-3 pl-2 border-l border-slate-200 dark:border-slate-800 space-y-0.5 py-0.5">
                            {matchingExams.map((exam) => (
                              <button
                                key={exam.id}
                                type="button"
                                onClick={() => onSelectSection('exams')}
                                className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded-md text-left text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <span className="text-[11px] font-medium truncate flex-1">{exam.title}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {visibleFolders.length === 0 && (
          <p className="px-2 py-6 text-xs text-slate-500 text-center">
            No matching folder or file.
          </p>
        )}
      </div>
    </nav>
  );
}

interface AdminFolderHomeProps {
  modulesMap: Record<string, string>;
  exams: UpscTreeNode[];
  examSources: ExamSheetSource[];
  stats: {
    students: number;
    orders: number;
    revenueInr: number;
    tests: number;
  };
  currentFolderId?: TreeFolderId | null;
  onSelectFolder?: (id: TreeFolderId | null) => void;
  onOpenSection: (id: TreeSectionId) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

/**
 * Clean Finder-style Folder Browser for the Admin Panel home screen.
 * Navigation only — each Google Sheet/Folder link lives strictly in one single screen.
 */
export function AdminFolderHome({
  exams,
  stats,
  currentFolderId: controlledFolderId,
  onSelectFolder,
  onOpenSection,
}: AdminFolderHomeProps) {
  const [internalFolderId, setInternalFolderId] = useState<TreeFolderId | null>(null);
  const currentFolderId = controlledFolderId !== undefined ? controlledFolderId : internalFolderId;
  const setCurrentFolderId = (id: TreeFolderId | null) => {
    if (controlledFolderId === undefined) setInternalFolderId(id);
    onSelectFolder?.(id);
  };

  const currentFolder = currentFolderId
    ? ADMIN_TREE_FOLDERS.find((f) => f.id === currentFolderId) || null
    : null;

  return (
    <div className="space-y-6">
      {/* Quiet Single-Line Summary Numbers (No Box Soup) */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2 px-1 text-sm">
        <div>
          <span className="text-xs text-slate-500 dark:text-slate-400">Students</span>
          <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">{stats.students}</p>
        </div>
        <div>
          <span className="text-xs text-slate-500 dark:text-slate-400">Orders</span>
          <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">{stats.orders}</p>
        </div>
        <div>
          <span className="text-xs text-slate-500 dark:text-slate-400">Revenue</span>
          <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            ₹{stats.revenueInr.toLocaleString('en-IN')}
          </p>
        </div>
        <div>
          <span className="text-xs text-slate-500 dark:text-slate-400">Live Tests</span>
          <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">{stats.tests}</p>
        </div>
      </div>

      {/* Breadcrumb Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
          <button
            type="button"
            onClick={() => setCurrentFolderId(null)}
            className={`inline-flex items-center gap-1.5 cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 ${
              !currentFolder ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <FolderOpen className="w-4 h-4 text-amber-500" />
            All Folders
          </button>

          {currentFolder && (
            <>
              <ChevronRight className="w-4 h-4 text-slate-400" />
              <span className="text-slate-900 dark:text-white">{currentFolder.label}</span>
            </>
          )}
        </div>

        {currentFolder && (
          <button
            type="button"
            onClick={() => setCurrentFolderId(null)}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
        )}
      </div>

      {/* LEVEL 1: 4 Clean Main Folders */}
      {!currentFolder && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {ADMIN_TREE_FOLDERS.map((folder) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => setCurrentFolderId(folder.id)}
              className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-500 p-5 transition-all cursor-pointer flex items-center gap-4"
            >
              <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/50 flex items-center justify-center shrink-0">
                <Folder className="w-6 h-6 text-amber-500 group-hover:hidden" />
                <FolderOpen className="w-6 h-6 text-amber-500 hidden group-hover:block" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {folder.label}
                  </h3>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 shrink-0" />
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* LEVEL 2: Inside a Selected Folder (Navigation Only — Zero Duplicate Links) */}
      {currentFolder && (
        <div className="space-y-5">
          {currentFolder.id === 'content' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Exams ({exams.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onOpenSection('exams')}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Open All Exams
                </button>
              </div>
              {exams.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
                  No exams yet. Open <b>All Exams</b> to create one.
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  {exams.map((exam) => (
                    <button
                      key={exam.id}
                      type="button"
                      onClick={() => onOpenSection('exams')}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Folder className="w-5 h-5 text-amber-500 shrink-0" />
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {exam.title}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
              Sections
            </h3>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {currentFolder.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenSection(item.id)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-5 h-5 text-slate-500 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0" />
                      <p className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate">
                        {item.label}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

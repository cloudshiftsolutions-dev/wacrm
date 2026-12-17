'use client';

import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  Database,
  File as FileIcon,
  Folder,
  IndianRupee,
  Loader2,
  Plus,
  Search,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { DocumentDrawer } from '@/components/documents/document-drawer';
import { DocumentMenu } from '@/components/documents/document-menu';
import { DocumentViewer } from '@/components/documents/document-viewer';
import { CHIP, FileTile, KIND_BG, formatBytes } from '@/components/documents/file-tile';
import { UploadDialog } from '@/components/documents/upload-dialog';
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import { Button } from '@/components/ui/button';
import { GatedButton } from '@/components/ui/gated-button';
import { useCan } from '@/hooks/use-can';
import { getDateLocale } from '@/i18n/date-locale';
import {
  documentsApi,
  notifyDocumentsChanged,
  useDocumentsVersion,
  type DocumentRecord,
  type FolderRecord,
  type LibraryStats,
  type ListParams,
} from '@/lib/documents/client';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 50;
const FILTERS = ['all', 'contacts', 'deals', 'inbox', 'unlinked'] as const;
type Filter = (typeof FILTERS)[number];

const ROOT = 'flex min-h-0 flex-1 flex-col bg-card dark:bg-background';
const GUTTER = 'px-4 sm:px-6 lg:px-8';
/* Columns: name / linked to / added by / added / size / menu.
 * Phone keeps name + menu; tablet adds linked-to and size. */
const GRID =
  'grid items-center gap-3 pl-4 pr-1.5 grid-cols-[minmax(0,1fr)_32px] md:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_76px_32px] xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1.7fr)_120px_110px_76px_32px]';
const CARD = 'rounded-[12px] border border-border bg-card p-4';
const EMPTY =
  'rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground';

export default function DocumentsPage() {
  const t = useTranslations('Documents.page');
  const tKind = useTranslations('Documents.kinds');
  const tGate = useTranslations('GatedButton');
  const dateLocale = getDateLocale(useLocale());
  const canEdit = useCan('send-messages');
  const version = useDocumentsVersion();

  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [filter, setFilter] = useState<Filter>('all');
  /** null = every folder, 'none' = files in no folder, else a folder id. */
  const [folder, setFolder] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');

  const [openId, setOpenId] = useState<string | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dropped, setDropped] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [newFolder, setNewFolder] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const params = useMemo<ListParams>(
    () => ({
      q: query || undefined,
      folderId: folder ?? undefined,
      linkedTo: filter === 'contacts' ? 'contact' : filter === 'deals' ? 'deal' : undefined,
      unlinked: filter === 'unlinked' || undefined,
      source: filter === 'inbox' ? 'inbox' : undefined,
      limit: PAGE_SIZE,
    }),
    [query, folder, filter],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([documentsApi.list(params), documentsApi.folders(), documentsApi.stats()])
      .then(([list, f, s]) => {
        if (cancelled) return;
        setDocs(list.documents);
        setTotal(list.total);
        setFolders(f.folders);
        setStats(s.stats);
        setError(null);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('errorLoad')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, version]);

  const visible = docs;

  async function loadMore() {
    setLoadingMore(true);
    try {
      const next = await documentsApi.list({ ...params, offset: docs.length });
      setDocs((d) => [...d, ...next.documents]);
      setTotal(next.total);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errorLoad'));
    } finally {
      setLoadingMore(false);
    }
  }

  async function createFolder() {
    const name = (newFolder ?? '').trim();
    if (!name) return setNewFolder(null);
    try {
      await documentsApi.createFolder(name);
      setNewFolder(null);
      notifyDocumentsChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('folderFailed'));
    }
  }

  function openUpload(files: File[] = []) {
    setDropped(files);
    setUploadOpen(true);
  }

  if (loading) {
    return (
      <div className={cn(ROOT, 'items-center justify-center')}>
        <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />
      </div>
    );
  }

  if (error) {
    return (
      <div className={cn(ROOT, 'items-center justify-center gap-3 px-4')}>
        <p className="text-sm text-destructive">{error}</p>
        <Button
          variant="outline"
          onClick={() => window.location.reload()}
          className={settingsGhostButtonClass}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }

  const uploadButton = (
    <GatedButton
      canAct={canEdit}
      gateReason={tGate('reasons.uploadDocuments')}
      onClick={() => openUpload()}
      className={cn(settingsPrimaryButtonClass, 'gap-2 font-medium')}
    >
      <Upload className="size-4" strokeWidth={1.5} />
      {t('upload')}
    </GatedButton>
  );

  const unfiled = stats ? stats.total_files - folders.reduce((n, f) => n + f.file_count, 0) : 0;
  const activeFolderName =
    folder === 'none' ? t('noFolder') : folders.find((f) => f.id === folder)?.name;
  const filtered = !!query || folder !== null || filter !== 'all';
  const filterCounts: Partial<Record<Filter, number>> = stats
    ? {
        all: stats.total_files,
        contacts: stats.on_contacts,
        deals: stats.on_deals,
        inbox: stats.from_chats,
        unlinked: stats.unlinked,
      }
    : {};

  return (
    <div
      className={ROOT}
      onDragOver={(e) => {
        if (!canEdit || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!canEdit || !e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragOver(false);
        openUpload([...e.dataTransfer.files]);
      }}
    >
      {/* Head */}
      <div className={cn('shrink-0 pt-4 sm:pt-5 lg:pt-6', GUTTER)}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-[20px] leading-7 font-medium tracking-[-0.01em] text-foreground md:text-[22px]">
              {t('title')}
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t('subtitle')}</p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-[260px] sm:flex-none">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
                strokeWidth={1.5}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('search')}
                aria-label={t('search')}
                className="h-9 w-full rounded-[8px] border border-border bg-card pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            </label>
            {uploadButton}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            'grid items-start gap-8 pt-6 pb-8 sm:pb-10 2xl:grid-cols-[minmax(0,1fr)_304px]',
            GUTTER,
          )}
        >
          <div className="min-w-0">
            {/* Folders */}
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-medium">{t('folders')}</h2>
              {activeFolderName && (
                <button
                  type="button"
                  onClick={() => setFolder(null)}
                  className={cn(
                    CHIP,
                    'border border-border text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <span className="truncate">{activeFolderName}</span>
                  <X className="size-3" strokeWidth={1.5} />
                </button>
              )}
            </div>
            <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-3">
              {folders.map((f) => (
                <FolderCard
                  key={f.id}
                  name={f.name}
                  count={t('fileCount', { count: f.file_count })}
                  active={folder === f.id}
                  onClick={() => setFolder(folder === f.id ? null : f.id)}
                />
              ))}
              <FolderCard
                name={t('noFolder')}
                count={t('fileCount', { count: Math.max(0, unfiled) })}
                active={folder === 'none'}
                plain
                onClick={() => setFolder(folder === 'none' ? null : 'none')}
              />
              {canEdit &&
                (newFolder === null ? (
                  <button
                    type="button"
                    onClick={() => setNewFolder('')}
                    className="flex min-h-[66px] items-center justify-center gap-2 rounded-[12px] border border-dashed border-border text-sm text-muted-foreground outline-none hover:bg-card-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <Plus className="size-4" strokeWidth={1.5} />
                    {t('newFolder')}
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      createFolder();
                    }}
                    className="flex min-h-[66px] items-center gap-2 rounded-[12px] border border-foreground px-3"
                  >
                    <input
                      autoFocus
                      value={newFolder}
                      maxLength={80}
                      onChange={(e) => setNewFolder(e.target.value)}
                      onBlur={createFolder}
                      onKeyDown={(e) => e.key === 'Escape' && setNewFolder(null)}
                      placeholder={t('folderName')}
                      aria-label={t('folderName')}
                      className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                    />
                  </form>
                ))}
            </div>

            {/* Files */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-[15px] font-medium">
                {t('files')}
                <span className="font-mono text-[11px] leading-none text-muted-foreground tabular-nums">
                  {total}
                </span>
              </h2>
              <div
                role="tablist"
                className="inline-flex max-w-full overflow-x-auto rounded-[8px] bg-muted p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {FILTERS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={filter === key}
                    onClick={() => setFilter(key)}
                    className={cn(
                      'flex h-[30px] items-center gap-1.5 rounded-[6px] px-2.5 text-sm whitespace-nowrap',
                      filter === key
                        ? 'bg-card text-foreground shadow-[0_0_0_1px_var(--border)]'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t(`filters.${key}`)}
                    {filterCounts[key] !== undefined && (
                      <span className="font-mono text-[11px] leading-none text-muted-foreground tabular-nums">
                        {filterCounts[key]}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {visible.length === 0 ? (
              <div className={cn(EMPTY, dragOver && 'border-primary bg-primary-soft')}>
                <p className="mb-1 font-medium text-foreground">
                  {filtered ? t('emptyFilterTitle') : t('emptyTitle')}
                </p>
                <p>{filtered ? t('emptyFilterHint') : t('emptyHint')}</p>
                {!filtered && <div className="mt-4 flex justify-center">{uploadButton}</div>}
              </div>
            ) : (
              <div
                className={cn(
                  'overflow-hidden rounded-[12px] border border-border',
                  dragOver && 'border-primary',
                )}
              >
                <div
                  className={cn(GRID, 'hidden h-10 bg-card-2 text-xs text-muted-foreground md:grid')}
                >
                  <span>{t('table.name')}</span>
                  <span>{t('table.linkedTo')}</span>
                  <span className="hidden xl:block">{t('table.addedBy')}</span>
                  <span className="hidden xl:block">{t('table.added')}</span>
                  <span>{t('table.size')}</span>
                  <span />
                </div>
                {visible.map((d) => (
                  <div
                    key={d.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setViewId(d.id)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setViewId(d.id);
                      }
                    }}
                    className={cn(
                      GRID,
                      'min-h-[60px] cursor-pointer border-t border-border py-2 text-sm outline-none hover:bg-card-2 focus-visible:bg-card-2 max-md:[&:nth-child(2)]:border-t-0',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FileTile name={d.name} kind={d.kind} />
                      <div className="min-w-0">
                        <p className="truncate text-foreground">{d.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {folders.find((f) => f.id === d.folder_id)?.name ?? t('noFolder')}
                          <span className="md:hidden"> · {formatBytes(d.size_bytes)}</span>
                        </p>
                      </div>
                    </div>
                    <div className="hidden min-w-0 gap-1.5 overflow-hidden md:flex">
                      {d.links.length === 0 ? (
                        <span className="text-[13px] text-muted-foreground">{t('notLinked')}</span>
                      ) : (
                        d.links.map((l) => (
                          <span key={l.id} className={cn(CHIP, 'min-w-0 bg-card-2 text-foreground')}>
                            {l.contact ? (
                              <User className="size-3 shrink-0" strokeWidth={1.5} />
                            ) : (
                              <IndianRupee className="size-3 shrink-0" strokeWidth={1.5} />
                            )}
                            <span className="truncate">
                              {l.contact ? l.contact.name || l.contact.phone : l.deal?.title}
                            </span>
                          </span>
                        ))
                      )}
                    </div>
                    <span className="hidden truncate text-[13px] text-muted-foreground xl:block">
                      {d.uploaded_by_name ?? '—'}
                    </span>
                    <span className="hidden truncate text-[13px] text-muted-foreground xl:block">
                      {format(new Date(d.created_at), 'PP', { locale: dateLocale })}
                    </span>
                    <span className="hidden font-mono text-[13px] text-muted-foreground tabular-nums md:block">
                      {formatBytes(d.size_bytes)}
                    </span>
                    <DocumentMenu
                      doc={d}
                      onOpen={() => setViewId(d.id)}
                      onDetails={() => setOpenId(d.id)}
                    />
                  </div>
                ))}
              </div>
            )}

            {docs.length < total && (
              <div className="mt-4 flex justify-center">
                <Button
                  variant="outline"
                  disabled={loadingMore}
                  onClick={loadMore}
                  className={settingsGhostButtonClass}
                >
                  {loadingMore ? t('loading') : t('loadMore', { count: total - docs.length })}
                </Button>
              </div>
            )}
          </div>

          {/* Side panel */}
          {stats && (
            <aside className="grid gap-4 md:grid-cols-2 2xl:grid-cols-1">
              <div className={CARD}>
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-medium">{t('storage')}</h2>
                  <span className="text-xs text-muted-foreground">
                    {t('fileCount', { count: stats.total_files })}
                  </span>
                </div>
                <p className="mt-2.5 font-mono text-[22px] leading-7 tabular-nums">
                  {formatBytes(stats.total_bytes)}
                </p>
                {stats.by_kind.length > 0 && (
                  <>
                    <div
                      role="img"
                      aria-label={t('storageByType')}
                      className="my-3.5 flex h-2 gap-0.5"
                    >
                      {stats.by_kind.map((k) => (
                        <span
                          key={k.kind}
                          className={cn('min-w-1 rounded-[2px]', KIND_BG[k.kind])}
                          style={{ flexGrow: Math.max(1, k.bytes) }}
                        />
                      ))}
                    </div>
                    <ul className="grid gap-2">
                      {stats.by_kind.map((k) => (
                        <li key={k.kind} className="flex items-center gap-2 text-[13px]">
                          <span className={cn('size-2 shrink-0 rounded-[2px]', KIND_BG[k.kind])} />
                          {tKind(k.kind)}
                          <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">
                            {formatBytes(k.bytes)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="mt-3.5 flex items-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <Database className="size-3.5 shrink-0" strokeWidth={1.5} />
                  {t('storagePrivate')}
                </p>
              </div>

              <div className={CARD}>
                <h2 className="mb-1.5 text-[15px] font-medium">{t('glance')}</h2>
                {(
                  [
                    ['contacts', stats.on_contacts],
                    ['deals', stats.on_deals],
                    ['inbox', stats.from_chats],
                    ['unlinked', stats.unlinked],
                  ] as const
                ).map(([key, value]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className="flex h-9 w-full items-center justify-between gap-2 border-b border-border text-left text-[13px] text-muted-foreground last:border-b-0 hover:text-foreground"
                  >
                    {t(`glanceRows.${key}`)}
                    <span className="font-mono text-foreground tabular-nums">{value}</span>
                  </button>
                ))}
              </div>
            </aside>
          )}
        </div>
      </div>

      <DocumentViewer
        docs={visible}
        viewId={viewId}
        onChange={setViewId}
        onDetails={(id) => {
          setViewId(null);
          setOpenId(id);
        }}
      />
      <DocumentDrawer
        documentId={openId}
        onOpenChange={(o) => !o && setOpenId(null)}
        onView={(id) => {
          setOpenId(null);
          setViewId(id);
        }}
      />
      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        initialFiles={dropped}
        defaultFolderId={folder && folder !== 'none' ? folder : null}
      />
    </div>
  );
}

function FolderCard({
  name,
  count,
  active,
  plain,
  onClick,
}: {
  name: string;
  count: string;
  active: boolean;
  /** The "no folder" bucket: neutral tile instead of the accent one. */
  plain?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex min-h-[66px] min-w-0 items-center gap-3 rounded-[12px] border bg-card p-3.5 text-left transition-colors outline-none hover:bg-card-2 focus-visible:ring-2 focus-visible:ring-ring/50',
        active ? 'border-foreground' : 'border-border',
      )}
    >
      <span
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-[8px]',
          plain ? 'bg-muted text-muted-foreground' : 'bg-primary-soft text-primary',
        )}
      >
        {plain ? (
          <FileIcon className="size-4" strokeWidth={1.5} />
        ) : (
          <Folder className="size-4" strokeWidth={1.5} />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm text-foreground">{name}</span>
        <span className="block font-mono text-xs text-muted-foreground tabular-nums">{count}</span>
      </span>
    </button>
  );
}

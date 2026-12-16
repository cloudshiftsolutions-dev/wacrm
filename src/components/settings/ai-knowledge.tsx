'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileText, Loader2, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import {
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from './settings-layout';
import { useTranslations } from 'next-intl';

interface DocSummary {
  id: string;
  title: string;
  updated_at: string;
}

/** Editor target: 'new' when creating, a doc id when editing, null when closed. */
type EditTarget = 'new' | string | null;

const labelClass = 'mb-1.5 block text-[13px] text-muted-foreground';
const iconButtonClass =
  'grid size-9 shrink-0 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50';

/** "2 Dec" style date for the list; empty when the value is not a date. */
function formatDocDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function AiKnowledgeCard({
  accountId,
  canEdit,
  hasEmbeddingsKey,
  onCountChange,
}: {
  accountId: string | null;
  canEdit: boolean;
  hasEmbeddingsKey: boolean;
  /** Told the number of documents once loaded, and whenever it changes. */
  onCountChange?: (count: number) => void;
}) {
  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EditTarget>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  // Sheet + confirm dialog. `sheetMode` and `deleteTarget` outlive the
  // open flag so the text does not change while they animate out.
  const [sheetMode, setSheetMode] = useState<'add' | 'edit'>('add');
  const [docLoading, setDocLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DocSummary | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const openRequestRef = useRef(0);
  const loadedAccountIdRef = useRef<string | null>(null);
  const t = useTranslations('Settings.aiKnowledge');

  const fetchDocs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/knowledge');
      const data = await res.json();
      if (res.ok) setDocs(data.documents ?? []);
      else toast.error(data.error ?? t('loadFailed'));
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accountId || loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    void fetchDocs();
  }, [accountId, fetchDocs]);

  const docCount = docs.length;
  useEffect(() => {
    if (loading) return;
    onCountChange?.(docCount);
  }, [loading, docCount, onCountChange]);

  const openNew = () => {
    openRequestRef.current += 1;
    setDocLoading(false);
    setSheetMode('add');
    setEditing('new');
    setTitle('');
    setContent('');
  };

  // The sheet opens straight away and shows a spinner until the full
  // document arrives. A newer open/close makes a late answer a no-op.
  const openEdit = async (id: string) => {
    const request = ++openRequestRef.current;
    setSheetMode('edit');
    setEditing(id);
    setTitle('');
    setContent('');
    setDocLoading(true);
    try {
      const res = await fetch(`/api/ai/knowledge/${id}`);
      const data = await res.json();
      if (openRequestRef.current !== request) return;
      if (!res.ok) {
        toast.error(data.error ?? t('openFailed'));
        setEditing(null);
        return;
      }
      setTitle(data.title ?? '');
      setContent(data.content ?? '');
    } catch {
      if (openRequestRef.current !== request) return;
      toast.error(t('openFailed'));
      setEditing(null);
    } finally {
      if (openRequestRef.current === request) setDocLoading(false);
    }
  };

  const cancelEdit = () => {
    openRequestRef.current += 1;
    setDocLoading(false);
    setEditing(null);
    setTitle('');
    setContent('');
  };

  const save = async () => {
    if (!title.trim() || !content.trim()) {
      toast.error(t('titleContentRequired'));
      return;
    }
    setSaving(true);
    try {
      const isNew = editing === 'new';
      const res = await fetch(
        isNew ? '/api/ai/knowledge' : `/api/ai/knowledge/${editing}`,
        {
          method: isNew ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title.trim(), content: content.trim() }),
        },
      );
      const data = await res.json();
      if (res.ok) {
        // A 200 with `warning` means saved but indexing degraded.
        if (data.warning) toast.warning(data.warning);
        else toast.success(isNew ? t('saveSuccessNew') : t('saveSuccessUpdate'));
        cancelEdit();
        await fetchDocs();
      } else {
        toast.error(data.error ?? t('saveFailed'));
      }
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      const res = await fetch(`/api/ai/knowledge/${id}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success(t('removeSuccess'));
        setDocs((d) => d.filter((x) => x.id !== id));
      } else {
        const data = await res.json();
        toast.error(data.error ?? t('removeFailed'));
      }
    } catch {
      toast.error(t('removeFailed'));
    }
  };

  const askRemove = (doc: DocSummary) => {
    setDeleteTarget(doc);
    setDeleteOpen(true);
  };

  const confirmRemove = () => {
    setDeleteOpen(false);
    if (deleteTarget) void remove(deleteTarget.id);
  };

  const reindex = async () => {
    setReindexing(true);
    try {
      const res = await fetch('/api/ai/knowledge/reindex', { method: 'POST' });
      const data = await res.json();
      const failed: string[] = Array.isArray(data.failed) ? data.failed : [];
      const keywordOnly: string[] = Array.isArray(data.keyword_only) ? data.keyword_only : [];
      if (res.ok && failed.length > 0) {
        const titleById = new Map(docs.map((d) => [d.id, d.title]));
        toast.error(
          t('reindexWithFailures', {
            reindexed: data.reindexed,
            total: data.total,
            failedCount: failed.length,
            titles: failed.map((id) => titleById.get(id) ?? id).join(', '),
          }),
        );
      } else if (res.ok && data.success && keywordOnly.length > 0) {
        toast.warning(
          t('reindexKeywordOnly', {
            count: data.reindexed,
            keywordOnlyCount: keywordOnly.length,
          }),
        );
      } else if (res.ok && data.success) {
        toast.success(t('reindexSuccess', { count: data.reindexed }));
      } else {
        toast.error(data.error ?? t('reindexFailed'));
      }
    } catch {
      toast.error(t('reindexFailed'));
    } finally {
      setReindexing(false);
    }
  };

  const addButton = (
    <Button
      type="button"
      onClick={openNew}
      className={cn(settingsPrimaryButtonClass, 'gap-2 font-normal')}
    >
      <Plus className="size-4" strokeWidth={1.5} />
      {t('addDoc')}
    </Button>
  );

  return (
    <div className="max-w-[1104px] px-4 pt-6 pb-10 sm:px-6 lg:px-8">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="min-w-[240px] flex-1 text-[13px] leading-5 text-muted-foreground">
          {t('intro')}
        </p>
        {canEdit && (
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={reindex}
              disabled={reindexing || loading || docs.length === 0}
              title={t('reindexTooltip')}
              className={cn(settingsGhostButtonClass, 'gap-2 font-normal')}
            >
              <RefreshCw
                className={cn('size-4', reindexing && 'animate-spin')}
                strokeWidth={1.5}
              />
              {t('reindex')}
            </Button>
            {addButton}
          </>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          {t('loading')}
        </div>
      ) : docs.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
          <span className="mb-1 block font-medium text-foreground">{t('emptyTitle')}</span>
          {t('emptyDesc')}
          {canEdit && <div className="mt-4">{addButton}</div>}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-[12px] border border-border">
          {docs.map((doc) => {
            const date = formatDocDate(doc.updated_at);
            return (
              <li
                key={doc.id}
                className="flex items-center gap-3 border-t border-border px-4 py-3 transition-colors first:border-t-0 hover:bg-muted/40"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-muted text-muted-foreground">
                  <FileText className="size-4" strokeWidth={1.5} />
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {doc.title}
                  </span>
                </div>
                {date && (
                  <span className="hidden font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums md:block">
                    {date}
                  </span>
                )}
                {canEdit && (
                  <>
                    <button
                      type="button"
                      className={iconButtonClass}
                      onClick={() => void openEdit(doc.id)}
                      title={t('editDoc')}
                      aria-label={t('editDoc')}
                    >
                      <Pencil className="size-4" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      className={iconButtonClass}
                      onClick={() => askRemove(doc)}
                      title={t('deleteDoc')}
                      aria-label={t('deleteDoc')}
                    >
                      <Trash2 className="size-4" strokeWidth={1.5} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-3 text-xs leading-[18px] text-muted-foreground">
        {hasEmbeddingsKey ? t('hintMeaning') : t('hintKeywords')}
      </p>

      <Sheet
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open && !saving) cancelEdit();
        }}
      >
        <SheetContent
          side="right"
          showCloseButton={false}
          className="gap-0 border-border bg-card p-0 text-foreground data-[side=right]:w-full data-[side=right]:border-l-0 data-[side=right]:sm:max-w-[480px] data-[side=right]:sm:border-l"
        >
          <div className="flex items-center gap-3 border-b border-border px-6 py-[18px]">
            <SheetTitle className="flex-1 text-base leading-[22px] font-medium text-foreground">
              {sheetMode === 'add' ? t('sheetAdd') : t('sheetEdit')}
            </SheetTitle>
            <button
              type="button"
              className={iconButtonClass}
              onClick={cancelEdit}
              disabled={saving}
              aria-label={t('close')}
            >
              <X className="size-4" strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            {docLoading ? (
              <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                {t('loading')}
              </div>
            ) : (
              <>
                <div className="mb-4">
                  <label htmlFor="kb-title" className={labelClass}>
                    {t('editDocTitle')}
                  </label>
                  <Input
                    id="kb-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={t('titlePlaceholderShort')}
                    disabled={saving}
                    autoFocus
                    className={cn(settingsInputClass, 'w-full')}
                  />
                </div>
                <div>
                  <label htmlFor="kb-content" className={labelClass}>
                    {t('editDocContent')}
                  </label>
                  <Textarea
                    id="kb-content"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder={t('contentPlaceholderShort')}
                    rows={12}
                    disabled={saving}
                    className="min-h-[120px] resize-y rounded-[8px] border-border bg-card px-3 py-2.5 text-sm leading-5 text-foreground [field-sizing:fixed] placeholder:text-muted-foreground dark:bg-card"
                  />
                  <p className="mt-1.5 text-xs leading-[18px] text-muted-foreground">
                    {t('contentHint')}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-border px-6 py-3.5">
            <Button
              type="button"
              variant="ghost"
              onClick={cancelEdit}
              disabled={saving}
              className={cn(settingsGhostButtonClass, 'font-normal')}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              onClick={save}
              disabled={saving || docLoading}
              className={cn(settingsPrimaryButtonClass, 'gap-2 font-normal')}
            >
              {saving && <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />}
              {t('saveDoc')}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="w-[min(420px,calc(100%-32px))] gap-0 rounded-[14px] border border-border bg-card p-6 text-foreground shadow-lg ring-0 data-[size=default]:max-w-none data-[size=default]:sm:max-w-none">
          <AlertDialogTitle className="text-base leading-[22px] font-medium text-foreground">
            {t('deleteTitle')}
          </AlertDialogTitle>
          <AlertDialogDescription className="mt-1.5 mb-5 text-sm leading-5 text-muted-foreground">
            {t('deleteDesc', { title: deleteTarget?.title ?? '' })}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeleteOpen(false)}
              className={cn(settingsGhostButtonClass, 'font-normal')}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={confirmRemove}
              className="h-9 rounded-[8px] border border-destructive/35 bg-transparent px-3 font-normal text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/15"
            >
              {t('deleteDoc')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

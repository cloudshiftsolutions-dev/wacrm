'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Download, Eye, IndianRupee, Link2, Loader2, Lock, Trash2, User, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import { useCan } from '@/hooks/use-can';
import { getDateLocale } from '@/i18n/date-locale';
import {
  documentsApi,
  downloadHref,
  notifyDocumentsChanged,
  useDocumentsVersion,
  type DocumentRecord,
  type FolderRecord,
} from '@/lib/documents/client';
import { previewMode } from '@/lib/documents/model';
import { cn } from '@/lib/utils';
import { DeleteDocumentDialog, copySignedLink } from './document-menu';
import { CHIP, FileTile, SELECT, formatBytes } from './file-tile';
import { LinkPicker } from './link-picker';

type Detail = DocumentRecord & { storage_key: string };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/** Right-hand panel with everything about one file. */
export function DocumentDrawer({
  documentId,
  onOpenChange,
  onView,
}: {
  documentId: string | null;
  onOpenChange: (open: boolean) => void;
  /** Open this file in the viewer. */
  onView?: (id: string) => void;
}) {
  const t = useTranslations('Documents.drawer');
  const tKind = useTranslations('Documents.kinds');
  const tSource = useTranslations('Documents.sources');
  const tMenu = useTranslations('Documents.menu');
  const dateLocale = getDateLocale(useLocale());
  const canEdit = useCan('send-messages');
  const version = useDocumentsVersion();
  const [doc, setDoc] = useState<Detail | null>(null);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!documentId) return;
    let cancelled = false;
    setError(null);
    documentsApi
      .get(documentId)
      .then((r) => !cancelled && setDoc(r.document))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('loadFailed')));
    documentsApi
      .folders()
      .then((r) => !cancelled && setFolders(r.folders))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId, version]);

  // Never show the previous file while the next one loads.
  const current = doc && doc.id === documentId ? doc : null;

  async function run(action: () => Promise<unknown>, success?: string) {
    try {
      await action();
      notifyDocumentsChanged();
      if (success) toast.success(success);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('saveFailed'));
    }
  }

  return (
    <Sheet open={!!documentId} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full border-border bg-popover p-0 text-popover-foreground sm:max-w-[440px]"
      >
        <div className="flex h-full flex-col">
          <SheetHeader className="border-b border-border px-5 py-4 pr-12">
            <SheetTitle className="flex min-w-0 items-center gap-3 text-[15px] font-medium text-popover-foreground">
              {current && <FileTile name={current.name} kind={current.kind} />}
              <span className="truncate">{current?.name ?? t('title')}</span>
            </SheetTitle>
          </SheetHeader>

          {error ? (
            <p className="p-5 text-sm text-destructive">{error}</p>
          ) : !current ? (
            <div className="grid flex-1 place-items-center">
              <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto p-5">
                <button
                  type="button"
                  disabled={!onView}
                  onClick={() => onView?.(current.id)}
                  aria-label={t('view')}
                  className="group relative mb-5 grid h-[200px] w-full place-items-center overflow-hidden rounded-[12px] border border-border bg-card-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 enabled:cursor-pointer"
                >
                  {previewMode(current.name, current.mime_type) === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={downloadHref(current.id, true)}
                      alt={current.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <FileTile
                      name={current.name}
                      kind={current.kind}
                      className="size-16 rounded-[12px] bg-card text-sm"
                    />
                  )}
                  {onView && (
                    <span className="absolute right-2 bottom-2 inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-border bg-card px-2 text-xs text-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                      <Eye className="size-3.5" strokeWidth={1.5} />
                      {t('view')}
                    </span>
                  )}
                </button>

                <dl className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-[13px]">
                  <Row label={t('type')}>{tKind(current.kind)}</Row>
                  <Row label={t('size')}>
                    <span className="font-mono tabular-nums">{formatBytes(current.size_bytes)}</span>
                  </Row>
                  <Row label={t('addedBy')}>{current.uploaded_by_name ?? '—'}</Row>
                  <Row label={t('added')}>
                    {format(new Date(current.created_at), 'PP, HH:mm', { locale: dateLocale })}
                  </Row>
                  <Row label={t('cameFrom')}>{tSource(current.source)}</Row>
                  <Row label={t('folder')}>
                    <select
                      aria-label={t('folder')}
                      disabled={!canEdit}
                      value={current.folder_id ?? ''}
                      onChange={(e) =>
                        run(
                          () => documentsApi.update(current.id, { folder_id: e.target.value || null }),
                          t('moved'),
                        )
                      }
                      className={cn(SELECT, 'h-8 text-[13px]')}
                    >
                      <option value="">{t('noFolder')}</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </Row>
                </dl>

                <section className="mt-6">
                  <h3 className="mb-3 text-[15px] font-medium">{t('linkedTo')}</h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {current.links.map((l) => {
                      const label = l.contact
                        ? l.contact.name || l.contact.phone || ''
                        : (l.deal?.title ?? '');
                      return (
                        <span key={l.id} className={cn(CHIP, 'bg-card-2 text-foreground')}>
                          {l.contact ? (
                            <User className="size-3" strokeWidth={1.5} />
                          ) : (
                            <IndianRupee className="size-3" strokeWidth={1.5} />
                          )}
                          <span className="truncate">{label}</span>
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={t('unlink', { name: label })}
                              onClick={() =>
                                run(
                                  () =>
                                    documentsApi.unlink(current.id, {
                                      contactId: l.contact?.id,
                                      dealId: l.deal?.id,
                                    }),
                                  t('unlinked'),
                                )
                              }
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <X className="size-3" strokeWidth={1.5} />
                            </button>
                          )}
                        </span>
                      );
                    })}
                    {canEdit && (
                      <LinkPicker
                        label={t('addLink')}
                        exclude={current.links.map((l) => l.contact?.id ?? l.deal?.id ?? '')}
                        onPick={(target) =>
                          run(
                            () =>
                              documentsApi.link(
                                current.id,
                                target.type === 'contact'
                                  ? { contact_ids: [target.id] }
                                  : { deal_ids: [target.id] },
                              ),
                            t('linked', { name: target.label }),
                          )
                        }
                      />
                    )}
                  </div>
                  <p className="mt-2.5 text-xs text-muted-foreground">{t('linkNote')}</p>
                </section>

                <section className="mt-6">
                  <h3 className="mb-3 text-[15px] font-medium">{t('storage')}</h3>
                  <p className="rounded-[8px] bg-card-2 px-3 py-2.5 font-mono text-xs leading-[18px] break-all text-muted-foreground">
                    {current.storage_key}
                  </p>
                  <p className="mt-2.5 flex items-start gap-2 text-xs text-muted-foreground">
                    <Lock className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} />
                    {t('storageNote')}
                  </p>
                </section>
              </div>

              <div className="flex gap-2 border-t border-border px-5 py-3">
                {onView && (
                  <button
                    type="button"
                    onClick={() => onView(current.id)}
                    className={cn(
                      settingsPrimaryButtonClass,
                      'inline-flex flex-1 items-center justify-center gap-2 text-sm font-medium',
                    )}
                  >
                    <Eye className="size-4" strokeWidth={1.5} />
                    {t('view')}
                  </button>
                )}
                <a
                  href={downloadHref(current.id)}
                  className={cn(
                    onView ? settingsGhostButtonClass : settingsPrimaryButtonClass,
                    'inline-flex flex-1 items-center justify-center gap-2 text-sm',
                  )}
                >
                  <Download className="size-4" strokeWidth={1.5} />
                  {tMenu('download')}
                </a>
                <button
                  type="button"
                  aria-label={tMenu('copyLink')}
                  title={tMenu('copyLink')}
                  onClick={() =>
                    copySignedLink(current.id, tMenu('linkCopied'), tMenu('linkFailed'))
                  }
                  className="grid size-9 shrink-0 place-items-center rounded-[8px] border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Link2 className="size-4" strokeWidth={1.5} />
                </button>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={tMenu('delete')}
                    onClick={() => setConfirmDelete(true)}
                    className="grid size-9 shrink-0 place-items-center rounded-[8px] border border-destructive/35 text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="size-4" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        <DeleteDocumentDialog
          doc={confirmDelete ? current : null}
          onOpenChange={setConfirmDelete}
          onDeleted={() => onOpenChange(false)}
        />
      </SheetContent>
    </Sheet>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Loader2, Upload } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { useCan } from '@/hooks/use-can';
import { getDateLocale } from '@/i18n/date-locale';
import {
  documentsApi,
  useDocumentsVersion,
  type DocumentRecord,
} from '@/lib/documents/client';
import { cn } from '@/lib/utils';
import { DocumentDrawer } from './document-drawer';
import { DocumentMenu } from './document-menu';
import { DocumentViewer } from './document-viewer';
import { FileTile, formatBytes } from './file-tile';
import type { LinkTarget } from './link-picker';
import { UploadDialog } from './upload-dialog';

/**
 * The files on one contact or one deal: a drop zone and a compact list.
 * Used in the contact view, the deal panel and the inbox side panel.
 */
export function DocumentsPanel({
  target,
  limit = 50,
  className,
}: {
  /** The record whose files are shown; new uploads are linked to it. */
  target: LinkTarget;
  limit?: number;
  className?: string;
}) {
  const t = useTranslations('Documents.panel');
  const tSource = useTranslations('Documents.sources');
  const dateLocale = getDateLocale(useLocale());
  const canEdit = useCan('send-messages');
  const version = useDocumentsVersion();
  const [docs, setDocs] = useState<DocumentRecord[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dropped, setDropped] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    let cancelled = false;
    documentsApi
      .list({
        ...(target.type === 'contact' ? { contactId: target.id } : { dealId: target.id }),
        limit,
      })
      .then((r) => {
        if (cancelled) return;
        setDocs(r.documents);
        setTotal(r.total);
        setError(null);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('loadFailed')));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.type, target.id, limit, version]);

  function openUpload(files: File[] = []) {
    setDropped(files);
    setUploadOpen(true);
  }

  return (
    <div className={className}>
      {canEdit && (
        <button
          type="button"
          onClick={() => openUpload()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            openUpload([...e.dataTransfer.files]);
          }}
          className={cn(
            'mb-3 flex w-full items-center gap-3 rounded-[12px] border border-dashed border-border px-4 py-3 text-left text-[13px] text-muted-foreground transition-colors outline-none hover:border-primary hover:bg-primary-soft hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
            dragOver && 'border-primary bg-primary-soft text-foreground',
          )}
        >
          <Upload className="size-4 shrink-0" strokeWidth={1.5} />
          {t('drop', { name: target.label })}
        </button>
      )}

      {error ? (
        <p className="text-[13px] text-destructive">{error}</p>
      ) : docs === null ? (
        <div className="grid h-16 place-items-center">
          <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
        </div>
      ) : docs.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          <ul className="overflow-hidden rounded-[12px] border border-border">
            {docs.map((d) => (
              <li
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
                className="flex cursor-pointer items-center gap-3 border-t border-border py-2 pr-1.5 pl-3 outline-none first:border-t-0 hover:bg-card-2 focus-visible:bg-card-2"
              >
                <FileTile name={d.name} kind={d.kind} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{d.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {tSource(d.source)} · {formatBytes(d.size_bytes)} ·{' '}
                    {format(new Date(d.created_at), 'PP', { locale: dateLocale })}
                  </p>
                </div>
                <DocumentMenu
                  doc={d}
                  onOpen={() => setViewId(d.id)}
                  onDetails={() => setOpenId(d.id)}
                />
              </li>
            ))}
          </ul>
          {total > docs.length && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t('more', { count: total - docs.length })}
            </p>
          )}
        </>
      )}

      <DocumentViewer
        docs={docs ?? []}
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
        presetLinks={[target]}
      />
    </div>
  );
}

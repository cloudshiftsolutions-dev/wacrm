'use client';

import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Info,
  Link2,
  Loader2,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { settingsPrimaryButtonClass } from '@/components/settings/settings-layout';
import { documentsApi, downloadHref, type DocumentRecord } from '@/lib/documents/client';
import { previewMode } from '@/lib/documents/model';
import { cn } from '@/lib/utils';
import { copySignedLink } from './document-menu';
import { FileTile, ICON_BUTTON, formatBytes } from './file-tile';

/** Text files: fetched through the app and shown as plain text. */
function TextPreview({ id }: { id: string }) {
  const t = useTranslations('Documents.viewer');
  const [state, setState] = useState<
    { id: string; text: string; truncated: boolean } | { id: string; error: string } | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    documentsApi
      .text(id)
      .then((r) => !cancelled && setState({ id, ...r }))
      .catch(
        (err) =>
          !cancelled &&
          setState({ id, error: err instanceof Error ? err.message : t('loadFailed') }),
      );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!state || state.id !== id) {
    return <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />;
  }
  if ('error' in state) return <p className="text-sm text-destructive">{state.error}</p>;
  return (
    <div className="size-full overflow-auto bg-card p-5">
      <pre className="font-mono text-[13px] leading-5 whitespace-pre-wrap break-words text-foreground">
        {state.text}
      </pre>
      {state.truncated && (
        <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
          {t('truncated')}
        </p>
      )}
    </div>
  );
}

function Stage({ doc }: { doc: DocumentRecord }) {
  const t = useTranslations('Documents.viewer');
  const tMenu = useTranslations('Documents.menu');
  const [zoomed, setZoomed] = useState(false);
  const [failed, setFailed] = useState(false);
  const mode = failed ? 'none' : previewMode(doc.name, doc.mime_type);
  const src = downloadHref(doc.id, true);

  if (mode === 'image') {
    return (
      <div
        className={cn(
          'size-full overflow-auto',
          !zoomed && 'grid place-items-center p-4',
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={doc.name}
          onError={() => setFailed(true)}
          onClick={() => setZoomed((z) => !z)}
          title={zoomed ? t('zoomOut') : t('zoomIn')}
          className={cn(
            zoomed
              ? 'max-w-none cursor-zoom-out'
              : 'max-h-full max-w-full cursor-zoom-in object-contain',
          )}
        />
      </div>
    );
  }
  if (mode === 'pdf') {
    return <iframe src={src} title={doc.name} className="size-full border-0 bg-card" />;
  }
  if (mode === 'video') {
    return (
      <video
        src={src}
        controls
        onError={() => setFailed(true)}
        className="max-h-full max-w-full bg-black"
      />
    );
  }
  if (mode === 'audio') {
    return (
      <div className="flex w-full max-w-[480px] flex-col items-center gap-5 px-4">
        <FileTile name={doc.name} kind={doc.kind} className="size-16 rounded-[12px] bg-card text-sm" />
        <audio src={src} controls onError={() => setFailed(true)} className="w-full" />
      </div>
    );
  }
  if (mode === 'text') return <TextPreview id={doc.id} />;

  return (
    <div className="flex max-w-[360px] flex-col items-center gap-3 px-4 text-center">
      <FileTile name={doc.name} kind={doc.kind} className="size-16 rounded-[12px] bg-card text-sm" />
      <p className="font-medium text-foreground">
        {failed ? t('loadFailed') : t('noPreviewTitle')}
      </p>
      <p className="text-sm text-muted-foreground">{t('noPreviewHint')}</p>
      <a
        href={downloadHref(doc.id)}
        className={cn(
          settingsPrimaryButtonClass,
          'mt-1 inline-flex items-center gap-2 text-sm font-medium',
        )}
      >
        <Download className="size-4" strokeWidth={1.5} />
        {tMenu('download')}
      </a>
    </div>
  );
}

/**
 * Full-window viewer for one file out of a list. Images, PDFs, audio,
 * video and plain text open in place; anything else offers a download.
 * Left / right arrows move through the list.
 */
export function DocumentViewer({
  docs,
  viewId,
  onChange,
  onDetails,
}: {
  docs: DocumentRecord[];
  viewId: string | null;
  onChange: (id: string | null) => void;
  onDetails: (id: string) => void;
}) {
  const t = useTranslations('Documents.viewer');
  const tMenu = useTranslations('Documents.menu');
  const index = docs.findIndex((d) => d.id === viewId);
  const doc = index >= 0 ? docs[index] : null;
  const prev = index > 0 ? docs[index - 1] : null;
  const next = index >= 0 && index < docs.length - 1 ? docs[index + 1] : null;

  useEffect(() => {
    if (!doc) return;
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, audio, video')) {
        return;
      }
      if (e.key === 'ArrowLeft' && prev) onChange(prev.id);
      if (e.key === 'ArrowRight' && next) onChange(next.id);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, prev?.id, next?.id]);

  return (
    <Dialog open={!!doc} onOpenChange={(o) => !o && onChange(null)}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[calc(100dvh-24px)] w-[calc(100vw-24px)] max-w-none flex-col gap-0 overflow-hidden rounded-[16px] p-0 sm:max-w-[1200px]"
      >
        {doc && (
          <>
            <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border pr-2 pl-4">
              <FileTile name={doc.name} kind={doc.kind} />
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-sm font-medium">{doc.name}</DialogTitle>
                <p className="truncate text-xs text-muted-foreground">
                  {formatBytes(doc.size_bytes)}
                  {docs.length > 1 && ` · ${t('position', { current: index + 1, total: docs.length })}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {docs.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={!prev}
                      onClick={() => prev && onChange(prev.id)}
                      aria-label={t('previous')}
                      title={t('previous')}
                      className={cn(ICON_BUTTON, 'disabled:opacity-35')}
                    >
                      <ChevronLeft className="size-4" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      disabled={!next}
                      onClick={() => next && onChange(next.id)}
                      aria-label={t('next')}
                      title={t('next')}
                      className={cn(ICON_BUTTON, 'mr-1 disabled:opacity-35')}
                    >
                      <ChevronRight className="size-4" strokeWidth={1.5} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onDetails(doc.id)}
                  aria-label={t('details')}
                  title={t('details')}
                  className={ICON_BUTTON}
                >
                  <Info className="size-4" strokeWidth={1.5} />
                </button>
                {previewMode(doc.name, doc.mime_type) !== 'none' &&
                  previewMode(doc.name, doc.mime_type) !== 'text' && (
                    <a
                      href={downloadHref(doc.id, true)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={t('openInTab')}
                      title={t('openInTab')}
                      className={cn(ICON_BUTTON, 'hidden sm:grid')}
                    >
                      <ExternalLink className="size-4" strokeWidth={1.5} />
                    </a>
                  )}
                <button
                  type="button"
                  onClick={() => copySignedLink(doc.id, tMenu('linkCopied'), tMenu('linkFailed'))}
                  aria-label={tMenu('copyLink')}
                  title={tMenu('copyLink')}
                  className={cn(ICON_BUTTON, 'hidden sm:grid')}
                >
                  <Link2 className="size-4" strokeWidth={1.5} />
                </button>
                <a
                  href={downloadHref(doc.id)}
                  aria-label={tMenu('download')}
                  title={tMenu('download')}
                  className={ICON_BUTTON}
                >
                  <Download className="size-4" strokeWidth={1.5} />
                </a>
                <button
                  type="button"
                  onClick={() => onChange(null)}
                  aria-label={t('close')}
                  title={t('close')}
                  className={cn(ICON_BUTTON, 'ml-1')}
                >
                  <X className="size-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>
            {/* key: every file starts with a fresh stage (zoom, error, player). */}
            <div className="grid min-h-0 flex-1 place-items-center overflow-hidden bg-card-2">
              <Stage key={doc.id} doc={doc} />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

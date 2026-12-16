'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, IndianRupee, Upload, User, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import {
  documentsApi,
  notifyDocumentsChanged,
  uploadDocument,
  type FolderRecord,
} from '@/lib/documents/client';
import { DOCUMENT_MAX_BYTES, documentKind } from '@/lib/documents/model';
import { cn } from '@/lib/utils';
import { CHIP, FileTile, ICON_BUTTON, SELECT, formatBytes } from './file-tile';
import { LinkPicker, type LinkTarget } from './link-picker';

interface QueueItem {
  key: string;
  file: File;
  status: 'queued' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

let nextKey = 0;

export function UploadDialog({
  open,
  onOpenChange,
  initialFiles,
  presetLinks = [],
  defaultFolderId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Files dropped on the page before the dialog opened. */
  initialFiles?: File[];
  /** The record this dialog was opened from. */
  presetLinks?: LinkTarget[];
  defaultFolderId?: string | null;
}) {
  const t = useTranslations('Documents.upload');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [links, setLinks] = useState<LinkTarget[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [folderId, setFolderId] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function addFiles(files: File[]) {
    setQueue((q) => [
      ...q,
      ...files.map((file): QueueItem => {
        const error =
          file.size === 0
            ? t('emptyFile')
            : file.size > DOCUMENT_MAX_BYTES
              ? t('tooLarge')
              : undefined;
        return {
          key: `f${nextKey++}`,
          file,
          status: error ? 'error' : 'queued',
          progress: 0,
          error,
        };
      }),
    ]);
  }

  // Reset every time the dialog opens; the parent decides the context.
  useEffect(() => {
    if (!open) return;
    setQueue([]);
    setLinks(presetLinks);
    setFolderId(defaultFolderId ?? '');
    setBusy(false);
    if (initialFiles?.length) addFiles(initialFiles);
    documentsApi
      .folders()
      .then((r) => setFolders(r.folders))
      .catch(() => setFolders([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const patch = (key: string, p: Partial<QueueItem>) =>
    setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const pending = queue.filter((i) => i.status === 'queued');

  async function start() {
    setBusy(true);
    let done = 0;
    for (const item of pending) {
      patch(item.key, { status: 'uploading', progress: 0 });
      try {
        await uploadDocument(
          item.file,
          {
            folderId: folderId || null,
            contactIds: links.filter((l) => l.type === 'contact').map((l) => l.id),
            dealIds: links.filter((l) => l.type === 'deal').map((l) => l.id),
          },
          (progress) => patch(item.key, { progress }),
        );
        patch(item.key, { status: 'done', progress: 1 });
        done += 1;
      } catch (err) {
        patch(item.key, {
          status: 'error',
          error: err instanceof Error ? err.message : t('failed'),
        });
      }
    }
    setBusy(false);
    if (done) {
      notifyDocumentsChanged();
      toast.success(t('uploaded', { count: done }));
    }
    if (done === pending.length) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[calc(100dvh-24px)] gap-0 overflow-y-auto rounded-[16px] p-6 sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="text-[18px] font-medium">{t('title')}</DialogTitle>
        </DialogHeader>

        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            addFiles([...e.dataTransfer.files]);
          }}
          className={cn(
            'mt-4 flex w-full flex-col items-center gap-1.5 rounded-[12px] border border-dashed border-border px-4 py-7 text-center text-muted-foreground transition-colors outline-none hover:border-primary hover:bg-primary-soft focus-visible:ring-2 focus-visible:ring-ring/50',
            dragOver && 'border-primary bg-primary-soft',
          )}
        >
          <Upload className="size-4" strokeWidth={1.5} />
          <span className="text-sm text-foreground">{t('drop')}</span>
          <span className="text-xs">{t('limits')}</span>
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />

        {queue.length > 0 && (
          <ul className="mt-2">
            {queue.map((item) => (
              <li
                key={item.key}
                className="flex items-center gap-3 border-b border-border py-2.5"
              >
                <FileTile
                  name={item.file.name}
                  kind={documentKind(item.file.name, item.file.type)}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{item.file.name}</span>
                    <span
                      className={cn(
                        'shrink-0 font-mono text-xs tabular-nums',
                        item.status === 'error'
                          ? 'text-destructive'
                          : item.status === 'done'
                            ? 'text-status-good'
                            : 'text-muted-foreground',
                      )}
                    >
                      {item.status === 'uploading'
                        ? `${Math.round(item.progress * 100)}%`
                        : item.status === 'done'
                          ? t('done')
                          : item.status === 'error'
                            ? t('notUploaded')
                            : formatBytes(item.file.size)}
                    </span>
                  </div>
                  {item.error ? (
                    <p className="mt-0.5 text-xs text-destructive">{item.error}</p>
                  ) : (
                    <div className="mt-1.5 h-1 overflow-hidden rounded-[2px] bg-muted">
                      <div
                        className="h-full rounded-[2px] bg-primary transition-[width]"
                        style={{ width: `${item.progress * 100}%` }}
                      />
                    </div>
                  )}
                </div>
                {item.status === 'done' ? (
                  <Check className="mx-2 size-4 text-status-good" strokeWidth={1.5} />
                ) : (
                  <button
                    type="button"
                    disabled={item.status === 'uploading'}
                    onClick={() => setQueue((q) => q.filter((i) => i.key !== item.key))}
                    aria-label={t('remove', { name: item.file.name })}
                    className={cn(ICON_BUTTON, 'disabled:opacity-40')}
                  >
                    <X className="size-4" strokeWidth={1.5} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4">
          <p className="mb-1.5 text-[13px] text-muted-foreground">{t('linkTo')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {links.map((l) => (
              <span key={l.id} className={cn(CHIP, 'bg-card-2 text-foreground')}>
                {l.type === 'contact' ? (
                  <User className="size-3" strokeWidth={1.5} />
                ) : (
                  <IndianRupee className="size-3" strokeWidth={1.5} />
                )}
                <span className="truncate">{l.label}</span>
                <button
                  type="button"
                  onClick={() => setLinks((ls) => ls.filter((x) => x.id !== l.id))}
                  aria-label={t('removeLink', { name: l.label })}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" strokeWidth={1.5} />
                </button>
              </span>
            ))}
            <LinkPicker
              label={links.length ? t('addAnother') : t('contactOrDeal')}
              exclude={links.map((l) => l.id)}
              onPick={(target) => setLinks((ls) => [...ls, target])}
            />
          </div>
          {!links.length && (
            <p className="mt-1.5 text-xs text-muted-foreground">{t('linkHint')}</p>
          )}
        </div>

        <div className="mt-4">
          <label htmlFor="doc-upload-folder" className="mb-1.5 block text-[13px] text-muted-foreground">
            {t('folder')}
          </label>
          <select
            id="doc-upload-folder"
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            className={SELECT}
          >
            <option value="">{t('noFolder')}</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
            className={settingsGhostButtonClass}
          >
            {t('cancel')}
          </Button>
          <Button
            disabled={busy || !pending.length}
            onClick={start}
            className={cn(settingsPrimaryButtonClass, 'font-medium')}
          >
            {busy ? t('uploading') : t('uploadCount', { count: pending.length })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

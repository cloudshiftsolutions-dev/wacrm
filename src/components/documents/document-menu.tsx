'use client';

import { useState } from 'react';
import { Download, Eye, Info, Link2, MoreHorizontal, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCan } from '@/hooks/use-can';
import {
  documentsApi,
  downloadHref,
  notifyDocumentsChanged,
} from '@/lib/documents/client';
import { cn } from '@/lib/utils';
import { ICON_BUTTON } from './file-tile';

const ITEM = 'h-[34px] gap-2.5 rounded-[6px] px-2.5 text-sm text-foreground';

export async function copySignedLink(id: string, ok: string, failed: string) {
  try {
    const { url } = await documentsApi.signedLink(id);
    await navigator.clipboard.writeText(url);
    toast.success(ok);
  } catch {
    toast.error(failed);
  }
}

/** Confirm-then-delete, shared by the row menu and the file drawer. */
export function DeleteDocumentDialog({
  doc,
  onOpenChange,
  onDeleted,
}: {
  doc: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const t = useTranslations('Documents.menu');
  const [deleting, setDeleting] = useState(false);

  async function confirm() {
    if (!doc) return;
    setDeleting(true);
    try {
      await documentsApi.remove(doc.id);
      notifyDocumentsChanged();
      toast.success(t('deleted'));
      onOpenChange(false);
      onDeleted?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('deleteFailed'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AlertDialog open={!!doc} onOpenChange={(o) => !deleting && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('deleteBody', { name: doc?.name ?? '' })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirm} disabled={deleting}>
            {deleting ? t('deleting') : t('deleteConfirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The "…" menu on a file row. */
export function DocumentMenu({
  doc,
  onOpen,
  onDetails,
}: {
  doc: { id: string; name: string };
  /** Show the file in the viewer. */
  onOpen: () => void;
  /** Show the details panel. */
  onDetails: () => void;
}) {
  const t = useTranslations('Documents.menu');
  const canEdit = useCan('send-messages');
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={t('more', { name: doc.name })}
              className={cn(ICON_BUTTON)}
            />
          }
        >
          <MoreHorizontal className="size-4" strokeWidth={1.5} />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-auto min-w-[190px] rounded-[10px] border border-border bg-card p-1"
        >
          <DropdownMenuItem onClick={onOpen} className={ITEM}>
            <Eye className="size-4" strokeWidth={1.5} />
            {t('open')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onDetails} className={ITEM}>
            <Info className="size-4" strokeWidth={1.5} />
            {t('details')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => window.location.assign(downloadHref(doc.id))}
            className={ITEM}
          >
            <Download className="size-4" strokeWidth={1.5} />
            {t('download')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => copySignedLink(doc.id, t('linkCopied'), t('linkFailed'))}
            className={ITEM}
          >
            <Link2 className="size-4" strokeWidth={1.5} />
            {t('copyLink')}
          </DropdownMenuItem>
          {canEdit && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setConfirmDelete(true)}
                className={cn(ITEM, 'text-destructive')}
              >
                <Trash2 className="size-4" strokeWidth={1.5} />
                {t('delete')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteDocumentDialog
        doc={confirmDelete ? doc : null}
        onOpenChange={setConfirmDelete}
      />
    </span>
  );
}

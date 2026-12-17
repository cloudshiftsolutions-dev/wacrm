'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { FileText, Loader2, Paperclip, Send, Sparkles, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { formatBytes } from '@/components/documents/file-tile';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/hooks/use-can';
import { notifyDocumentsChanged, uploadDocument } from '@/lib/documents/client';
import { EmailApiError, emailApi } from '@/lib/email/client';
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENTS_BYTES,
  type EmailConfigStatus,
  type EmailRecord,
} from '@/lib/email/types';
import { cn } from '@/lib/utils';

interface EmailComposerProps {
  /** `null` while the mailbox status is still loading. */
  config: EmailConfigStatus | null;
  /** Fixed recipient: the email goes to this contact's saved address. */
  contact?: { id: string; email: string };
  /** Starting address for a free-form email. */
  defaultTo?: string;
  /** Called with the recorded email, sent or failed. */
  onRecorded?: (email: EmailRecord) => void;
  /** Called after a successful send, e.g. to close a dialog. */
  onSent?: () => void;
  /** Fewer rows for the message box, for a composer under a read email. */
  compact?: boolean;
}

interface Attachment {
  /** Stable key for the row while the upload is running. */
  key: string;
  name: string;
  size: number;
  /** Set once the file is in the documents library. */
  documentId: string | null;
  progress: number;
}

export function EmailComposer({
  config,
  contact,
  defaultTo = '',
  onRecorded,
  onSent,
  compact = false,
}: EmailComposerProps) {
  const t = useTranslations('Email.composer');
  const canSend = useCan('send-messages');
  const canEditSettings = useCan('edit-settings');

  const [to, setTo] = useState(defaultTo);
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [drafting, setDrafting] = useState(false);

  if (config && !config.configured) {
    return (
      <div className="rounded-lg border border-dashed border-border p-5 text-sm">
        <p className="font-medium text-foreground">{t('notConnectedTitle')}</p>
        <p className="mt-1 text-muted-foreground">
          {canEditSettings ? t('notConnectedAdmin') : t('notConnectedMember')}
        </p>
        {canEditSettings && (
          <Link
            href="/settings?tab=email"
            className="mt-3 inline-block font-medium text-primary hover:underline"
          >
            {t('openSettings')}
          </Link>
        )}
      </div>
    );
  }

  const recipient = contact ? contact.email : to.trim();
  const uploading = attachments.some((a) => a.documentId === null);
  const ready = recipient !== '' && subject.trim() !== '' && body.trim() !== '' && !uploading;
  const disabled = !canSend || config === null || sending;

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      toast.error(t('tooManyFiles', { max: MAX_ATTACHMENTS }));
      return;
    }
    const total =
      attachments.reduce((sum, a) => sum + a.size, 0) + files.reduce((sum, f) => sum + f.size, 0);
    if (total > MAX_ATTACHMENTS_BYTES) {
      toast.error(t('filesTooLarge', { max: formatBytes(MAX_ATTACHMENTS_BYTES) }));
      return;
    }

    const rows = files.map((file) => ({
      file,
      row: {
        key: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        documentId: null,
        progress: 0,
      } satisfies Attachment,
    }));
    setAttachments((prev) => [...prev, ...rows.map((r) => r.row)]);

    await Promise.all(
      rows.map(async ({ file, row }) => {
        try {
          // The file goes into the documents library (and onto the
          // contact, when there is one) before it is ever sent.
          const doc = await uploadDocument(
            file,
            { contactIds: contact ? [contact.id] : [] },
            (progress) =>
              setAttachments((prev) =>
                prev.map((a) => (a.key === row.key ? { ...a, progress } : a)),
              ),
          );
          setAttachments((prev) =>
            prev.map((a) =>
              a.key === row.key
                ? { ...a, documentId: doc.id, name: doc.name, size: doc.size_bytes, progress: 1 }
                : a,
            ),
          );
        } catch (err) {
          setAttachments((prev) => prev.filter((a) => a.key !== row.key));
          toast.error(
            err instanceof Error && err.message
              ? t('uploadFailedReason', { name: file.name, reason: err.message })
              : t('uploadFailed', { name: file.name }),
          );
        }
      }),
    );
    notifyDocumentsChanged();
  }

  async function handleDraft() {
    const ask = instruction.trim();
    if (!ask || drafting) return;
    setDrafting(true);
    try {
      const draft = await emailApi.draft({
        instruction: ask,
        contact_id: contact?.id,
        subject: subject.trim() || undefined,
        body: body.trim() || undefined,
      });
      if (draft.subject) setSubject(draft.subject);
      setBody(draft.body);
      setAiOpen(false);
      setInstruction('');
    } catch (err) {
      toast.error(err instanceof EmailApiError && err.message ? err.message : t('draftFailed'));
    } finally {
      setDrafting(false);
    }
  }

  async function handleSend() {
    if (!ready || disabled) return;
    setSending(true);
    try {
      const result = await emailApi.send({
        ...(contact ? { contact_id: contact.id } : { to: recipient }),
        cc: cc.trim() || undefined,
        subject,
        body,
        document_ids: attachments.flatMap((a) => (a.documentId ? [a.documentId] : [])),
      });
      if (result.email) onRecorded?.(result.email);
      toast.success(result.logged ? t('sent') : t('sentNotLogged'));
      setSubject('');
      setBody('');
      setCc('');
      setAttachments([]);
      if (!contact) setTo(defaultTo);
      onSent?.();
    } catch (err) {
      if (err instanceof EmailApiError) {
        if (err.email) onRecorded?.(err.email);
        toast.error(err.message || t('sendFailed'));
      } else {
        toast.error(t('sendFailed'));
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void handleSend();
      }}
    >
      {config?.from_email && (
        <p className="text-xs text-muted-foreground">
          {t('from', {
            sender: config.from_name
              ? `${config.from_name} <${config.from_email}>`
              : config.from_email,
          })}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="email-to" className="text-xs text-muted-foreground">
            {t('to')}
          </Label>
          <Input
            id="email-to"
            type="email"
            value={contact ? contact.email : to}
            onChange={(e) => setTo(e.target.value)}
            readOnly={!!contact}
            disabled={disabled}
            placeholder={t('toPlaceholder')}
            autoComplete="off"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="email-cc" className="text-xs text-muted-foreground">
            {t('cc')}
          </Label>
          <Input
            id="email-cc"
            value={cc}
            onChange={(e) => setCc(e.target.value)}
            disabled={disabled}
            placeholder={t('ccPlaceholder')}
            autoComplete="off"
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="email-subject" className="text-xs text-muted-foreground">
          {t('subject')}
        </Label>
        <Input
          id="email-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={255}
          disabled={disabled}
        />
      </div>

      {aiOpen && (
        <div className="grid gap-2 rounded-lg border border-border bg-muted/40 p-3">
          <Label htmlFor="email-ai" className="text-xs font-medium text-foreground">
            {t('aiLabel')}
          </Label>
          <Textarea
            id="email-ai"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void handleDraft();
              }
            }}
            rows={2}
            maxLength={2000}
            disabled={drafting}
            placeholder={t('aiPlaceholder')}
            className="min-h-16 resize-y bg-card"
            autoFocus
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {body.trim() ? t('aiReworkNote') : t('aiNewNote')}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setAiOpen(false)}
                disabled={drafting}
              >
                {t('aiCancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleDraft()}
                disabled={drafting || !instruction.trim()}
                className="gap-1.5"
              >
                {drafting ? (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Sparkles className="size-3.5" strokeWidth={1.5} />
                )}
                {drafting ? t('aiWriting') : t('aiWrite')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor="email-body" className="text-xs text-muted-foreground">
          {t('message')}
        </Label>
        <Textarea
          id="email-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={compact ? 5 : 9}
          disabled={disabled || drafting}
          className={cn('resize-y', compact ? 'min-h-28' : 'min-h-40')}
        />
      </div>

      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t('attachments')}>
          {attachments.map((a) => (
            <li
              key={a.key}
              className="flex max-w-full items-center gap-2 rounded-md border border-border bg-card py-1 pr-1 pl-2 text-xs"
            >
              {a.documentId ? (
                <FileText className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
              ) : (
                <Loader2
                  className="size-3.5 shrink-0 animate-spin text-muted-foreground"
                  strokeWidth={1.5}
                />
              )}
              <span className="max-w-[180px] truncate text-foreground">{a.name}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {a.documentId ? formatBytes(a.size) : `${Math.round(a.progress * 100)}%`}
              </span>
              <button
                type="button"
                onClick={() => setAttachments((prev) => prev.filter((x) => x.key !== a.key))}
                disabled={!a.documentId || sending}
                aria-label={t('removeAttachment', { name: a.name })}
                className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              >
                <X className="size-3" strokeWidth={1.5} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {attachments.length > 0 && (
        <p className="-mt-1 text-xs text-muted-foreground">{t('savedToDocuments')}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void addFiles(files);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setAiOpen((open) => !open)}
          disabled={disabled || drafting}
          aria-expanded={aiOpen}
          className="gap-1.5"
        >
          <Sparkles className="size-3.5" strokeWidth={1.5} />
          {t('aiButton')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fileInput.current?.click()}
          disabled={disabled || attachments.length >= MAX_ATTACHMENTS}
          className="gap-1.5"
        >
          <Paperclip className="size-3.5" strokeWidth={1.5} />
          {t('attach')}
        </Button>
        <span className="mr-auto text-xs text-muted-foreground">
          {canSend ? t('plainTextNote') : t('readOnly')}
        </span>
        <Button type="submit" disabled={disabled || !ready} className="gap-1.5">
          {sending ? (
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Send className="size-4" strokeWidth={1.5} />
          )}
          {sending ? t('sending') : t('send')}
        </Button>
      </div>
    </form>
  );
}

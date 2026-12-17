'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2, Send } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/hooks/use-can';
import { EmailApiError, emailApi } from '@/lib/email/client';
import type { EmailConfigStatus, EmailRecord } from '@/lib/email/types';

interface EmailComposerProps {
  /** `null` while the mailbox status is still loading. */
  config: EmailConfigStatus | null;
  /** Fixed recipient: the email goes to this contact's saved address. */
  contact?: { id: string; email: string };
  /** Called with the recorded email, sent or failed. */
  onRecorded?: (email: EmailRecord) => void;
  /** Called after a successful send, e.g. to close a dialog. */
  onSent?: () => void;
}

export function EmailComposer({ config, contact, onRecorded, onSent }: EmailComposerProps) {
  const t = useTranslations('Email.composer');
  const canSend = useCan('send-messages');
  const canEditSettings = useCan('edit-settings');

  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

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
  const ready = recipient !== '' && subject.trim() !== '' && body.trim() !== '';
  const disabled = !canSend || config === null || sending;

  async function handleSend() {
    if (!ready || disabled) return;
    setSending(true);
    try {
      const result = await emailApi.send({
        ...(contact ? { contact_id: contact.id } : { to: recipient }),
        cc: cc.trim() || undefined,
        subject,
        body,
      });
      if (result.email) onRecorded?.(result.email);
      toast.success(result.logged ? t('sent') : t('sentNotLogged'));
      setSubject('');
      setBody('');
      setCc('');
      if (!contact) setTo('');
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

      <div className="grid gap-1.5">
        <Label htmlFor="email-body" className="text-xs text-muted-foreground">
          {t('message')}
        </Label>
        <Textarea
          id="email-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={9}
          disabled={disabled}
          className="min-h-40 resize-y"
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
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

'use client';

import { format, isThisMonth, isThisWeek, isToday, isYesterday } from 'date-fns';
import { AlertCircle, FileText, Loader2, Mail, Paperclip } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { formatBytes } from '@/components/documents/file-tile';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getDateLocale } from '@/i18n/date-locale';
import { downloadHref } from '@/lib/documents/client';
import type { EmailListState } from '@/lib/email/client';
import type { EmailAttachmentRef, EmailRecord } from '@/lib/email/types';
import { cn } from '@/lib/utils';

type Period = 'today' | 'yesterday' | 'thisWeek' | 'thisMonth' | 'earlier';

function emailDate(email: EmailRecord): Date {
  return new Date(email.sent_at ?? email.created_at);
}

function periodOf(date: Date): Period {
  if (isToday(date)) return 'today';
  if (isYesterday(date)) return 'yesterday';
  if (isThisWeek(date, { weekStartsOn: 1 })) return 'thisWeek';
  if (isThisMonth(date)) return 'thisMonth';
  return 'earlier';
}

/** Who the email went to, as shown: the contact's name when it has one. */
export function recipientLabel(email: EmailRecord): string {
  return email.contact?.name || email.to_email;
}

function initialOf(label: string): string {
  return label.trim().charAt(0).toUpperCase() || '?';
}

export function useEmailDate(): {
  full: (email: EmailRecord) => string;
  /** Time today, weekday this week, otherwise day and month. */
  short: (email: EmailRecord) => string;
} {
  const locale = getDateLocale(useLocale());
  return {
    full: (email) => format(emailDate(email), 'd MMM yyyy, p', { locale }),
    short: (email) => {
      const date = emailDate(email);
      if (isToday(date)) return format(date, 'p', { locale });
      if (isThisWeek(date, { weekStartsOn: 1 })) return format(date, 'EEE', { locale });
      return format(date, date.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM yyyy', {
        locale,
      });
    },
  };
}

function AttachmentChip({ attachment }: { attachment: EmailAttachmentRef }) {
  const t = useTranslations('Email.history');
  const body = (
    <>
      <FileText className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
      <span className="min-w-0">
        <span className="block truncate text-sm text-foreground">{attachment.name}</span>
        <span className="block text-xs text-muted-foreground tabular-nums">
          {formatBytes(attachment.size_bytes)}
          {attachment.document_id ? '' : ` · ${t('attachmentDeleted')}`}
        </span>
      </span>
    </>
  );
  const base =
    'flex max-w-[260px] min-w-0 items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2';
  if (!attachment.document_id) return <div className={cn(base, 'opacity-70')}>{body}</div>;
  return (
    <a
      href={downloadHref(attachment.document_id, true)}
      target="_blank"
      rel="noreferrer"
      className={cn(base, 'transition-colors hover:bg-muted/60')}
    >
      {body}
    </a>
  );
}

/** Full email: who and when, any failure, the body as written, the files. */
export function EmailDetail({ email, className }: { email: EmailRecord; className?: string }) {
  const t = useTranslations('Email.history');
  const dates = useEmailDate();
  const who = recipientLabel(email);

  return (
    <article className={cn('flex flex-col gap-4', className)}>
      <header className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg leading-snug font-medium break-words text-foreground">
            {email.subject}
          </h2>
          {email.status === 'failed' && (
            <Badge variant="destructive" className="mt-1 shrink-0">
              {t('failed')}
            </Badge>
          )}
        </div>
        <div className="flex items-start gap-3">
          <Avatar className="size-9 shrink-0">
            <AvatarFallback className="text-sm">{initialOf(who)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-medium text-foreground">
              {t('toLine', { recipient: who })}
            </p>
            <p className="break-all text-xs text-muted-foreground">
              {email.to_email}
              {email.cc.length > 0 ? ` · ${t('cc')} ${email.cc.join(', ')}` : ''}
            </p>
          </div>
          <div className="shrink-0 text-right text-xs text-muted-foreground">
            <p>{dates.full(email)}</p>
            {email.sent_by_name && <p>{t('by', { name: email.sent_by_name })}</p>}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {t('fromLine', {
            sender: email.from_name
              ? `${email.from_name} <${email.from_email}>`
              : email.from_email,
          })}
        </p>
      </header>

      {email.status === 'failed' && email.error_message && (
        <p className="flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} />
          <span className="break-words">{email.error_message}</span>
        </p>
      )}

      <div className="rounded-lg border border-border bg-card px-5 py-4 text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground">
        {email.body_text}
      </div>

      {email.attachments.length > 0 && (
        <section aria-label={t('attachments', { count: email.attachments.length })}>
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Paperclip className="size-3.5" strokeWidth={1.5} />
            {t('attachments', { count: email.attachments.length })}
          </h3>
          <div className="flex flex-wrap gap-2">
            {email.attachments.map((a) => (
              <AttachmentChip key={a.id} attachment={a} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}

interface EmailHistoryListProps {
  list: EmailListState;
  selectedId: string | null;
  onSelect: (email: EmailRecord) => void;
  /** Show who each email went to (the Email page); a contact's own
   *  history leaves it out because every row has the same recipient. */
  showRecipient?: boolean;
  emptyLabel: string;
  className?: string;
}

/** Selectable rows, newest first and grouped by how recent they are. */
export function EmailHistoryList({
  list,
  selectedId,
  onSelect,
  showRecipient = false,
  emptyLabel,
  className,
}: EmailHistoryListProps) {
  const t = useTranslations('Email.history');
  const dates = useEmailDate();

  if (list.loading) {
    return (
      <div className={cn('flex items-center justify-center py-10 text-muted-foreground', className)}>
        <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
        <span className="sr-only">{t('loading')}</span>
      </div>
    );
  }

  if (list.failed) {
    return (
      <p className={cn('px-4 py-10 text-center text-sm text-destructive', className)}>
        {t('loadFailed')}
      </p>
    );
  }

  if (list.emails.length === 0) {
    return (
      <div
        className={cn(
          'flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground',
          className,
        )}
      >
        <Mail className="size-5" strokeWidth={1.5} />
        {emptyLabel}
      </div>
    );
  }

  // The list arrives newest first, so each period's rows are contiguous.
  const groups: { period: Period; emails: EmailRecord[] }[] = [];
  for (const email of list.emails) {
    const period = periodOf(emailDate(email));
    const last = groups[groups.length - 1];
    if (last?.period === period) last.emails.push(email);
    else groups.push({ period, emails: [email] });
  }

  return (
    <div className={className}>
      {groups.map((group) => (
        <section key={group.period}>
          <h3 className="px-4 pt-3 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {t(`periods.${group.period}`)}
          </h3>
          <ul>
            {group.emails.map((email) => {
              const who = recipientLabel(email);
              const active = selectedId === email.id;
              return (
                <li key={email.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(email)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'flex w-full gap-3 border-l-2 border-transparent px-4 py-3 text-left transition-colors hover:bg-muted/60',
                      active && 'border-primary bg-muted',
                    )}
                  >
                    {showRecipient && (
                      <Avatar className="mt-0.5 size-8 shrink-0">
                        <AvatarFallback className="text-xs">{initialOf(who)}</AvatarFallback>
                      </Avatar>
                    )}
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm font-medium text-foreground">
                          {showRecipient ? who : email.subject}
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                          {dates.short(email)}
                        </span>
                      </span>
                      {showRecipient && (
                        <span className="flex items-center gap-1.5">
                          {email.status === 'failed' && (
                            <span
                              className="size-1.5 shrink-0 rounded-full bg-destructive"
                              aria-hidden
                            />
                          )}
                          <span className="truncate text-sm text-foreground">{email.subject}</span>
                        </span>
                      )}
                      <span className="truncate text-xs text-muted-foreground">
                        {email.body_text.replace(/\s+/g, ' ').slice(0, 140)}
                      </span>
                      {(email.attachment_count > 0 ||
                        (email.status === 'failed' && !showRecipient)) && (
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          {email.status === 'failed' && !showRecipient && (
                            <Badge variant="destructive">{t('failed')}</Badge>
                          )}
                          {email.attachments.slice(0, 2).map((a) => (
                            <span
                              key={a.id}
                              className="flex max-w-[150px] items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[11px] text-muted-foreground"
                            >
                              <Paperclip className="size-3 shrink-0" strokeWidth={1.5} />
                              <span className="truncate">{a.name}</span>
                            </span>
                          ))}
                          {email.attachment_count > 2 && (
                            <span className="text-[11px] text-muted-foreground">
                              +{email.attachment_count - 2}
                            </span>
                          )}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {list.hasMore && (
        <div className="flex justify-center py-3">
          <Button variant="ghost" size="sm" onClick={list.loadMore}>
            {t('loadMore')}
          </Button>
        </div>
      )}
    </div>
  );
}

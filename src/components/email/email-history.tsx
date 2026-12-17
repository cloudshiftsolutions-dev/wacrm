'use client';

import { format } from 'date-fns';
import { AlertCircle, Loader2, Mail } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getDateLocale } from '@/i18n/date-locale';
import type { EmailListState } from '@/lib/email/client';
import type { EmailRecord } from '@/lib/email/types';
import { cn } from '@/lib/utils';

export function useEmailDate(): (email: EmailRecord) => string {
  const dateLocale = getDateLocale(useLocale());
  return (email) =>
    format(new Date(email.sent_at ?? email.created_at), 'd MMM yyyy, p', { locale: dateLocale });
}

/** Full email: headers, then the body as written. */
export function EmailDetail({ email, className }: { email: EmailRecord; className?: string }) {
  const t = useTranslations('Email.history');
  const formatDate = useEmailDate();

  return (
    <article className={cn('flex flex-col gap-3', className)}>
      <header className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-sm font-semibold break-words text-foreground">{email.subject}</h3>
          {email.status === 'failed' && <Badge variant="destructive">{t('failed')}</Badge>}
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <dt>{t('to')}</dt>
          <dd className="break-all text-foreground">{email.to_email}</dd>
          {email.cc.length > 0 && (
            <>
              <dt>{t('cc')}</dt>
              <dd className="break-all text-foreground">{email.cc.join(', ')}</dd>
            </>
          )}
          <dt>{t('fromLabel')}</dt>
          <dd className="break-all">
            {email.from_name ? `${email.from_name} <${email.from_email}>` : email.from_email}
          </dd>
          <dt>{email.status === 'failed' ? t('attempted') : t('sentLabel')}</dt>
          <dd>
            {formatDate(email)}
            {email.sent_by_name ? ` · ${t('by', { name: email.sent_by_name })}` : ''}
          </dd>
        </dl>
      </header>

      {email.status === 'failed' && email.error_message && (
        <p className="flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} />
          <span className="break-words">{email.error_message}</span>
        </p>
      )}

      <div className="rounded-md border border-border bg-card px-4 py-3 text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground">
        {email.body_text}
      </div>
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

/** Selectable rows, newest first, with empty, loading and error states. */
export function EmailHistoryList({
  list,
  selectedId,
  onSelect,
  showRecipient = false,
  emptyLabel,
  className,
}: EmailHistoryListProps) {
  const t = useTranslations('Email.history');
  const formatDate = useEmailDate();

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
      <p className={cn('py-10 text-center text-sm text-destructive', className)}>
        {t('loadFailed')}
      </p>
    );
  }

  if (list.emails.length === 0) {
    return (
      <div
        className={cn(
          'flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground',
          className,
        )}
      >
        <Mail className="size-5" strokeWidth={1.5} />
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className={className}>
      <ul className="divide-y divide-border">
        {list.emails.map((email) => {
          const who = email.contact?.name || email.to_email;
          return (
            <li key={email.id}>
              <button
                type="button"
                onClick={() => onSelect(email)}
                aria-current={selectedId === email.id ? 'true' : undefined}
                className={cn(
                  'flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-muted/60',
                  selectedId === email.id && 'bg-muted',
                )}
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate text-sm font-medium text-foreground">
                    {showRecipient ? who : email.subject}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    {formatDate(email)}
                  </span>
                </span>
                {showRecipient && (
                  <span className="truncate text-sm text-foreground">{email.subject}</span>
                )}
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    {email.body_text.replace(/\s+/g, ' ').slice(0, 140)}
                  </span>
                  {email.status === 'failed' && (
                    <Badge variant="destructive" className="shrink-0">
                      {t('failed')}
                    </Badge>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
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

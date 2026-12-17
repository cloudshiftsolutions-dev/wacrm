'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Inbox,
  type LucideIcon,
  Paperclip,
  PenLine,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { EmailComposer } from '@/components/email/email-composer';
import {
  EmailDetail,
  EmailHistoryList,
  recipientLabel,
} from '@/components/email/email-history';
import { settingsPrimaryButtonClass } from '@/components/settings/settings-layout';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { GatedButton } from '@/components/ui/gated-button';
import { useCan } from '@/hooks/use-can';
import { useEmailConfigStatus, useEmailList } from '@/lib/email/client';
import type { EmailRecord } from '@/lib/email/types';
import { cn } from '@/lib/utils';

const FOLDERS = ['all', 'sent', 'failed', 'attachments'] as const;
type Folder = (typeof FOLDERS)[number];

const FOLDER_ICON: Record<Folder, LucideIcon> = {
  all: Inbox,
  sent: Send,
  failed: AlertCircle,
  attachments: Paperclip,
};

export default function EmailPage() {
  const t = useTranslations('Email.page');
  const tGate = useTranslations('GatedButton');
  const canSend = useCan('send-messages');
  const canEditSettings = useCan('edit-settings');

  const [folder, setFolder] = useState<Folder>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<EmailRecord | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [followUp, setFollowUp] = useState(false);

  // Search as you type, without a request per keystroke.
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(id);
  }, [search]);

  const config = useEmailConfigStatus();
  const list = useEmailList({
    q: query || undefined,
    status: folder === 'sent' || folder === 'failed' ? folder : undefined,
    hasAttachments: folder === 'attachments',
  });

  function open(email: EmailRecord | null) {
    setSelected(email);
    setFollowUp(false);
  }

  function pickFolder(next: Folder) {
    setFolder(next);
    open(null);
  }

  const composeButton = (className?: string) => (
    <GatedButton
      canAct={canSend}
      gateReason={tGate('reasons.sendEmails')}
      onClick={() => setComposeOpen(true)}
      className={cn(settingsPrimaryButtonClass, 'gap-2 font-medium', className)}
    >
      <PenLine className="size-4" strokeWidth={1.5} />
      {t('compose')}
    </GatedButton>
  );

  return (
    <div className="flex min-h-0 flex-1 bg-card dark:bg-background">
      <h1 className="sr-only">{t('title')}</h1>

      {/* Rail: compose, folders and which mailbox is sending. */}
      <aside className="hidden w-[232px] shrink-0 flex-col gap-5 border-r border-border p-4 lg:flex">
        {composeButton('w-full justify-center')}
        <nav aria-label={t('foldersLabel')} className="flex flex-col gap-0.5">
          {FOLDERS.map((f) => {
            const Icon = FOLDER_ICON[f];
            return (
              <button
                key={f}
                type="button"
                onClick={() => pickFolder(f)}
                aria-current={folder === f ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                  folder === f
                    ? 'bg-muted font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                <Icon className="size-4 shrink-0" strokeWidth={1.5} />
                {t(`folders.${f}`)}
              </button>
            );
          })}
        </nav>
        <div className="mt-auto text-xs">
          <p className="font-medium tracking-wide text-muted-foreground uppercase">
            {t('mailbox')}
          </p>
          {config === null ? (
            <p className="mt-1.5 text-muted-foreground">…</p>
          ) : config.configured ? (
            <>
              {config.from_name && (
                <p className="mt-1.5 truncate text-sm text-foreground">{config.from_name}</p>
              )}
              <p className="truncate text-muted-foreground">{config.from_email}</p>
            </>
          ) : (
            <p className="mt-1.5 text-muted-foreground">{t('mailboxNone')}</p>
          )}
          {canEditSettings && (
            <Link
              href="/settings?tab=email"
              className="mt-1.5 inline-block font-medium text-primary hover:underline"
            >
              {t('mailboxSettings')}
            </Link>
          )}
        </div>
      </aside>

      {/* List: search, folder chips on small screens, then the emails.
          On a phone the reading pane replaces it. */}
      <section
        aria-label={t('listLabel')}
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col border-border md:w-[380px] md:flex-none md:border-r',
          selected && 'hidden md:flex',
        )}
      >
        <div className="flex shrink-0 flex-col gap-3 border-b border-border p-3">
          <div className="flex items-center gap-2">
            <label className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
                strokeWidth={1.5}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('search')}
                aria-label={t('search')}
                className="h-9 w-full rounded-[8px] border border-border bg-card pr-8 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={t('clearSearch')}
                  className="absolute top-2 right-2 grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" strokeWidth={1.5} />
                </button>
              )}
            </label>
            <span className="lg:hidden">{composeButton()}</span>
          </div>
          <div className="flex gap-1 overflow-x-auto lg:hidden" role="tablist" aria-label={t('foldersLabel')}>
            {FOLDERS.map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={folder === f}
                onClick={() => pickFolder(f)}
                className={cn(
                  'shrink-0 rounded-full px-3 py-1 text-xs transition-colors',
                  folder === f
                    ? 'bg-foreground font-medium text-background'
                    : 'text-muted-foreground hover:bg-muted',
                )}
              >
                {t(`folders.${f}`)}
              </button>
            ))}
          </div>
        </div>
        <EmailHistoryList
          list={list}
          selectedId={selected?.id ?? null}
          onSelect={open}
          showRecipient
          emptyLabel={query ? t('noResults') : t(`empty.${folder}`)}
          className="min-h-0 flex-1 overflow-y-auto"
        />
      </section>

      {/* Reading pane, with a follow-up to the same person underneath. */}
      <section className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto', !selected && 'hidden md:block')}>
        {selected ? (
          <div className="mx-auto flex max-w-[820px] flex-col gap-5 p-4 sm:p-6">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => open(null)}
              className="-ml-2 w-fit gap-1.5 md:hidden"
            >
              <ArrowLeft className="size-4" strokeWidth={1.5} />
              {t('back')}
            </Button>
            <EmailDetail email={selected} />
            {followUp ? (
              <div className="rounded-lg border border-border p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-sm font-medium text-foreground">
                    {t('followUpTitle', { name: recipientLabel(selected) })}
                  </h3>
                  <Button variant="ghost" size="sm" onClick={() => setFollowUp(false)}>
                    {t('followUpCancel')}
                  </Button>
                </div>
                <EmailComposer
                  key={selected.id}
                  config={config}
                  contact={
                    selected.contact?.email
                      ? { id: selected.contact.id, email: selected.contact.email }
                      : undefined
                  }
                  defaultTo={selected.to_email}
                  compact
                  onRecorded={(email) => {
                    list.prepend(email);
                    open(email);
                  }}
                />
              </div>
            ) : (
              <GatedButton
                canAct={canSend}
                gateReason={tGate('reasons.sendEmails')}
                variant="outline"
                onClick={() => setFollowUp(true)}
                className="w-fit gap-2"
              >
                <PenLine className="size-4" strokeWidth={1.5} />
                {t('followUp')}
              </GatedButton>
            )}
          </div>
        ) : (
          <p className="flex h-full items-center justify-center px-6 text-sm text-muted-foreground">
            {t('selectPrompt')}
          </p>
        )}
      </section>

      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('composeTitle')}</DialogTitle>
            <DialogDescription>{t('composeDesc')}</DialogDescription>
          </DialogHeader>
          <EmailComposer
            config={config}
            onRecorded={(email) => {
              list.prepend(email);
              open(email);
            }}
            onSent={() => setComposeOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

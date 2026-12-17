'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ChevronUp,
  Inbox,
  type LucideIcon,
  Minus,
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
  const [minimized, setMinimized] = useState(false);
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

  function openCompose() {
    setComposeOpen(true);
    setMinimized(false);
  }

  function closeCompose() {
    setComposeOpen(false);
    setMinimized(false);
  }

  function pickFolder(next: Folder) {
    setFolder(next);
    open(null);
  }

  const composeButton = (className?: string) => (
    <GatedButton
      canAct={canSend}
      gateReason={tGate('reasons.sendEmails')}
      onClick={openCompose}
      className={cn(settingsPrimaryButtonClass, 'gap-2 font-medium', className)}
    >
      <PenLine className="size-4" strokeWidth={1.5} />
      {t('compose')}
    </GatedButton>
  );

  return (
    // Fills the shell's fit-screen <main>; only the two panes scroll.
    <div className="flex min-h-0 flex-1 flex-col bg-card dark:bg-background">
      <h1 className="sr-only">{t('title')}</h1>

      {/* Page header: compose, folders, search and which mailbox sends. */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-2.5 lg:px-8">
        {composeButton()}
        <nav
          aria-label={t('foldersLabel')}
          className="flex min-w-0 items-center gap-1 overflow-x-auto"
        >
          {FOLDERS.map((f) => {
            const Icon = FOLDER_ICON[f];
            return (
              <button
                key={f}
                type="button"
                onClick={() => pickFolder(f)}
                aria-current={folder === f ? 'page' : undefined}
                className={cn(
                  'flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm transition-colors',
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
        <div className="flex w-full min-w-0 items-center gap-4 md:ml-auto md:w-auto">
          <label className="relative min-w-0 flex-1 md:w-[300px] md:flex-none">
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
          <div className="hidden max-w-[260px] min-w-0 text-xs xl:block">
            <p className="truncate text-muted-foreground">
              {t('mailbox')}{' '}
              <span className="text-foreground">
                {config === null
                  ? '…'
                  : config.configured
                    ? config.from_email
                    : t('mailboxNone')}
              </span>
            </p>
            {canEditSettings && (
              <Link
                href="/settings?tab=email"
                className="font-medium text-primary hover:underline"
              >
                {t('mailboxSettings')}
              </Link>
            )}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
      {/* List. On a phone the reading pane replaces it. */}
      <section
        aria-label={t('listLabel')}
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col border-border md:w-[400px] md:flex-none md:border-r',
          selected && 'hidden md:flex',
        )}
      >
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

      </div>

      {/* Compose window, docked at the bottom right like Gmail: the list
          and the open email stay usable behind it. Minimizing hides the
          form without unmounting it, so the draft is kept. */}
      {composeOpen && (
        <section
          role="dialog"
          aria-label={t('composeTitle')}
          className={cn(
            'fixed right-4 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 flex max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-t-xl border border-b-0 border-border bg-card shadow-2xl lg:right-8 lg:bottom-0',
            minimized ? 'w-[300px]' : 'w-[580px]',
          )}
        >
          <div className="flex h-11 shrink-0 items-center gap-1 bg-muted pr-2 pl-4">
            <button
              type="button"
              onClick={() => setMinimized((v) => !v)}
              className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground"
            >
              {t('composeTitle')}
            </button>
            <button
              type="button"
              onClick={() => setMinimized((v) => !v)}
              aria-label={minimized ? t('composeExpand') : t('composeMinimize')}
              className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
            >
              {minimized ? (
                <ChevronUp className="size-4" strokeWidth={1.5} />
              ) : (
                <Minus className="size-4" strokeWidth={1.5} />
              )}
            </button>
            <button
              type="button"
              onClick={closeCompose}
              aria-label={t('composeClose')}
              className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
            >
              <X className="size-4" strokeWidth={1.5} />
            </button>
          </div>
          <div
            className={cn(
              'max-h-[calc(100dvh-9rem)] overflow-y-auto p-4',
              minimized && 'hidden',
            )}
          >
            <EmailComposer
              config={config}
              compact
              onRecorded={(email) => {
                list.prepend(email);
                open(email);
              }}
              onSent={closeCompose}
            />
          </div>
        </section>
      )}
    </div>
  );
}

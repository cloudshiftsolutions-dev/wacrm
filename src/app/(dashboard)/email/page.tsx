'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, PenLine, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { EmailComposer } from '@/components/email/email-composer';
import { EmailDetail, EmailHistoryList } from '@/components/email/email-history';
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

const GUTTER = 'px-4 sm:px-6 lg:px-8';

export default function EmailPage() {
  const t = useTranslations('Email.page');
  const tGate = useTranslations('GatedButton');
  const canSend = useCan('send-messages');

  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<EmailRecord | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);

  // Search as you type, without a request per keystroke.
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(id);
  }, [search]);

  const config = useEmailConfigStatus();
  const list = useEmailList({ q: query || undefined });

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card dark:bg-background">
      <div className={cn('shrink-0 py-4 sm:py-5 lg:pt-6', GUTTER)}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-[20px] leading-7 font-medium tracking-[-0.01em] text-foreground md:text-[22px]">
              {t('title')}
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t('subtitle')}</p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-[260px] sm:flex-none">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
                strokeWidth={1.5}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('search')}
                aria-label={t('search')}
                className="h-9 w-full rounded-[8px] border border-border bg-card pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            </label>
            <GatedButton
              canAct={canSend}
              gateReason={tGate('reasons.sendEmails')}
              onClick={() => setComposeOpen(true)}
              className={cn(settingsPrimaryButtonClass, 'gap-2 font-medium')}
            >
              <PenLine className="size-4" strokeWidth={1.5} />
              {t('compose')}
            </GatedButton>
          </div>
        </div>
      </div>

      {/* List and reading pane side by side on desktop; on a phone the
          reading pane replaces the list. */}
      <div className="grid min-h-0 flex-1 border-t border-border md:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <section
          aria-label={t('listLabel')}
          className={cn(
            'min-h-0 overflow-y-auto md:border-r md:border-border',
            selected && 'hidden md:block',
          )}
        >
          <EmailHistoryList
            list={list}
            selectedId={selected?.id ?? null}
            onSelect={setSelected}
            showRecipient
            emptyLabel={query ? t('noResults') : t('empty')}
          />
        </section>

        <section className={cn('min-h-0 overflow-y-auto', !selected && 'hidden md:block')}>
          {selected ? (
            <div className={cn('flex max-w-[760px] flex-col gap-4 py-5', GUTTER)}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelected(null)}
                className="-ml-2 w-fit gap-1.5 md:hidden"
              >
                <ArrowLeft className="size-4" strokeWidth={1.5} />
                {t('back')}
              </Button>
              <EmailDetail email={selected} />
            </div>
          ) : (
            <p className="flex h-full items-center justify-center px-6 text-sm text-muted-foreground">
              {t('selectPrompt')}
            </p>
          )}
        </section>
      </div>

      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t('composeTitle')}</DialogTitle>
            <DialogDescription>{t('composeDesc')}</DialogDescription>
          </DialogHeader>
          <EmailComposer
            config={config}
            onRecorded={(email) => {
              list.prepend(email);
              setSelected(email);
            }}
            onSent={() => setComposeOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

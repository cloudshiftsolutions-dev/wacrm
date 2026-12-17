'use client';

import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useEmailConfigStatus, useEmailList } from '@/lib/email/client';
import type { EmailRecord } from '@/lib/email/types';

import { EmailComposer } from './email-composer';
import { EmailDetail, EmailHistoryList } from './email-history';

interface ContactEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: { id: string; name: string | null; email: string };
}

/**
 * Email one contact: what was sent to them before on the left, a new
 * message on the right. Picking an earlier email swaps the composer for
 * that email; "New email" brings the composer back with its draft intact.
 */
export function ContactEmailDialog({ open, onOpenChange, contact }: ContactEmailDialogProps) {
  const t = useTranslations('Email.contactDialog');
  const config = useEmailConfigStatus(open);
  const list = useEmailList({ contactId: contact.id }, open);
  const [selected, setSelected] = useState<EmailRecord | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-4xl">
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle>{t('title', { name: contact.name || contact.email })}</DialogTitle>
          <DialogDescription className="break-all">{contact.email}</DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 md:grid-cols-[300px_minmax(0,1fr)]">
          <section
            aria-label={t('previous')}
            className="flex max-h-56 min-h-0 flex-col border-b border-border md:max-h-none md:border-r md:border-b-0"
          >
            <h3 className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">
              {t('previous')}
            </h3>
            <EmailHistoryList
              list={list}
              selectedId={selected?.id ?? null}
              onSelect={setSelected}
              emptyLabel={t('empty')}
              className="min-h-0 flex-1 overflow-y-auto"
            />
          </section>

          <section className="min-h-0 overflow-y-auto p-5">
            {/* Kept mounted so a half-written draft survives a look at an
                earlier email. */}
            <div hidden={selected !== null}>
              <EmailComposer
                config={config}
                contact={{ id: contact.id, email: contact.email }}
                onRecorded={list.prepend}
              />
            </div>
            {selected && (
              <div className="flex flex-col gap-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelected(null)}
                  className="-ml-2 w-fit gap-1.5"
                >
                  <ArrowLeft className="size-4" strokeWidth={1.5} />
                  {t('newEmail')}
                </Button>
                <EmailDetail email={selected} />
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

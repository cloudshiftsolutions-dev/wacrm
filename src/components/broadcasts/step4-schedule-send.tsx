'use client';

import { MessageTemplate } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2, Send } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import { cn } from '@/lib/utils';
import { PREVIEW_MAX_AUDIENCE, type AudienceEstimate } from './step2-select-audience';

/** Recipients named in the reach box; the rest are "and N more". */
const REACH_SHOWN = 5;

interface Step4Props {
  name: string;
  onNameChange: (name: string) => void;
  template: MessageTemplate;
  /** From `useAudienceEstimate`, owned by the wizard. */
  estimate: AudienceEstimate;
  onSend: () => void;
  /** The confirmation dialog; opened by the wizard's Send button. */
  confirmOpen: boolean;
  onConfirmOpenChange: (open: boolean) => void;
  isProcessing: boolean;
  progress: number;
}

export function Step4ScheduleSend({
  name,
  onNameChange,
  template,
  estimate,
  onSend,
  confirmOpen,
  onConfirmOpenChange,
  isProcessing,
  progress,
}: Step4Props) {
  const t = useTranslations('Broadcasts.wizard');
  const { people, loadingCount } = estimate;
  // An unknown count is shown (and confirmed) as 0, as before.
  const estimatedReach = estimate.estimatedCount ?? 0;
  const shownPeople = people?.slice(0, REACH_SHOWN) ?? [];

  return (
    <div>
      <h2 className="text-lg leading-[26px] font-medium text-foreground">
        {t('scheduleSend.title')}
      </h2>
      <p className="mt-0.5 mb-5 text-sm text-muted-foreground">
        {t('scheduleSend.subtitle')}
      </p>

      <div className={cn('transition-opacity', isProcessing && 'opacity-60')}>
        {/* Broadcast Name */}
        <div className="max-w-[520px]">
          <label
            htmlFor="broadcast-name"
            className="mb-1.5 block text-[13px] text-muted-foreground"
          >
            {t('scheduleSend.broadcastName')}
          </label>
          <Input
            id="broadcast-name"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder={t('scheduleSend.broadcastNamePlaceholder')}
            disabled={isProcessing}
            className={cn(settingsInputClass, 'w-full')}
          />
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t('scheduleSend.nameHint')}
          </p>
        </div>

        {/* Estimated reach */}
        <div className="mt-5 rounded-[12px] border border-border p-4">
          <b className="mb-0.5 block text-sm font-medium text-foreground">
            {t('scheduleSend.estimatedReach')}
          </b>
          <p className="mb-3 text-[13px] text-muted-foreground">
            {t('scheduleSend.reachDesc')}
          </p>
          {loadingCount ? (
            <div className="flex h-[34px] items-center">
              <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
            </div>
          ) : (
            <>
              <div className="font-mono text-[28px] leading-[34px] font-medium tracking-[-0.01em] tabular-nums text-foreground">
                {estimatedReach.toLocaleString()}
              </div>
              {shownPeople.length > 0 ? (
                <>
                  <ul
                    aria-label={t('selectAudience.recipientList')}
                    className="mt-2 divide-y divide-border"
                  >
                    {shownPeople.map((person, i) => (
                      <li
                        key={`${person.phone}-${i}`}
                        className="flex items-center gap-2.5 py-2 text-[13px]"
                      >
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-[11px] text-muted-foreground uppercase">
                          {(person.name ?? '#').trim().charAt(0) || '#'}
                        </span>
                        <span className="min-w-0 truncate text-foreground">
                          {person.name ?? t('selectAudience.noName')}
                        </span>
                        <span className="ml-auto shrink-0 font-mono tabular-nums text-muted-foreground">
                          {person.phone}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {estimatedReach > shownPeople.length && (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {t('selectAudience.andMore', {
                        count: estimatedReach - shownPeople.length,
                      })}
                    </p>
                  )}
                </>
              ) : estimatedReach > PREVIEW_MAX_AUDIENCE ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t('selectAudience.tooManyToList')}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Sending progress */}
      {isProcessing && (
        <div className="mt-4 rounded-[12px] border border-border p-4" role="status">
          <div className="flex items-center justify-between gap-3">
            <b className="text-sm font-medium text-foreground">
              {progress > 0 ? t('scheduleSend.sending') : t('scheduleSend.preparing')}
            </b>
            <span className="font-mono text-[13px] tabular-nums text-muted-foreground">
              {progress}%
            </span>
          </div>
          <div
            className="mt-3.5 mb-2 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t('scheduleSend.keepTabOpen')}</p>
        </div>
      )}

      <Dialog open={confirmOpen} onOpenChange={onConfirmOpenChange}>
        <DialogContent
          showCloseButton={false}
          className="gap-0 rounded-[14px] border border-border bg-card p-6 ring-0 sm:max-w-[440px]"
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="text-base font-medium text-foreground">
              {t('scheduleSend.confirmTitle')}
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {t.rich('scheduleSend.confirmDesc', {
                count: estimatedReach,
                template: template.name,
                b: (chunks) => (
                  <span className="font-medium text-foreground">{chunks}</span>
                ),
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => onConfirmOpenChange(false)}
              className={cn(settingsGhostButtonClass, 'font-normal')}
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={() => {
                onConfirmOpenChange(false);
                onSend();
              }}
              className={cn(settingsPrimaryButtonClass, 'gap-2 font-normal shadow-none')}
            >
              <Send className="size-4" strokeWidth={1.5} />
              {t('scheduleSend.sendNow')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

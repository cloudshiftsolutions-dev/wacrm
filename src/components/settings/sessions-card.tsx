'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Laptop, Loader2, LogOut, Smartphone, Tablet } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { describeDevice, type DeviceInfo } from '@/lib/device-info';
import { settingsGhostButtonClass, settingsPrimaryButtonClass } from './settings-layout';

type Mode = 'others' | 'global';

/**
 * Sessions: shows this device, and signs out the other devices or all of
 * them. Signing in on several devices is fine; each keeps its own session.
 */
export function SessionsCard() {
  const t = useTranslations('Settings.profile');
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [device, setDevice] = useState<DeviceInfo | null>(null);

  useEffect(() => {
    // navigator is only available in the browser, after the first render.
    setDevice(describeDevice(navigator.userAgent));
  }, []);

  const onConfirm = async () => {
    if (!mode) return;
    setBusy(true);
    try {
      // 'others' keeps this device signed in; 'global' ends every session.
      const { error } = await createClient().auth.signOut({ scope: mode });
      if (error) {
        toast.error(t('signOutFailed', { message: error.message }));
        return;
      }
      if (mode === 'global') {
        window.location.href = '/login';
        return;
      }
      toast.success(t('signedOutOthers'));
      setMode(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('unknownError');
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const DeviceIcon = device?.kind === 'phone' ? Smartphone : device?.kind === 'tablet' ? Tablet : Laptop;

  return (
    <>
      <div className="space-y-3 pt-7">
        <div className="flex items-center gap-3 rounded-[12px] border border-border p-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
            <DeviceIcon className="size-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">
              {device ? t('deviceLabel', { browser: device.browser, os: device.os }) : '…'}
            </p>
            <p className="text-[13px] text-muted-foreground">{t('thisDeviceDesc')}</p>
          </div>
          <span className="shrink-0 rounded-full bg-status-good/15 px-2 py-0.5 text-[11px] font-medium text-status-good">
            {t('thisDevice')}
          </span>
        </div>

        <div className="flex flex-col gap-4 rounded-[12px] border border-border p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">{t('otherDevicesTitle')}</p>
            <p className="text-[13px] text-muted-foreground">{t('otherDevicesDesc')}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setMode('others')}
            className={cn(settingsGhostButtonClass, 'shrink-0 self-start sm:self-auto')}
          >
            <LogOut className="size-4" strokeWidth={1.5} />
            {t('signOutOthers')}
          </Button>
        </div>

        <div className="flex flex-col gap-4 rounded-[12px] border border-destructive/25 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">{t('signOutEverywhere')}</p>
            <p className="text-[13px] text-muted-foreground">{t('sessionsDesc')}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setMode('global')}
            className={cn(
              settingsGhostButtonClass,
              'shrink-0 self-start border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive sm:self-auto',
            )}
          >
            <LogOut className="size-4" strokeWidth={1.5} />
            {t('signOutAll')}
          </Button>
        </div>
      </div>

      <Dialog open={mode !== null} onOpenChange={(next) => !next && !busy && setMode(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {mode === 'others' ? t('signOutOthersConfirmTitle') : t('signOutConfirmTitle')}
            </DialogTitle>
            <DialogDescription>
              {mode === 'others' ? t('signOutOthersConfirmDesc') : t('signOutConfirmDesc')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setMode(null)} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className={cn(settingsPrimaryButtonClass, 'shadow-none')}
            >
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('signingOut')}
                </>
              ) : mode === 'others' ? (
                t('signOutOthers')
              ) : (
                t('signOutEverywhere')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

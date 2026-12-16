'use client';

import { useCallback, useEffect, useState } from 'react';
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
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { describeDevice, type DeviceInfo } from '@/lib/device-info';
import { settingsGhostButtonClass, settingsPrimaryButtonClass } from './settings-layout';

type Mode = 'others' | 'global';

/** One row of `list_my_sessions()` (migration 073). */
interface SessionRow {
  id: string;
  created_at: string;
  last_active_at: string | null;
  user_agent: string | null;
  ip: string | null;
  is_current: boolean;
}

function deviceIcon(kind: DeviceInfo['kind']) {
  return kind === 'phone' ? Smartphone : kind === 'tablet' ? Tablet : Laptop;
}

/** "5 minutes ago" in the user's language; null when it was just now. */
function relativeTime(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (!Number.isFinite(seconds) || Math.abs(seconds) < 120) return null;
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return null;
}

/**
 * Sessions: shows this device, and signs out the other devices or all of
 * them. Signing in on several devices is fine; each keeps its own session.
 */
export function SessionsCard() {
  const t = useTranslations('Settings.profile');
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const locale = useLocale();
  // null = not loaded, or the list isn't available (migration 073 not
  // applied yet): the card then shows just this device, as before.
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      const { data, error } = await createClient().rpc('list_my_sessions');
      setSessions(error || !Array.isArray(data) ? null : (data as SessionRow[]));
    } catch {
      setSessions(null);
    }
  }, []);

  useEffect(() => {
    // Loads once on open; the setters run after the await.
    void loadSessions();
  }, [loadSessions]);

  const revoke = async (row: SessionRow) => {
    setRevoking(row.id);
    try {
      const { data, error } = await createClient().rpc('revoke_my_session', {
        p_session_id: row.id,
      });
      if (error || data !== true) {
        toast.error(t('signOutDeviceFailed'));
        return;
      }
      setSessions((list) => (list ? list.filter((x) => x.id !== row.id) : list));
      toast.success(t('signedOutDevice'));
    } catch {
      toast.error(t('signOutDeviceFailed'));
    } finally {
      setRevoking(null);
    }
  };

  const others = sessions?.filter((row) => !row.is_current) ?? null;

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
      void loadSessions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('unknownError');
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const DeviceIcon = deviceIcon(device?.kind ?? 'computer');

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

        <div className="rounded-[12px] border border-border">
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{t('otherDevicesTitle')}</p>
              <p className="text-[13px] text-muted-foreground">
                {others && others.length === 0 ? t('noOtherDevices') : t('otherDevicesDesc')}
              </p>
            </div>
            {others === null || others.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setMode('others')}
                className={cn(settingsGhostButtonClass, 'shrink-0 self-start sm:self-auto')}
              >
                <LogOut className="size-4" strokeWidth={1.5} />
                {t('signOutOthers')}
              </Button>
            ) : null}
          </div>
          {others && others.length > 0 ? (
            <>
              <ul className="divide-y divide-border border-t border-border">
                {others.map((row) => {
                  const info = describeDevice(row.user_agent ?? '');
                  const Icon = deviceIcon(info.kind);
                  const label = t('deviceLabel', { browser: info.browser, os: info.os });
                  const when = relativeTime(row.last_active_at, locale);
                  return (
                    <li key={row.id} className="flex items-center gap-3 px-4 py-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-muted text-muted-foreground">
                        <Icon className="size-4" strokeWidth={1.5} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{label}</p>
                        <p className="truncate text-[13px] text-muted-foreground">
                          {when ? t('lastActive', { time: when }) : t('activeNow')}
                          {row.ip ? (
                            <>
                              {' · '}
                              <span className="font-mono text-xs tabular-nums">{row.ip}</span>
                            </>
                          ) : null}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => revoke(row)}
                        disabled={revoking !== null}
                        aria-label={t('signOutDeviceAria', { device: label })}
                        className={cn(settingsGhostButtonClass, 'shrink-0')}
                      >
                        {revoking === row.id ? (
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                        ) : (
                          <LogOut className="size-4" strokeWidth={1.5} />
                        )}
                        <span className="hidden sm:inline">{t('signOutDevice')}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
                {t('revokeNote')}
              </p>
            </>
          ) : null}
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

'use client';

import { useState, useSyncExternalStore } from 'react';
import { Bell, CircleAlert, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useBrowserNotifyPref } from '@/hooks/use-browser-notifications';
import {
  BROWSER_NOTIFY_CHANGE_EVENT,
  getNotificationPermission,
  writeBrowserNotifyPref,
  type BrowserNotifyPermission,
} from '@/lib/notifications/browser-notify';
import { cn } from '@/lib/utils';

import { SettingsBlock, settingsGhostButtonClass } from './settings-layout';

// `Notification.permission` has no change event of its own. Re-read it
// whenever the tab regains focus (the user may have flipped the site
// setting in the browser UI) and whenever our own preference changes
// (right after requestPermission resolves).
function subscribePermission(onChange: () => void): () => void {
  window.addEventListener('focus', onChange);
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener(BROWSER_NOTIFY_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('focus', onChange);
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener(BROWSER_NOTIFY_CHANGE_EVENT, onChange);
  };
}

const serverPermission = (): BrowserNotifyPermission => 'unsupported';

/**
 * "Browser notifications" card — device-scoped opt-in for desktop
 * alerts about new customer messages (issue #516). Persistence is
 * localStorage; the browser's own permission grant is the real gate,
 * so the switch reads as off whenever that grant is missing.
 */
export function BrowserNotificationsCard({ className }: { className?: string }) {
  const t = useTranslations('Settings.browserNotifications');
  const enabled = useBrowserNotifyPref();
  const permission = useSyncExternalStore(
    subscribePermission,
    getNotificationPermission,
    serverPermission,
  );
  const [requesting, setRequesting] = useState(false);

  const supported = permission !== 'unsupported';
  const checked = enabled && permission === 'granted';

  const onToggle = async (next: boolean) => {
    if (!next) {
      writeBrowserNotifyPref(false);
      return;
    }
    if (permission === 'granted') {
      writeBrowserNotifyPref(true);
      return;
    }
    if (permission === 'denied') {
      toast.error(t('statusDenied'), { description: t('deniedHint') });
      return;
    }
    setRequesting(true);
    try {
      const result = await Notification.requestPermission();
      // Also dispatches the change event, which refreshes `permission`.
      writeBrowserNotifyPref(result === 'granted');
      if (result === 'denied') {
        toast.error(t('permissionDeniedToast'), { description: t('deniedHint') });
      }
    } finally {
      setRequesting(false);
    }
  };

  const sendTest = () => {
    try {
      new Notification(t('testTitle'), {
        body: t('testBody'),
        icon: '/icon',
        tag: 'wacrm-test-notification',
      });
    } catch {
      toast.error(t('unsupported'));
    }
  };

  const statusKey =
    permission === 'granted'
      ? 'statusGranted'
      : permission === 'denied'
        ? 'statusDenied'
        : 'statusDefault';

  // Status strings end in a full stop; chips read better without one.
  const statusText = t(statusKey).replace(/\.$/, '');
  const statusDot =
    permission === 'granted'
      ? 'bg-status-good'
      : permission === 'denied'
        ? 'bg-status-warning'
        : 'bg-muted-foreground';

  return (
    <SettingsBlock
      title={t('title')}
      description={t('description')}
      className={className}
    >
      {!supported ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CircleAlert className="size-4 shrink-0" strokeWidth={1.5} />
          {t('unsupported')}
        </p>
      ) : (
        <div className="flex max-w-[640px] flex-col gap-5">
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{t('toggleLabel')}</p>
              <p className="text-[13px] text-muted-foreground">{t('toggleDesc')}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {requesting && (
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              )}
              <Switch
                checked={checked}
                onCheckedChange={(next) => void onToggle(next)}
                disabled={requesting || permission === 'denied'}
                aria-label={t('toggleLabel')}
              />
            </div>
          </div>

          <div>
            <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md border border-border px-2 text-xs whitespace-nowrap text-muted-foreground">
              <span className={cn('size-1.5 rounded-full', statusDot)} />
              {statusText}
            </span>
          </div>

          {permission === 'denied' && (
            <p className="flex items-start gap-2 rounded-[8px] border border-status-warning/25 bg-warn-soft px-3 py-2 text-xs text-status-warning">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} />
              <span>{t('deniedHint')}</span>
            </p>
          )}

          <div>
            <Button
              type="button"
              variant="ghost"
              onClick={sendTest}
              disabled={!checked}
              className={settingsGhostButtonClass}
            >
              <Bell className="size-4" strokeWidth={1.5} />
              {t('sendTest')}
            </Button>
          </div>
        </div>
      )}
    </SettingsBlock>
  );
}

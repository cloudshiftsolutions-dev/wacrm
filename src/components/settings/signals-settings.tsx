'use client';

// ============================================================
// SignalsSettings — Settings → Closer Signals
//
// Turns this account's connection to Closer Signals on and off, and
// shows what to register on the Signals side: the webhook URL, the
// issuer and the public key. Admin+ only, like the routes behind it.
//
// The webhook secret is shown ONCE, right after turning on or
// rotating, in a dialog. The server keeps it encrypted and never
// returns it again, so the dialog says so; "rotate" is the way to get
// a new one.
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Loader2, Radar } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import {
  SettingsBlock,
  SettingsIconTile,
  SettingsPanel,
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from './settings-layout';
import { SettingsPanelHead } from './settings-panel-head';

interface SignalsStatus {
  enabled: boolean;
  connectionId: string | null;
  webhookPath: string | null;
  issuer: string | null;
  publicKey: string | null;
  createdAt: string | null;
  rotatedAt: string | null;
  signalsUrl: string | null;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function webhookUrlOf(origin: string, path: string | null): string {
  return path ? `${origin.replace(/\/+$/, '')}${path}` : '';
}

export function SignalsSettings() {
  const { canEditSettings, profileLoading } = useAuth();
  const t = useTranslations('Settings.signals');

  const [status, setStatus] = useState<SignalsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'enable' | 'disable' | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/signals', { cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || t('loadFailed'));
        return;
      }
      setStatus(payload as SignalsStatus);
    } catch (err) {
      console.error('[SignalsSettings] load error:', err);
      toast.error(t('networkError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (profileLoading) return;
    if (!canEditSettings) {
      setLoading(false);
      return;
    }
    void load();
  }, [profileLoading, canEditSettings, load]);

  async function enable() {
    setBusy('enable');
    try {
      const res = await fetch('/api/account/signals', { method: 'POST' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || t('enableFailed'));
        return;
      }
      const { webhookSecret, ...next } = payload as SignalsStatus & {
        webhookSecret: string;
      };
      setStatus(next);
      setSecret(webhookSecret);
    } catch (err) {
      console.error('[SignalsSettings] enable error:', err);
      toast.error(t('networkError'));
    } finally {
      setBusy(null);
    }
  }

  async function disable() {
    setBusy('disable');
    try {
      const res = await fetch('/api/account/signals', { method: 'DELETE' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || t('disableFailed'));
        return;
      }
      setConfirmOff(false);
      toast.success(t('disabled'));
      await load();
    } catch (err) {
      console.error('[SignalsSettings] disable error:', err);
      toast.error(t('networkError'));
    } finally {
      setBusy(null);
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }

  const head = (
    <SettingsPanelHead
      title={t('title')}
      description={t('description')}
      action={
        status?.enabled ? (
          <>
            <Button
              variant="ghost"
              onClick={() => setConfirmOff(true)}
              disabled={busy !== null}
              className={cn(settingsGhostButtonClass, 'hover:text-destructive')}
            >
              {t('turnOff')}
            </Button>
            <Button
              variant="ghost"
              onClick={enable}
              disabled={busy !== null}
              className={cn(settingsGhostButtonClass, 'gap-1.5')}
            >
              {busy === 'enable' ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
              ) : null}
              {t('rotate')}
            </Button>
          </>
        ) : null
      }
    />
  );

  if (loading || profileLoading) {
    return (
      <SettingsPanel>
        {head}
        <div className="flex items-center justify-center py-12">
          <Loader2
            className="text-muted-foreground size-5 animate-spin"
            strokeWidth={1.5}
          />
        </div>
      </SettingsPanel>
    );
  }

  if (!canEditSettings) {
    return (
      <SettingsPanel>
        {head}
        <p className="text-muted-foreground pt-6 text-sm">{t('adminOnly')}</p>
      </SettingsPanel>
    );
  }

  return (
    <SettingsPanel>
      {head}

      {!status?.enabled ? (
        <div className="border-border mt-6 flex flex-col items-center justify-center rounded-[12px] border border-dashed px-4 py-10 text-center">
          <SettingsIconTile icon={Radar} />
          <p className="text-foreground mt-3 text-sm">{t('offTitle')}</p>
          <p className="text-muted-foreground mt-1 max-w-[440px] text-[13px]">
            {t('offBody')}
          </p>
          <Button
            onClick={enable}
            disabled={busy !== null}
            className={cn(settingsPrimaryButtonClass, 'mt-4 gap-1.5')}
          >
            {busy === 'enable' ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
            ) : null}
            {t('turnOn')}
          </Button>
        </div>
      ) : (
        <div className="pt-2">
          <SettingsBlock
            title={t('webhookTitle')}
            description={t('webhookHint')}
          >
            <CopyRow
              value={webhookUrlOf(origin, status.webhookPath)}
              onCopy={copy}
              copyLabel={t('copy')}
            />
          </SettingsBlock>
          <SettingsBlock title={t('issuerTitle')} description={t('issuerHint')}>
            <CopyRow
              value={status.issuer ?? ''}
              onCopy={copy}
              copyLabel={t('copy')}
            />
          </SettingsBlock>
          <SettingsBlock title={t('keyTitle')} description={t('keyHint')}>
            <div className="max-w-[520px] space-y-2">
              <Textarea
                readOnly
                value={status.publicKey ?? ''}
                rows={4}
                className="font-mono text-xs"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                variant="ghost"
                onClick={() => copy(status.publicKey ?? '')}
                className={cn(settingsGhostButtonClass, 'gap-1.5')}
              >
                <Copy className="size-4" strokeWidth={1.5} />
                {t('copy')}
              </Button>
            </div>
          </SettingsBlock>
          <SettingsBlock
            title={t('addressTitle')}
            description={t('addressHint')}
          >
            {status.signalsUrl ? (
              <p className="text-foreground font-mono text-sm">
                {status.signalsUrl}
              </p>
            ) : (
              <p className="text-muted-foreground text-sm">
                {t.rich('addressMissing', {
                  code: (chunks: React.ReactNode) => (
                    <code className="font-mono text-xs">{chunks}</code>
                  ),
                })}
              </p>
            )}
          </SettingsBlock>
          {status.createdAt ? (
            <p className="text-muted-foreground pb-6 text-xs">
              {status.rotatedAt
                ? t('rotatedOn', {
                    created: fmtDate(status.createdAt),
                    rotated: fmtDate(status.rotatedAt),
                  })
                : t('createdOn', { created: fmtDate(status.createdAt) })}
            </p>
          ) : null}
        </div>
      )}

      <Dialog
        open={secret !== null}
        onOpenChange={(open) => {
          if (!open) setSecret(null);
        }}
      >
        <DialogContent className="border-border bg-popover sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground font-medium">
              {t('secretTitle')}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t('secretDesc')}
            </DialogDescription>
          </DialogHeader>
          <CopyRow value={secret ?? ''} onCopy={copy} copyLabel={t('copy')} />
          <DialogFooter>
            <Button
              onClick={() => setSecret(null)}
              className={settingsPrimaryButtonClass}
            >
              {t('done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent className="border-border bg-card text-foreground w-[min(420px,calc(100%-32px))] gap-0 rounded-[14px] border p-6 shadow-lg ring-0 data-[size=default]:max-w-none data-[size=default]:sm:max-w-none">
          <AlertDialogTitle className="text-base leading-[22px] font-medium">
            {t('offConfirmTitle')}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-muted-foreground mt-1.5 mb-5 text-sm">
            {t('offConfirmDesc')}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setConfirmOff(false)}
              className={settingsGhostButtonClass}
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={disable}
              disabled={busy !== null}
              className={cn(
                settingsPrimaryButtonClass,
                'bg-destructive hover:bg-destructive/90 gap-1.5'
              )}
            >
              {busy === 'disable' ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
              ) : null}
              {t('turnOff')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsPanel>
  );
}

function CopyRow({
  value,
  onCopy,
  copyLabel,
}: {
  value: string;
  onCopy: (value: string) => void;
  copyLabel: string;
}) {
  return (
    <div className="flex max-w-[520px] gap-2">
      <Input
        readOnly
        value={value}
        className={cn(settingsInputClass, 'font-mono text-xs')}
        onFocus={(e) => e.currentTarget.select()}
      />
      <Button
        type="button"
        variant="ghost"
        onClick={() => onCopy(value)}
        className={cn(settingsGhostButtonClass, 'gap-1.5')}
      >
        <Copy className="size-4" strokeWidth={1.5} />
        {copyLabel}
      </Button>
    </div>
  );
}

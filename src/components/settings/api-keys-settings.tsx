'use client';

// ============================================================
// ApiKeysSettings — Settings → API keys
//
// Manage the credentials that authenticate the public REST API
// (`/api/v1/*`). Any member sees the roster (read-only); admin+ can
// mint and revoke (gated by <RequireRole min="admin"> here and the
// admin-only API routes + RLS on the server).
//
// One-time reveal: a freshly-minted key's plaintext is shown ONCE in
// the creation dialog. After it closes, only the prefix remains —
// the server stores just the hash. The UI states this explicitly so
// the absence of a "copy again" button reads as intentional, not a
// bug (same lesson as the invite-link flow).
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, KeyRound, Loader2, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RequireRole } from '@/components/auth/require-role';
import { useAuth } from '@/hooks/use-auth';
import {
  API_SCOPES,
  SCOPE_DESCRIPTIONS,
  type ApiScope,
} from '@/lib/api-keys/scopes';
import { cn } from '@/lib/utils';
import { useTranslations } from 'next-intl';
import {
  SettingsIconTile,
  SettingsList,
  SettingsPanel,
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from './settings-layout';
import { SettingsPanelHead } from './settings-panel-head';

interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function keyStatus(k: ApiKey): 'active' | 'revoked' | 'expired' {
  if (k.revoked_at) return 'revoked';
  if (k.expires_at && new Date(k.expires_at).getTime() <= Date.now())
    return 'expired';
  return 'active';
}

export function ApiKeysSettings() {
  const { canEditSettings } = useAuth();
  const t = useTranslations('Settings.apiKeys');

  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/api-keys', { cache: 'no-store' });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('loadFailed'));
        return;
      }
      const data = (await res.json()) as { keys: ApiKey[] };
      setKeys(data.keys);
    } catch (err) {
      console.error('[ApiKeysSettings] load error:', err);
      toast.error(t('networkError'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRevoke(key: ApiKey) {
    setRevoking(key.id);
    try {
      const res = await fetch(`/api/account/api-keys/${key.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('revokeFailed'));
        return;
      }
      toast.success(t('revokeSuccess', { name: key.name }));
      // Reflect the revoke locally without a refetch.
      setKeys((prev) =>
        prev.map((k) =>
          k.id === key.id ? { ...k, revoked_at: new Date().toISOString() } : k
        )
      );
    } catch (err) {
      console.error('[ApiKeysSettings] revoke error:', err);
      toast.error(t('networkError'));
    } finally {
      setRevoking(null);
    }
  }

  return (
    <SettingsPanel>
      <SettingsPanelHead
        title={t('title')}
        description={
          t.rich('description', {
            apiCode: (chunks: React.ReactNode) => <code className="font-mono text-xs">{chunks}</code>,
            headerCode: (chunks: React.ReactNode) => <code className="font-mono text-xs">{chunks}</code>
          })
        }
        action={
          <RequireRole min="admin">
            <Button
              onClick={() => setCreateOpen(true)}
              className={cn(settingsPrimaryButtonClass, 'gap-1.5')}
            >
              <Plus className="size-4" strokeWidth={1.5} />
              {t('newApiKey')}
            </Button>
          </RequireRole>
        }
      />

      <div className="pt-6">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />
          </div>
        ) : keys.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-border px-4 py-10 text-center">
            <SettingsIconTile icon={KeyRound} />
            <p className="mt-3 text-sm text-foreground">{t('noApiKeys')}</p>
            {canEditSettings ? (
              <p className="mt-1 text-[13px] text-muted-foreground">
                {t.rich('createOneHint', {
                  bold: (chunks: React.ReactNode) => (
                    <span className="text-foreground">{chunks}</span>
                  ),
                })}
              </p>
            ) : (
              <p className="mt-1 text-[13px] text-muted-foreground">
                {t('askAdminHint')}
              </p>
            )}
          </div>
        ) : (
          <SettingsList>
            {keys.map((k) => {
              const status = keyStatus(k);
              return (
                <div
                  key={k.id}
                  className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-3.5"
                >
                  <SettingsIconTile icon={KeyRound} />
                  <div className="min-w-[200px] flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {k.name}{' '}
                      <span className="font-mono text-xs font-normal text-muted-foreground">
                        {k.key_prefix}…
                      </span>
                    </p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {t('created', { date: fmtDate(k.created_at) })}
                      {' · '}
                      {k.last_used_at
                        ? t('lastUsed', { date: fmtDate(k.last_used_at) })
                        : t('neverUsed')}
                      {k.expires_at && status !== 'expired'
                        ? ` · ${t('expires', { date: fmtDate(k.expires_at) })}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {k.scopes.length === 0 ? (
                      <span className="text-xs text-muted-foreground">{t('noScopes')}</span>
                    ) : (
                      k.scopes.map((s) => (
                        <span
                          key={s}
                          className="inline-flex h-[22px] items-center rounded-md border border-border px-2 text-xs whitespace-nowrap text-muted-foreground"
                        >
                          {s}
                        </span>
                      ))
                    )}
                  </div>

                  {status === 'active' ? (
                    <RequireRole min="admin">
                      <Button
                        variant="ghost"
                        onClick={() => handleRevoke(k)}
                        disabled={revoking === k.id}
                        className={cn(settingsGhostButtonClass, 'h-8 gap-1.5 hover:text-destructive')}
                      >
                        {revoking === k.id ? (
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                        ) : null}
                        {t('revoke')}
                      </Button>
                    </RequireRole>
                  ) : (
                    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md border border-border px-2 text-xs whitespace-nowrap text-muted-foreground">
                      <span className="size-1.5 rounded-full bg-muted-foreground" />
                      {status === 'revoked' ? t('revoked') : t('expired')}
                    </span>
                  )}
                </div>
              );
            })}
          </SettingsList>
        )}
        {loading ? null : (
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t.rich('scopesHint', {
              code: (chunks: React.ReactNode) => (
                <code className="font-mono text-[11px]">{chunks}</code>
              ),
            })}
          </p>
        )}
      </div>

      <CreateKeyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={load}
      />
    </SettingsPanel>
  );
}

// ------------------------------------------------------------
// Create dialog — form → one-time plaintext reveal.
// ------------------------------------------------------------

function CreateKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const t = useTranslations('Settings.apiKeys');
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiScope[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // Once set, we switch from the form to the reveal view.
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  function reset() {
    setName('');
    setScopes([]);
    setSubmitting(false);
    setCreatedKey(null);
  }

  function toggleScope(scope: ApiScope, checked: boolean) {
    setScopes((prev) =>
      checked ? [...prev, scope] : prev.filter((s) => s !== scope)
    );
  }

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error(t('nameRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/account/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, scopes }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || t('createError'));
        return;
      }
      setCreatedKey(payload.plaintext as string);
      onCreated();
    } catch (err) {
      console.error('[CreateKeyDialog] create error:', err);
      toast.error(t('networkError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function copyKey() {
    if (!createdKey) return;
    try {
      await navigator.clipboard.writeText(createdKey);
      toast.success(t('copySuccess'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="border-border bg-popover sm:max-w-md">
        {createdKey ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-medium text-popover-foreground">
                {t('copyTitle')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('copyDesc')}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1.5">
              <Label className="text-[13px] font-normal text-muted-foreground">{t('apiKeyLabel')}</Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={createdKey}
                  className={cn(settingsInputClass, 'font-mono text-xs')}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={copyKey}
                  className={cn(settingsGhostButtonClass, 'gap-1.5')}
                >
                  <Copy className="size-4" strokeWidth={1.5} />
                  {t('copy')}
                </Button>
              </div>
            </div>

            <DialogFooter>
              <Button
                onClick={() => {
                  reset();
                  onOpenChange(false);
                }}
                className={settingsPrimaryButtonClass}
              >
                {t('done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-medium text-popover-foreground">
                {t('newKeyTitle')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('newKeyDesc')}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="api-key-name" className="text-[13px] font-normal text-muted-foreground">
                  {t('nameLabel')}
                </Label>
                <Input
                  id="api-key-name"
                  value={name}
                  maxLength={80}
                  placeholder={t('namePlaceholder')}
                  onChange={(e) => setName(e.target.value)}
                  className={settingsInputClass}
                />
              </div>

              <div className="space-y-2">
                <Label className="text-[13px] font-normal text-muted-foreground">{t('scopesLabel')}</Label>
                <div className="divide-y divide-border/70 overflow-hidden rounded-[12px] border border-border">
                  {API_SCOPES.map((scope) => (
                    <label
                      key={scope}
                      className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 transition-colors hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={scopes.includes(scope)}
                        onCheckedChange={(checked) =>
                          toggleScope(scope, checked === true)
                        }
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="text-foreground block font-mono text-xs">
                          {scope}
                        </span>
                        <span className="text-muted-foreground block text-xs">
                          {SCOPE_DESCRIPTIONS[scope]}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="text-muted-foreground text-xs">
                  {t.rich('scopesHint', {
                    code: (chunks: React.ReactNode) => (
                      <code className="font-mono text-[11px]">{chunks}</code>
                    ),
                  })}
                </p>
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="ghost"
                onClick={() => {
                  reset();
                  onOpenChange(false);
                }}
                className={settingsGhostButtonClass}
              >
                {t('cancel')}
              </Button>
              <Button
                onClick={handleCreate}
                disabled={submitting}
                className={cn(settingsPrimaryButtonClass, 'gap-1.5')}
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                    {t('creating')}
                  </>
                ) : (
                  t('createKey')
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Check, Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  SettingsBlock,
  SettingsField,
  SettingsSaveBar,
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from './settings-layout';
import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults';
import type { AiProvider } from '@/lib/ai/types';
import type { AccountMember } from '@/types';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { useTranslations } from 'next-intl';
import { invalidateAiAccountStatus } from '@/lib/ai/account-status-cache';

const MASKED_KEY = '••••••••••••••••';

// Radix Select can't use an empty-string item value, so the "leave
// unassigned" choice gets a sentinel that maps to null in the payload.
const HANDOFF_QUEUE = '__queue__';

const PROVIDER_LABEL: Record<Exclude<AiProvider, 'openai_compatible'>, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
};

const KEY_PLACEHOLDER: Record<AiProvider, string> = {
  openai: 'sk-...',
  anthropic: 'sk-ant-...',
  openai_compatible: 'your-api-key',
};

/** Outlined destructive button (the mockup's `.btn.d`). */
const destructiveButtonClass =
  'h-9 rounded-[8px] border border-destructive/35 bg-transparent px-3 font-normal text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/10';

interface AiConfigProps {
  /** No longer rendered here; kept so existing callers still compile. */
  onOpenPlayground?: () => void;
  /** Called after a successful save and after a successful remove. */
  onSaved?: () => void;
}

export function AiConfig({ onSaved }: AiConfigProps = {}) {
  const { accountId, accountRole, profileLoading } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;
  const t = useTranslations('Settings.aiConfig');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Inline result line under the key field (shown alongside the toasts).
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(
    null,
  );
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);

  const [configured, setConfigured] = useState(false);
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [model, setModel] = useState(AI_PROVIDER_DEFAULT_MODEL.openai);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [embeddingsKey, setEmbeddingsKey] = useState('');
  const [embeddingsKeyEdited, setEmbeddingsKeyEdited] = useState(false);
  const [hasStoredEmbeddingsKey, setHasStoredEmbeddingsKey] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  const [maxPerConversation, setMaxPerConversation] = useState(3);
  // Empty string = leave unassigned (shared queue).
  const [handoffAgentId, setHandoffAgentId] = useState('');
  const [members, setMembers] = useState<AccountMember[]>([]);

  // Guard keyed on the account (not a bare boolean) so an in-place
  // account switch — ownership transfer, multi-account membership —
  // refetches instead of showing the previous account's config. Mirrors
  // the loadedAccountIdRef pattern in whatsapp-config.tsx.
  const loadedAccountIdRef = useRef<string | null>(null);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/config');
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('loadFailed'));
        return;
      }
      if (data.configured) {
        setConfigured(true);
        setProvider(data.provider);
        setModel(data.model);
        setBaseUrl(data.base_url ?? '');
        setSystemPrompt(data.system_prompt ?? '');
        setIsActive(data.is_active);
        setAutoReplyEnabled(data.auto_reply_enabled);
        setMaxPerConversation(data.auto_reply_max_per_conversation ?? 3);
        setHandoffAgentId(data.handoff_agent_id ?? '');
        setHasStoredKey(Boolean(data.has_key));
        setApiKey(data.has_key ? MASKED_KEY : '');
        setKeyEdited(false);
        setHasStoredEmbeddingsKey(Boolean(data.has_embeddings_key));
        setEmbeddingsKey(data.has_embeddings_key ? MASKED_KEY : '');
        setEmbeddingsKeyEdited(false);
      }
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accountId || loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    void fetchConfig();
    // Members populate the handoff-target picker. Best-effort — on an
    // older deployment without the endpoint the picker just shows the
    // queue option.
    void fetchAccountMembers().then(setMembers);
  }, [accountId, fetchConfig]);

  // Swap the model default when the provider changes, unless the user
  // typed a custom model.
  const handleProviderChange = (next: AiProvider) => {
    setProvider(next);
    const isDefaultModel =
      model === AI_PROVIDER_DEFAULT_MODEL.openai ||
      model === AI_PROVIDER_DEFAULT_MODEL.anthropic ||
      model === AI_PROVIDER_DEFAULT_MODEL.openai_compatible ||
      model.trim() === '';
    if (isDefaultModel) setModel(next === 'openai_compatible' ? '' : AI_PROVIDER_DEFAULT_MODEL[next]);
  };

  const keyPayload = () => (keyEdited ? apiKey.trim() : undefined);

  // undefined = leave unchanged; '' typed = null (clear); text = set.
  const embeddingsKeyPayload = () =>
    embeddingsKeyEdited ? embeddingsKey.trim() || null : undefined;

  const buildBody = () => ({
    provider,
    model: model.trim(),
    base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
    api_key: keyPayload(),
    embeddings_api_key: embeddingsKeyPayload(),
    system_prompt: systemPrompt.trim() || null,
    is_active: isActive,
    auto_reply_enabled: autoReplyEnabled,
    auto_reply_max_per_conversation: maxPerConversation,
    handoff_agent_id: handoffAgentId || null,
  });

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model: model.trim(),
          base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
          api_key: keyPayload(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(t('testSuccess'));
        setTestResult({ ok: true, message: t('testOk') });
      } else {
        const message = data.error ?? t('testRejected');
        toast.error(message);
        setTestResult({ ok: false, message });
      }
    } catch {
      toast.error(t('testNetworkError'));
      setTestResult({ ok: false, message: t('testNetworkError') });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!model.trim()) {
      toast.error(t('missingModel'));
      return;
    }
    if (provider === 'openai_compatible' && !baseUrl.trim()) {
      toast.error(t('missingBaseUrl'));
      return;
    }
    if (!configured && !keyEdited) {
      toast.error(t('missingApiKey'));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildBody()),
      });
      const data = await res.json();
      if (res.ok) {
        invalidateAiAccountStatus();
        toast.success(t('saveSuccess'));
        await fetchConfig();
        onSaved?.();
      } else {
        toast.error(data.error ?? t('saveFailed'));
      }
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      const res = await fetch('/api/ai/config', { method: 'DELETE' });
      if (res.ok) {
        invalidateAiAccountStatus();
        toast.success(t('removeSuccess'));
        setConfigured(false);
        setBaseUrl('');
        setHasStoredKey(false);
        setApiKey('');
        setKeyEdited(false);
        setHasStoredEmbeddingsKey(false);
        setEmbeddingsKey('');
        setEmbeddingsKeyEdited(false);
        setIsActive(false);
        setAutoReplyEnabled(false);
        setSystemPrompt('');
        setHandoffAgentId('');
        setTestResult(null);
        onSaved?.();
      } else {
        const data = await res.json();
        toast.error(data.error ?? t('removeFailed'));
      }
    } catch {
      toast.error(t('removeFailed'));
    } finally {
      setRemoving(false);
    }
  };

  if (loading || profileLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('loading')}
      </div>
    );
  }

  const disabled = !canEdit || saving;
  const stepperDisabled = disabled || !autoReplyEnabled;

  const blockClass =
    'gap-y-3.5 py-[22px] md:grid-cols-[220px_minmax(0,1fr)] md:gap-x-7 md:gap-y-4 md:py-7 lg:gap-x-10';
  const inputClass = cn(settingsInputClass, 'font-mono');
  const rowClass = 'flex items-center gap-4 px-4 py-3.5';
  const rowTitleClass = 'block text-sm text-foreground font-medium';
  const rowDescClass = 'mt-0.5 block text-[13px] text-muted-foreground';
  const stepButtonClass =
    'grid size-[34px] place-items-center text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:text-muted-foreground';

  const providers: { value: AiProvider; label: string }[] = [
    { value: 'anthropic', label: PROVIDER_LABEL.anthropic },
    { value: 'openai', label: PROVIDER_LABEL.openai },
    { value: 'openai_compatible', label: t('providerOpenAiCompatible') },
  ];

  return (
    <div className="px-4 sm:px-6 lg:px-8">
      <div className="max-w-[1040px]">
        {/* 1. Provider and key */}
        <SettingsBlock
          title={t('blockProvider')}
          description={t('blockProviderDesc')}
          className={blockClass}
        >
          <div className="space-y-4">
            <SettingsField label={t('provider')}>
              <div
                role="radiogroup"
                aria-label={t('provider')}
                className="inline-flex max-w-full overflow-x-auto rounded-[8px] bg-muted p-0.5"
              >
                {providers.map((p) => {
                  const on = p.value === provider;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={disabled}
                      onClick={() => {
                        if (on) return;
                        handleProviderChange(p.value);
                        setTestResult(null);
                      }}
                      className={cn(
                        'h-8 rounded-[6px] px-3 text-sm whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                        on
                          ? 'bg-card text-foreground shadow-[0_0_0_1px_var(--color-border)]'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </SettingsField>

            {provider === 'openai_compatible' && (
              <SettingsField
                label={t('baseUrl')}
                htmlFor="ai-base-url"
                hint={t('baseUrlShortHint')}
              >
                <Input
                  id="ai-base-url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  disabled={disabled}
                  autoComplete="off"
                  className={inputClass}
                />
              </SettingsField>
            )}

            <SettingsField label={t('model')} htmlFor="ai-model">
              <Input
                id="ai-model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={AI_PROVIDER_DEFAULT_MODEL[provider]}
                disabled={disabled}
                className={inputClass}
              />
            </SettingsField>

            <SettingsField label={t('apiKey')} htmlFor="ai-key">
              <div className="flex gap-2">
                <div
                  className={cn(
                    'flex h-9 min-w-0 flex-1 overflow-hidden rounded-[8px] border border-border bg-card transition-colors focus-within:border-muted-foreground',
                    disabled && 'opacity-50',
                  )}
                >
                  <input
                    id="ai-key"
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      setKeyEdited(true);
                    }}
                    onFocus={() => {
                      if (!keyEdited && hasStoredKey) {
                        setApiKey('');
                        setKeyEdited(true);
                      }
                    }}
                    placeholder={KEY_PLACEHOLDER[provider]}
                    disabled={disabled}
                    autoComplete="off"
                    className="h-full w-full min-w-0 bg-transparent px-3 font-mono text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? t('hideKey') : t('showKey')}
                    className="grid w-9 flex-none place-items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showKey ? (
                      <EyeOff className="size-4" strokeWidth={1.5} />
                    ) : (
                      <Eye className="size-4" strokeWidth={1.5} />
                    )}
                  </button>
                </div>
                <Button
                  variant="ghost"
                  onClick={handleTest}
                  disabled={disabled || testing}
                  className={cn(settingsGhostButtonClass, 'gap-2 font-normal')}
                >
                  {testing ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <KeyRound className="size-4" strokeWidth={1.5} />
                  )}
                  {t('testKey')}
                </Button>
              </div>
              {testResult && (
                <div
                  role="status"
                  className={cn(
                    'mt-2 flex items-center gap-2 text-[13px]',
                    testResult.ok ? 'text-status-good' : 'text-destructive',
                  )}
                >
                  {testResult.ok ? (
                    <Check className="size-4 flex-none" strokeWidth={1.5} />
                  ) : (
                    <X className="size-4 flex-none" strokeWidth={1.5} />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}
            </SettingsField>
          </div>
        </SettingsBlock>

        {/* 2. Knowledge search */}
        <SettingsBlock
          title={t('blockSearch')}
          description={t('blockSearchDesc')}
          className={blockClass}
        >
          <SettingsField
            label={t('embeddingsLabel')}
            optionalLabel={t('optional')}
            htmlFor="ai-embeddings-key"
            hint={t('embeddingsShortHint')}
          >
            <Input
              id="ai-embeddings-key"
              type="password"
              value={embeddingsKey}
              onChange={(e) => {
                setEmbeddingsKey(e.target.value);
                setEmbeddingsKeyEdited(true);
              }}
              onFocus={() => {
                if (!embeddingsKeyEdited && hasStoredEmbeddingsKey) {
                  setEmbeddingsKey('');
                  setEmbeddingsKeyEdited(true);
                }
              }}
              placeholder="sk-... (OpenAI)"
              disabled={disabled}
              autoComplete="off"
              className={inputClass}
            />
          </SettingsField>
        </SettingsBlock>

        {/* 3. Instructions */}
        <SettingsBlock
          title={t('blockInstructions')}
          description={t('blockInstructionsDesc')}
          className={blockClass}
        >
          <div className="max-w-[640px]">
            <label
              htmlFor="ai-prompt"
              className="mb-1.5 block text-[13px] text-muted-foreground"
            >
              {t('businessContextShort')}
            </label>
            <Textarea
              id="ai-prompt"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder={t('promptPlaceholder')}
              rows={6}
              disabled={disabled}
              className="min-h-[120px] resize-y rounded-[8px] border-border bg-card px-3 py-2.5 text-sm leading-5 text-foreground placeholder:text-muted-foreground dark:bg-card"
            />
          </div>
        </SettingsBlock>

        {/* 4. Switches */}
        <SettingsBlock
          title={t('blockSwitches')}
          description={t('blockSwitchesDesc')}
          className={cn(blockClass, !configured && 'border-b-0')}
        >
          <div className="max-w-[640px] divide-y divide-border rounded-[12px] border border-border">
            <div className={rowClass}>
              <div className="min-w-0 flex-1">
                <span className={rowTitleClass}>{t('draftsTitle')}</span>
                <span className={rowDescClass}>{t('draftsDesc')}</span>
              </div>
              <Switch
                checked={isActive}
                onCheckedChange={setIsActive}
                disabled={disabled}
                aria-label={t('draftsTitle')}
              />
            </div>
            <div className={rowClass}>
              <div className="min-w-0 flex-1">
                <span className={rowTitleClass}>{t('autoReplyTitle')}</span>
                <span className={rowDescClass}>{t('autoReplyShortDesc')}</span>
              </div>
              <Switch
                checked={autoReplyEnabled}
                onCheckedChange={setAutoReplyEnabled}
                disabled={disabled || !isActive}
                aria-label={t('autoReplyTitle')}
              />
            </div>
            <div className={rowClass}>
              <div className="min-w-0 flex-1">
                <span className={rowTitleClass}>{t('repliesTitle')}</span>
                <span className={rowDescClass}>{t('repliesDesc')}</span>
              </div>
              <div
                role="group"
                aria-label={t('repliesTitle')}
                className="flex h-9 flex-none items-center rounded-[8px] border border-border"
              >
                <button
                  type="button"
                  aria-label={t('fewer')}
                  disabled={stepperDisabled || maxPerConversation <= 1}
                  onClick={() =>
                    setMaxPerConversation((n) => Math.min(20, Math.max(1, n - 1)))
                  }
                  className={stepButtonClass}
                >
                  −
                </button>
                <span
                  aria-live="polite"
                  className={cn(
                    'w-8 text-center font-mono text-sm tabular-nums text-foreground',
                    stepperDisabled && 'opacity-45',
                  )}
                >
                  {maxPerConversation}
                </span>
                <button
                  type="button"
                  aria-label={t('more')}
                  disabled={stepperDisabled || maxPerConversation >= 20}
                  onClick={() =>
                    setMaxPerConversation((n) => Math.min(20, Math.max(1, n + 1)))
                  }
                  className={stepButtonClass}
                >
                  +
                </button>
              </div>
            </div>
            <div className={rowClass}>
              <div className="min-w-0 flex-1">
                <span className={rowTitleClass}>{t('handoffTitle')}</span>
                <span className={rowDescClass}>{t('handoffShortDesc')}</span>
              </div>
              <Select
                value={handoffAgentId || HANDOFF_QUEUE}
                onValueChange={(v) =>
                  setHandoffAgentId(!v || v === HANDOFF_QUEUE ? '' : v)
                }
                disabled={disabled || !autoReplyEnabled}
              >
                <SelectTrigger
                  id="ai-handoff"
                  aria-label={t('handoffTitle')}
                  className="w-auto max-w-[190px] flex-none rounded-[8px] border-border bg-card px-3 text-sm text-foreground data-[size=default]:h-9 dark:bg-card"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={HANDOFF_QUEUE}>{t('queueShort')}</SelectItem>
                  {members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>
                      {memberLabel(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </SettingsBlock>

        {/* 5. Remove agent */}
        {configured && (
          <SettingsBlock
            title={t('removeBlock')}
            className={cn(blockClass, 'border-b-0')}
          >
            <div className="flex max-w-[640px] flex-wrap items-center gap-x-4 gap-y-3 rounded-[12px] border border-destructive/30 px-4 py-3.5">
              <div className="min-w-[200px] flex-1">
                <span className="block text-sm font-medium text-foreground">
                  {t('removeRowTitle')}
                </span>
                <span className={rowDescClass}>{t('removeRowDesc')}</span>
              </div>
              <Button
                variant="ghost"
                onClick={() => setConfirmRemoveOpen(true)}
                disabled={!canEdit || removing}
                className={cn(destructiveButtonClass, 'gap-2')}
              >
                {removing && (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                )}
                {t('remove')}
              </Button>
            </div>
          </SettingsBlock>
        )}

        <SettingsSaveBar note={t('adminOnlyShort')}>
          <div className="flex gap-3 max-md:basis-full">
            <Button
              variant="ghost"
              onClick={() => {
                setTestResult(null);
                void fetchConfig();
              }}
              disabled={saving}
              className={cn(settingsGhostButtonClass, 'font-normal max-md:flex-1')}
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={handleSave}
              disabled={disabled}
              className={cn(
                settingsPrimaryButtonClass,
                'gap-2 font-normal max-md:flex-1',
              )}
            >
              {saving && <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />}
              {t('saveChanges')}
            </Button>
          </div>
        </SettingsSaveBar>
      </div>

      <AlertDialog open={confirmRemoveOpen} onOpenChange={setConfirmRemoveOpen}>
        <AlertDialogContent className="w-[min(420px,calc(100%-32px))] gap-0 rounded-[14px] border border-border bg-card p-6 text-foreground shadow-lg ring-0 data-[size=default]:max-w-none data-[size=default]:sm:max-w-none">
          <AlertDialogTitle className="text-base leading-[22px] font-medium">
            {t('removeConfirmTitle')}
          </AlertDialogTitle>
          <AlertDialogDescription className="mt-1.5 mb-5 text-sm text-muted-foreground">
            {t('removeConfirmDesc')}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setConfirmRemoveOpen(false)}
              className={cn(settingsGhostButtonClass, 'font-normal')}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmRemoveOpen(false);
                void handleRemove();
              }}
              className={destructiveButtonClass}
            >
              {t('remove')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

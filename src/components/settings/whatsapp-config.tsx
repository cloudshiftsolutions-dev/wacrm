'use client';

import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  Eye,
  EyeOff,
  Copy,
  Check,
  XCircle,
  Loader2,
  ExternalLink,
  Zap,
  AlertTriangle,
  RotateCcw,
  Phone,
  KeyRound,
  Link2,
  FileText,
  Pencil,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { SettingsPanelHead } from './settings-panel-head';
import {
  SettingsPanel,
  SettingsTabs,
  SettingsBlock,
  SettingsField,
  SettingsSaveBar,
  useSettingsView,
  settingsInputClass,
  settingsPrimaryButtonClass,
  settingsGhostButtonClass,
} from './settings-layout';
import { SettingsChip } from './settings-chip';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import type { WhatsAppConfig as WhatsAppConfigType } from '@/types';
import { isWaAkgPhoneNumberId, waAkgSessionId } from '@/lib/whatsapp/wa-akg-id';

const MASKED_TOKEN = '••••••••••••••••';

type ConnectionStatus = 'connected' | 'disconnected' | 'unknown';
type ResetReason = 'token_corrupted' | 'meta_api_error' | null;

// Meta ids are decimal digit strings — mirrors the server-side check in
// POST /api/whatsapp/config so the obvious paste mistakes get a named
// field before a round-trip.
const META_ID_RE = /^\d+$/;

// `meta` object the config route attaches to every failed Meta call
// (issue #505): what a user quotes to Meta support.
type MetaErrorMeta = {
  code: number | null;
  subcode: number | null;
  fbtrace_id: string | null;
  step: string;
  field?: string | null;
  message?: string | null;
};
type MetaFailure = { message: string; meta: MetaErrorMeta | null };
type WabaSubscription = {
  checked: boolean;
  subscribed: boolean | null;
  app_id_match: boolean | null;
  error?: string;
};

const WA_VIEWS = ['connection', 'api', 'webhook', 'media'] as const;
type WaView = (typeof WA_VIEWS)[number];

type Tone = 'good' | 'warn' | 'bad' | 'muted';
const TONE_DOT: Record<Tone, string> = {
  good: 'bg-status-good',
  warn: 'bg-status-warning',
  bad: 'bg-status-critical',
  muted: 'bg-muted-foreground',
};

function Dot({ tone }: { tone: Tone }) {
  return (
    <span aria-hidden className={cn('inline-block size-1.5 shrink-0 rounded-full', TONE_DOT[tone])} />
  );
}

function formatSince(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function sentenceStart(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** Copy icon that sits inside a mono input, flips to a tick briefly. */
function CopyIconButton({
  value,
  label,
  onCopy,
}: {
  value: string;
  label: string;
  /** Replaces the default clipboard write (e.g. to add a toast). */
  onCopy?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!value}
      onClick={() => {
        if (!value) return;
        if (onCopy) onCopy();
        else navigator.clipboard.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
      className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
    >
      {copied ? (
        <Check className="size-4 text-status-good" strokeWidth={1.5} />
      ) : (
        <Copy className="size-4" strokeWidth={1.5} />
      )}
    </button>
  );
}

/** Bordered status card: icon tile, title + sub line, chip, actions. */
function StatusCard({
  icon: Icon,
  title,
  sub,
  chip,
  actions,
}: {
  icon: LucideIcon;
  title: ReactNode;
  sub?: ReactNode;
  chip?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-[12px] border border-border bg-card p-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-muted text-muted-foreground">
        <Icon className="size-4" strokeWidth={1.5} />
      </span>
      <div className="min-w-0 flex-1 sm:flex-none">
        <div className="truncate font-medium text-foreground">{title}</div>
        {sub ? <div className="truncate text-[13px] text-muted-foreground">{sub}</div> : null}
      </div>
      {chip}
      {actions ? <div className="flex items-center gap-2 sm:ml-auto">{actions}</div> : null}
    </div>
  );
}

const monoInputClass = cn(settingsInputClass, 'font-mono text-[13px]');
const cardGhostButtonClass = cn(settingsGhostButtonClass, 'h-8 gap-1.5');

export function WhatsAppConfig() {
  const t = useTranslations('Settings.whatsapp');
  const ts = useTranslations('Settings');
  const [view, setView] = useSettingsView(WA_VIEWS);
  const tokenInputRef = useRef<HTMLInputElement>(null);
  const supabase = createClient();
  // After multi-user, whatsapp_config is one-row-per-account, not
  // one-row-per-user. We pull `accountId` straight off the auth
  // context and key every read off it — so a teammate who just
  // joined an account sees the inviter's saved config without
  // having to re-enter anything.
  const {
    user,
    accountId,
    loading: authLoading,
    profileLoading,
    canEditSettings,
  } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [config, setConfig] = useState<WhatsAppConfigType | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('unknown');
  const [resetReason, setResetReason] = useState<ResetReason>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  // Structured details of the last failed Meta call (health check or
  // save) — rendered as small muted text under the actionable message.
  const [statusMeta, setStatusMeta] = useState<MetaErrorMeta | null>(null);
  const [saveFailure, setSaveFailure] = useState<MetaFailure | null>(null);
  const [wabaSubscription, setWabaSubscription] = useState<WabaSubscription | null>(null);
  // Guards against re-hydrating the form when the load effect below
  // re-runs for reasons unrelated to actually switching accounts —
  // e.g. Supabase's onAuthStateChange fires a token refresh (new
  // `user` object, profileLoading flips true/false) when the browser
  // tab regains focus. Without this, that churn calls fetchConfig()
  // again and overwrites whatever the user typed but hadn't saved yet.
  const loadedAccountIdRef = useRef<string | null>(null);

  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [pin, setPin] = useState('');
  const [tokenEdited, setTokenEdited] = useState(false);
  const [verifyEdited, setVerifyEdited] = useState(false);

  // Inbound-media mirror (issue #466). Unlike everything else on this
  // page it is NOT part of handleSave: that path insists on re-entering
  // the access token so it can re-verify with Meta, which is a silly
  // toll to pay for flipping a boolean. The switch writes straight to
  // the row instead — RLS (migration 017) restricts whatsapp_config
  // UPDATE to admins, hence the canEditSettings gate below; without it
  // a viewer's toggle would match zero rows and appear to work.
  // Accounts on the WA-AKG gateway have no Meta credentials to edit; the
  // Meta form is only shown once the admin chooses to switch back.
  const [showMetaForm, setShowMetaForm] = useState(false);
  const onGateway = isWaAkgPhoneNumberId(config?.phone_number_id);

  const [mirrorMedia, setMirrorMedia] = useState(true);
  const [savingMirror, setSavingMirror] = useState(false);

  // True once /register has succeeded on Meta's side (timestamp set
  // in the row). When false, the saved config is metadata-only and
  // Meta will silently drop every inbound event — that's the
  // multi-number bug that prompted this work.
  const isRegistered = Boolean(config?.registered_at);
  const lastRegistrationError = config?.last_registration_error ?? null;

  const [verifyingRegistration, setVerifyingRegistration] = useState(false);
  type RegistrationProbe = {
    live: boolean;
    checks: Record<string, boolean | null>;
    errors?: string[];
    last_registration_error?: string | null;
    registered_at?: string | null;
    subscribed_apps_at?: string | null;
  };
  const [registrationProbe, setRegistrationProbe] =
    useState<RegistrationProbe | null>(null);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook`
      : '';

  const fetchConfig = useCallback(async (acctId: string) => {
    setLoading(true);
    try {
      // Load form values from Supabase (shows what's in DB).
      // Switched from `user_id` (which would only match the row's
      // original author) to `account_id` so every member of the
      // account sees the same saved configuration. UNIQUE(account_id)
      // on the table guarantees the .maybeSingle() return type
      // remains accurate.
      const { data, error } = await supabase
        .from('whatsapp_config')
        .select('*')
        .eq('account_id', acctId)
        .maybeSingle();

      if (error) {
        console.error('Failed to load config row:', error);
      }

      if (data) {
        setConfig(data);
        setPhoneNumberId(data.phone_number_id || '');
        setWabaId(data.waba_id || '');
        setAccessToken(MASKED_TOKEN);
        // Same treatment as the access token: the row carries the encrypted
        // value, which is enough to know one exists. Show a mask instead of
        // an empty box so nobody concludes the token was never saved.
        setVerifyToken(data.verify_token ? MASKED_TOKEN : '');
        setVerifyEdited(false);
        setPin('');
        setTokenEdited(false);
        // Undefined on a row read before migration 039 — treat that as
        // on, matching the webhook's own default.
        setMirrorMedia(data.mirror_inbound_media !== false);
      } else {
        setConfig(null);
        setPhoneNumberId('');
        setWabaId('');
        setAccessToken('');
        setVerifyToken('');
        setPin('');
        setTokenEdited(false);
        setVerifyEdited(false);
        setMirrorMedia(true);
      }
      // Clear any stale probe result when reloading the row.
      setRegistrationProbe(null);

      // Then verify health via the API (decrypts token + pings Meta)
      if (data) {
        try {
          const res = await fetch('/api/whatsapp/config', { method: 'GET' });
          const payload = await res.json();

          if (payload.connected) {
            setConnectionStatus('connected');
            setResetReason(null);
            setStatusMessage('');
            setStatusMeta(null);
            setWabaSubscription(payload.waba_subscription ?? null);
          } else {
            setConnectionStatus('disconnected');
            setResetReason(payload.needs_reset ? 'token_corrupted' : payload.reason === 'meta_api_error' ? 'meta_api_error' : null);
            setStatusMessage(payload.message || '');
            setStatusMeta(payload.meta ?? null);
            setWabaSubscription(null);
          }
        } catch (err) {
          console.error('Health check failed:', err);
          setConnectionStatus('disconnected');
        }
      } else {
        setConnectionStatus('disconnected');
        setResetReason(null);
        setStatusMessage('');
        setStatusMeta(null);
        setWabaSubscription(null);
      }
    } catch (err) {
      console.error('fetchConfig error:', err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    // Need both the auth session (`!authLoading`) AND the profile
    // (`!profileLoading`, which carries `accountId`). Without the
    // second guard, the effect would fire with `accountId === null`
    // for the first render window and bail without ever retrying
    // once the profile arrives.
    if (authLoading || profileLoading) return;
    if (!user || !accountId) {
      loadedAccountIdRef.current = null;
      setLoading(false);
      return;
    }
    if (loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    fetchConfig(accountId);
  }, [authLoading, profileLoading, user?.id, accountId, fetchConfig]);

  async function handleToggleMirrorMedia(next: boolean) {
    if (!config || !accountId || savingMirror) return;
    // Optimistic — the switch should feel instant; a failure rolls it
    // back rather than leaving the UI ahead of the row.
    const previous = mirrorMedia;
    setMirrorMedia(next);
    setSavingMirror(true);
    try {
      const { error } = await supabase
        .from('whatsapp_config')
        .update({ mirror_inbound_media: next })
        .eq('account_id', accountId);
      if (error) throw new Error(error.message);
      setConfig({ ...config, mirror_inbound_media: next });
    } catch (error) {
      console.error('Failed to update media retention setting:', error);
      setMirrorMedia(previous);
      toast.error(t('mirrorInboundSaveFailed'));
    } finally {
      setSavingMirror(false);
    }
  }

  async function handleSave() {
    if (!phoneNumberId.trim()) {
      toast.error(t('phoneNumberIdRequired'));
      return;
    }
    if (!META_ID_RE.test(phoneNumberId.trim())) {
      toast.error(t('phoneNumberIdNotNumeric'));
      return;
    }
    if (wabaId.trim() && !META_ID_RE.test(wabaId.trim())) {
      toast.error(t('wabaIdNotNumeric'));
      return;
    }
    if (!config && (!accessToken.trim() || !tokenEdited)) {
      toast.error(t('accessTokenRequired'));
      return;
    }

    try {
      setSaving(true);

      // Always POST through the API — it verifies with Meta and encrypts
      // the access_token server-side with ENCRYPTION_KEY. Skipping this
      // and writing direct to Supabase stores the token in plaintext,
      // which then fails decryption on every subsequent health check.
      const payload: Record<string, unknown> = {
        phone_number_id: phoneNumberId.trim(),
        waba_id: wabaId.trim() || null,
        // Only sent when the user actually typed one. Left out otherwise
        // (undefined is dropped from the JSON body) so the server keeps the
        // stored token instead of nulling it — see resolveVerifyTokenForSave.
        ...(verifyEdited &&
        verifyToken.trim() &&
        verifyToken.trim() !== MASKED_TOKEN
          ? { verify_token: verifyToken.trim() }
          : {}),
        // Optional — only sent when the user filled it in. The server
        // requires it on first save or when changing numbers; for a
        // simple token rotation, leaving it blank skips re-register.
        pin: pin.trim() || null,
      };

      if (tokenEdited && accessToken !== MASKED_TOKEN && accessToken.trim()) {
        payload.access_token = accessToken.trim();
      } else if (config) {
        // Existing config — reuse stored encrypted token by decrypting on the
        // server. But our POST handler requires an access_token to verify
        // with Meta. If the user didn't change the token, we need to signal
        // that. Simplest: require token re-entry if they're updating.
        toast.error(t('reenterAccessToken'));
        setSaving(false);
        return;
      }

      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        // The route names the failing step and which field to check
        // (issue #505). Keep the details on screen — a toast is too
        // short-lived to copy a trace id out of.
        setSaveFailure({
          message: data.error || t('saveFailed'),
          meta: data.meta ?? null,
        });
        toast.error(data.error || t('saveFailed'), { duration: 10000 });
        setSaving(false);
        return;
      }
      setSaveFailure(null);

      // The route now returns a structured outcome:
      //   * registered=true   → number is live, events will flow
      //   * registered=false  → credentials saved but /register
      //                         failed; UI shows the specific error
      //                         and a retry path. registration_error
      //                         is human-readable from Meta.
      if (data.registered === false && data.registration_error) {
        setSaveFailure({
          message: t('savedButRegistrationFailed', { error: data.registration_error }),
          meta: data.meta ?? null,
        });
        toast.error(
          t('savedButRegistrationFailed', { error: data.registration_error }),
          { duration: 12000 },
        );
      } else if (data.registration_skipped) {
        // Credentials saved + verified, but /register was skipped
        // because no PIN was supplied (e.g. a Meta test number).
        // Don't claim the number is "Live" — point at the
        // Registration status banner instead.
        toast.success(
          t('savedRegistrationSkipped'),
          { duration: 10000 },
        );
        setPin('');
      } else {
        toast.success(
          data.phone_info?.verified_name
            ? t('liveWithName', { name: data.phone_info.verified_name })
            : t('connectedGeneric'),
        );
        // Clear the PIN so subsequent saves don't accidentally
        // re-register (which would void the active subscription if
        // the PIN became stale).
        setPin('');
      }

      if (accountId) await fetchConfig(accountId);
    } catch (err) {
      console.error('Save error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    try {
      setTesting(true);
      const res = await fetch('/api/whatsapp/config', { method: 'GET' });
      const payload = await res.json();

      if (payload.connected) {
        setConnectionStatus('connected');
        setResetReason(null);
        setStatusMessage('');
        setStatusMeta(null);
        setWabaSubscription(payload.waba_subscription ?? null);
        toast.success(
          payload.phone_info?.verified_name
            ? t('connectedTo', { name: payload.phone_info.verified_name })
            : t('apiConnectionOk')
        );
      } else {
        setConnectionStatus('disconnected');
        setResetReason(payload.needs_reset ? 'token_corrupted' : payload.reason === 'meta_api_error' ? 'meta_api_error' : null);
        setStatusMessage(payload.message || '');
        setStatusMeta(payload.meta ?? null);
        setWabaSubscription(null);
        toast.error(payload.message || t('apiConnectionFailed'), { duration: 10000 });
      }
    } catch (err) {
      console.error('Test connection error:', err);
      setConnectionStatus('disconnected');
      toast.error(t('connectionTestFailed'));
    } finally {
      setTesting(false);
    }
  }

  async function handleVerifyRegistration() {
    setVerifyingRegistration(true);
    setRegistrationProbe(null);
    try {
      const res = await fetch('/api/whatsapp/config/verify-registration', {
        method: 'GET',
      });
      const data = (await res.json()) as RegistrationProbe;
      setRegistrationProbe(data);
      if (data.live) {
        toast.success(t('fullyWired'));
      } else {
        toast.error(
          t('notFullyRegistered'),
          { duration: 8000 },
        );
      }
      if (accountId) await fetchConfig(accountId);
    } catch (err) {
      console.error('verify-registration failed:', err);
      toast.error(t('verifyEndpointUnreachable'));
    } finally {
      setVerifyingRegistration(false);
    }
  }

  async function handleReset() {
    if (!confirm(t('resetConfirm'))) {
      return;
    }

    try {
      setResetting(true);
      const res = await fetch('/api/whatsapp/config', { method: 'DELETE' });
      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('resetFailed'));
        return;
      }

      toast.success(t('resetDone'));
      setConfig(null);
      setPhoneNumberId('');
      setWabaId('');
      setAccessToken('');
      setVerifyToken('');
      setTokenEdited(false);
      setVerifyEdited(false);
      setConnectionStatus('disconnected');
      setResetReason(null);
      setStatusMessage('');
      setStatusMeta(null);
      setSaveFailure(null);
      setWabaSubscription(null);
    } catch (err) {
      console.error('Reset error:', err);
      toast.error(t('resetFailed'));
    } finally {
      setResetting(false);
    }
  }

  function handleCopyWebhookUrl() {
    navigator.clipboard.writeText(webhookUrl);
    toast.success(t('webhookCopied'));
  }

  if (loading) {
    return (
      <SettingsPanel className="animate-in fade-in-50 duration-200">
        <SettingsPanelHead title={t('title')} description={t('description')} />
        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />
        </div>
      </SettingsPanel>
    );
  }

  const showResetBanner = resetReason === 'token_corrupted';

  // Step + code + trace id in small muted text, so a user can quote
  // them to Meta support (issue #505). The step names are wire values
  // from the route, shown verbatim.
  const renderMetaDetails = (meta: MetaErrorMeta) => (
    <div className="mt-2 space-y-0.5 text-[11px] leading-relaxed text-muted-foreground break-all">
      <p>
        {t('metaErrorStep')}: <code className="font-mono">{meta.step}</code>
        {meta.code !== null && meta.code !== undefined && (
          <>
            {' · '}
            {t('metaErrorCode')}:{' '}
            <code className="font-mono">
              {meta.code}
              {meta.subcode !== null && meta.subcode !== undefined ? `/${meta.subcode}` : ''}
            </code>
          </>
        )}
        {meta.fbtrace_id && (
          <>
            {' · '}
            {t('metaErrorTrace')}: <code className="font-mono">{meta.fbtrace_id}</code>
          </>
        )}
      </p>
      {meta.message && (
        <p>
          {t('metaErrorMessage')}: {meta.message}
        </p>
      )}
      <p>{t('metaErrorDetailsHint')}</p>
    </div>
  );

  if (onGateway && !showMetaForm && config) {
    return (
      <SettingsPanel className="animate-in fade-in-50 duration-200">
        <SettingsPanelHead title={t('title')} description={t('description')} />
        <div className="pt-2">
          <SettingsBlock title={t('gatewayTitle')} description={t.raw('gatewayDescription')}>
            <div className="flex flex-col gap-5">
              <StatusCard
                icon={Link2}
                title={
                  <span className="font-mono text-[13px]">
                    {waAkgSessionId(config.phone_number_id)}
                  </span>
                }
                sub={t('gatewaySession')}
                chip={
                  <SettingsChip variant="ok">
                    <Dot tone="good" />
                    {ts('overview.connected')}
                  </SettingsChip>
                }
                actions={
                  canEditSettings ? (
                    <Button
                      variant="ghost"
                      className={cardGhostButtonClass}
                      onClick={() => {
                        setPhoneNumberId('');
                        setWabaId('');
                        setShowMetaForm(true);
                      }}
                    >
                      {t('gatewayUseMeta')}
                    </Button>
                  ) : null
                }
              />
              {canEditSettings && (
                <p className="text-xs text-muted-foreground">{t('gatewayUseMetaHint')}</p>
              )}
            </div>
          </SettingsBlock>
        </div>
      </SettingsPanel>
    );
  }

  const connected = connectionStatus === 'connected';
  const mediaNeedsAttention = Boolean(config) && !mirrorMedia;

  const resetButton = config ? (
    <Button
      variant="ghost"
      onClick={handleReset}
      disabled={resetting}
      className={cn(
        settingsGhostButtonClass,
        'gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30',
      )}
    >
      {resetting ? (
        <>
          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          {t('resetting')}
        </>
      ) : (
        <>
          <RotateCcw className="size-4" strokeWidth={1.5} />
          {t('resetConfig')}
        </>
      )}
    </Button>
  ) : null;

  const saveBar = (
    <SettingsSaveBar
      note={config && !tokenEdited ? t('tokenHidden') : undefined}
    >
      {resetButton}
      <Button
        onClick={handleSave}
        disabled={saving}
        className={cn(settingsPrimaryButtonClass, 'gap-1.5')}
      >
        {saving ? (
          <>
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
            {t('saving')}
          </>
        ) : (
          t('saveConfig')
        )}
      </Button>
    </SettingsSaveBar>
  );

  // Rows of the Health table. Each pairs an existing signal from the
  // config row / health check with the date it last changed.
  const healthRows: { key: string; label: string; tone: Tone; status: ReactNode; since: string }[] = [
    {
      key: 'credentials',
      label: ts('views.apiCredentials'),
      tone: connected ? 'good' : 'bad',
      status: connected ? t('credentialsValid') : t('notConnected'),
      since: connected ? formatSince(config?.connected_at) : '—',
    },
    {
      key: 'registration',
      label: ts('views.connection'),
      tone: isRegistered ? 'good' : 'warn',
      status: sentenceStart(isRegistered ? t('live') : t('notLive')),
      since: formatSince(config?.registered_at),
    },
    ...(connected && wabaSubscription?.checked
      ? [
          {
            key: 'webhook',
            label: ts('views.webhook'),
            tone: (wabaSubscription.subscribed === true
              ? 'good'
              : wabaSubscription.subscribed === false
                ? 'warn'
                : 'muted') as Tone,
            status:
              wabaSubscription.subscribed === true
                ? sentenceStart(t('live'))
                : wabaSubscription.subscribed === false
                  ? sentenceStart(t('notLive'))
                  : wabaSubscription.error || '—',
            since: formatSince(config?.subscribed_apps_at),
          },
        ]
      : []),
    {
      key: 'media',
      label: ts('views.media'),
      tone: mirrorMedia ? 'good' : 'warn',
      status: t('mirrorInbound'),
      since: '—',
    },
  ];

  const stepItem = (n: number, title: string, body: ReactNode) => (
    <AccordionItem className="border-border">
      <AccordionTrigger className="text-sm text-muted-foreground hover:text-foreground hover:no-underline">
        <span className="flex items-center gap-2.5">
          <span className="grid size-5 place-items-center rounded-full bg-muted font-mono text-[11px] text-muted-foreground">
            {n}
          </span>
          {title}
        </span>
      </AccordionTrigger>
      <AccordionContent className="text-muted-foreground">
        <ol className="list-decimal list-inside space-y-1 text-[13px]">{body}</ol>
      </AccordionContent>
    </AccordionItem>
  );

  return (
    <SettingsPanel className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <SettingsTabs<WaView>
        active={view}
        onChange={setView}
        tabs={[
          { id: 'connection', label: ts('views.connection'), icon: Phone },
          { id: 'api', label: ts('views.apiCredentials'), icon: KeyRound },
          { id: 'webhook', label: ts('views.webhook'), icon: Link2 },
          {
            id: 'media',
            label: ts('views.media'),
            icon: FileText,
            count: mediaNeedsAttention ? 1 : null,
            attention: mediaNeedsAttention,
          },
        ]}
      />

      {/* Banners that matter on every tab */}
      {(onGateway || showResetBanner) && (
        <div className="space-y-3 pt-6">
          {onGateway && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border px-4 py-3 text-[13px] text-muted-foreground">
              <span>{t('gatewayUseMetaHint')}</span>
              <Button
                variant="ghost"
                className={cardGhostButtonClass}
                onClick={() => {
                  if (config) setPhoneNumberId(config.phone_number_id);
                  setWabaId(config?.waba_id ?? '');
                  setShowMetaForm(false);
                }}
              >
                {t('gatewayBack')}
              </Button>
            </div>
          )}

          {/* Corrupted-token reset banner */}
          {showResetBanner && (
            <div className="flex items-start gap-3 rounded-[12px] border border-status-warning/25 bg-warn-soft p-4">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" strokeWidth={1.5} />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground">{t('tokenCorrupted')}</p>
                {statusMessage && (
                  <p className="mt-1 text-[13px] text-muted-foreground">{statusMessage}</p>
                )}
                <Button
                  onClick={handleReset}
                  disabled={resetting}
                  className={cn(settingsPrimaryButtonClass, 'mt-3 h-8 gap-1.5')}
                >
                  {resetting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                      {t('resetting')}
                    </>
                  ) : (
                    <>
                      <RotateCcw className="size-4" strokeWidth={1.5} />
                      {t('resetConfig')}
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Connection ─────────────────────────────────────────── */}
      {view === 'connection' && (
        <div>
          <SettingsBlock
            title={t('phoneNumberId')}
            description={connected ? t('connectedDesc') : statusMessage || t('notConnectedDesc')}
          >
            <StatusCard
              icon={Phone}
              title={
                <span className="font-mono text-[13px] tabular-nums">
                  {config?.phone_number_id || '—'}
                </span>
              }
              sub={
                config?.waba_id ? (
                  <>
                    {t('wabaId')} · <span className="font-mono text-xs">{config.waba_id}</span>
                  </>
                ) : undefined
              }
              chip={
                connected ? (
                  <SettingsChip variant="ok">
                    <Dot tone="good" />
                    {ts('overview.connected')}
                  </SettingsChip>
                ) : (
                  <SettingsChip variant="muted">
                    <Dot tone="bad" />
                    {t('notConnected')}
                  </SettingsChip>
                )
              }
              actions={
                <>
                  <Button
                    variant="ghost"
                    onClick={handleTestConnection}
                    disabled={testing || !config}
                    className={cardGhostButtonClass}
                  >
                    {testing ? (
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Zap className="size-4" strokeWidth={1.5} />
                    )}
                    {testing ? t('testing') : t('testConnection')}
                  </Button>
                  {config && (
                    <Button
                      variant="ghost"
                      onClick={handleVerifyRegistration}
                      disabled={verifyingRegistration}
                      className={cardGhostButtonClass}
                    >
                      {verifyingRegistration ? (
                        <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <RefreshCw className="size-4" strokeWidth={1.5} />
                      )}
                      {t('verifyWithMeta')}
                    </Button>
                  )}
                </>
              }
            />
            {connected && wabaSubscription?.checked && (
              <p
                className={cn(
                  'mt-2 text-xs',
                  wabaSubscription.subscribed === false
                    ? 'text-status-warning'
                    : 'text-muted-foreground',
                )}
              >
                {wabaSubscription.subscribed === false
                  ? t('wabaNotSubscribed')
                  : wabaSubscription.subscribed === true
                    ? t('wabaSubscribed')
                    : wabaSubscription.error}
              </p>
            )}
            {!connected && statusMeta && renderMetaDetails(statusMeta)}
          </SettingsBlock>

          {/* Health — "is it actually live?". Credentials being valid
              is necessary but not sufficient; without a successful
              /register call the number won't receive inbound events. */}
          {config && (
            <SettingsBlock
              title={sentenceStart(t('diagnosticLastRun').replace(/[:\s]+$/, ''))}
              description={isRegistered ? t('registered') : t('notRegistered')}
            >
              <div className="max-w-[640px] overflow-hidden rounded-[12px] border border-border">
                <table className="w-full border-separate border-spacing-0 text-sm">
                  <tbody>
                    {healthRows.map((row) => (
                      <tr key={row.key} className="[&:last-child>td]:border-b-0">
                        <td className="border-b border-border/70 px-4 py-3 text-foreground">
                          {row.label}
                        </td>
                        <td className="border-b border-border/70 px-4 py-3">
                          <span className="inline-flex items-center gap-1.5 text-foreground">
                            <Dot tone={row.tone} />
                            {row.status}
                          </span>
                        </td>
                        <td className="border-b border-border/70 px-4 py-3 text-right font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                          {row.since}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="mt-2 max-w-[640px] text-xs leading-relaxed text-muted-foreground">
                {isRegistered ? (
                  <span
                    dangerouslySetInnerHTML={{
                      __html: t('subscribedSince', {
                        date: config.registered_at
                          ? new Date(config.registered_at).toLocaleString()
                          : t('unknownDate'),
                      }),
                    }}
                  />
                ) : lastRegistrationError ? (
                  <>
                    {t('lastAttemptFailed')}
                    <span className="text-destructive">&quot;{lastRegistrationError}&quot;</span>.{' '}
                    {t('retryHint')}
                  </>
                ) : (
                  <>{t('noRegistrationHint')}</>
                )}
              </p>

              {registrationProbe && (
                <div className="mt-4 max-w-[640px] overflow-hidden rounded-[12px] border border-border">
                  <div className="border-b border-border bg-muted/40 px-4 py-2.5 text-[13px] text-muted-foreground">
                    {t('diagnosticLastRun')}
                    <span
                      className={
                        registrationProbe.live ? 'text-status-good' : 'text-status-warning'
                      }
                    >
                      {registrationProbe.live ? t('live') : t('notLive')}
                    </span>
                  </div>
                  <ul className="divide-y divide-border/70">
                    {Object.entries(registrationProbe.checks).map(([k, v]) => (
                      <li key={k} className="flex items-center gap-2 px-4 py-2.5">
                        <Dot tone={v === true ? 'good' : v === false ? 'bad' : 'muted'} />
                        <code className="font-mono text-xs text-muted-foreground">{k}</code>
                      </li>
                    ))}
                  </ul>
                  {(registrationProbe.errors ?? []).length > 0 && (
                    <ul className="space-y-0.5 border-t border-border px-4 py-2.5 text-xs text-destructive">
                      {registrationProbe.errors?.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </SettingsBlock>
          )}

          {/* Setup steps */}
          <SettingsBlock title={t('setupInstructions')} description={t('setupInstructionsDesc')}>
            <div className="max-w-[640px]">
              <Accordion>
                {stepItem(
                  1,
                  t('step1'),
                  <>
                    <li dangerouslySetInnerHTML={{ __html: t('step1_1') }} />
                    <li>{t('step1_2')}</li>
                    <li>{t('step1_3')}</li>
                    <li>{t('step1_4')}</li>
                  </>,
                )}
                {stepItem(
                  2,
                  t('step2'),
                  <>
                    <li>{t('step2_1')}</li>
                    <li>{t('step2_2')}</li>
                    <li>{t('step2_3')}</li>
                  </>,
                )}
                {stepItem(
                  3,
                  t('step3'),
                  <>
                    <li>{t('step3_1')}</li>
                    <li dangerouslySetInnerHTML={{ __html: t.raw('step3_2') }} />
                    <li dangerouslySetInnerHTML={{ __html: t.raw('step3_3') }} />
                    <li dangerouslySetInnerHTML={{ __html: t.raw('step3_4') }} />
                  </>,
                )}
                {stepItem(
                  4,
                  t('step4'),
                  <>
                    <li>{t('step4_1')}</li>
                    <li>{t('step4_2')}</li>
                    <li dangerouslySetInnerHTML={{ __html: t.raw('step4_3') }} />
                    <li dangerouslySetInnerHTML={{ __html: t.raw('step4_4') }} />
                    <li>{t('step4_5')}</li>
                  </>,
                )}
              </Accordion>
              <a
                href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-1.5 text-[13px] text-primary transition-colors hover:text-primary/80"
              >
                <ExternalLink className="size-4" strokeWidth={1.5} />
                {t('metaDocs')}
              </a>
            </div>
          </SettingsBlock>
        </div>
      )}

      {/* ── API credentials ────────────────────────────────────── */}
      {view === 'api' && (
        <div>
          {/* Last save failed — why, which field, and what to quote to Meta */}
          {saveFailure && (
            <div className="mt-6 flex items-start gap-3 rounded-[12px] border border-destructive/30 bg-destructive/5 p-4">
              <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={1.5} />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground">{t('lastSaveFailed')}</p>
                <p className="mt-1 text-[13px] text-muted-foreground">{saveFailure.message}</p>
                {saveFailure.meta && renderMetaDetails(saveFailure.meta)}
              </div>
            </div>
          )}

          <SettingsBlock title={t('apiCredentialsTitle')} description={t('apiCredentialsDesc')}>
            <div className="flex flex-col gap-5">
              <SettingsField label={t('phoneNumberId')} htmlFor="wa-phone-number-id">
                <div className="relative">
                  <Input
                    id="wa-phone-number-id"
                    placeholder={t('phoneNumberIdPlaceholder')}
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    className={cn(monoInputClass, 'pr-10')}
                  />
                  <CopyIconButton value={phoneNumberId} label={ts('apiKeys.copy')} />
                </div>
              </SettingsField>

              <SettingsField label={t('wabaId')} htmlFor="wa-waba-id">
                <div className="relative">
                  <Input
                    id="wa-waba-id"
                    placeholder={t('wabaIdPlaceholder')}
                    value={wabaId}
                    onChange={(e) => setWabaId(e.target.value)}
                    className={cn(monoInputClass, 'pr-10')}
                  />
                  <CopyIconButton value={wabaId} label={ts('apiKeys.copy')} />
                </div>
              </SettingsField>

              <SettingsField
                label={t('accessToken')}
                htmlFor="wa-access-token"
                hint={config && !tokenEdited ? t('tokenHidden') : undefined}
              >
                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Input
                      ref={tokenInputRef}
                      id="wa-access-token"
                      type={showToken ? 'text' : 'password'}
                      placeholder={t('accessTokenPlaceholder')}
                      value={accessToken}
                      onChange={(e) => {
                        setAccessToken(e.target.value);
                        setTokenEdited(true);
                      }}
                      onFocus={() => {
                        if (accessToken === MASKED_TOKEN) {
                          setAccessToken('');
                          setTokenEdited(true);
                        }
                      }}
                      className={cn(
                        monoInputClass,
                        'pr-10',
                        config && !tokenEdited && 'text-muted-foreground',
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken(!showToken)}
                      className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showToken ? (
                        <EyeOff className="size-4" strokeWidth={1.5} />
                      ) : (
                        <Eye className="size-4" strokeWidth={1.5} />
                      )}
                    </button>
                  </div>
                  {config && (
                    <button
                      type="button"
                      aria-label={ts('templates.edit')}
                      title={ts('templates.edit')}
                      onClick={() => tokenInputRef.current?.focus()}
                      className="grid size-9 shrink-0 place-items-center rounded-[8px] border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="size-4" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </SettingsField>

              <SettingsField
                label={t('twoStepPin')}
                optionalLabel={ts('common.optional')}
                htmlFor="wa-pin"
                hint={<span dangerouslySetInnerHTML={{ __html: t('pinHint') }} />}
              >
                <Input
                  id="wa-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder={t('pinPlaceholder')}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className={cn(monoInputClass, 'tracking-widest')}
                />
              </SettingsField>
            </div>
          </SettingsBlock>
          {saveBar}
        </div>
      )}

      {/* ── Webhook ────────────────────────────────────────────── */}
      {view === 'webhook' && (
        <div>
          <SettingsBlock title={t('webhookTitle')} description={t('webhookDesc')}>
            <div className="flex flex-col gap-5">
              <SettingsField label={t('webhookUrl')} htmlFor="wa-webhook-url">
                <div className="relative">
                  <Input
                    id="wa-webhook-url"
                    readOnly
                    value={webhookUrl}
                    className={cn(monoInputClass, 'pr-10')}
                  />
                  <CopyIconButton
                    value={webhookUrl}
                    label={ts('apiKeys.copy')}
                    onCopy={handleCopyWebhookUrl}
                  />
                </div>
              </SettingsField>

              <SettingsField
                label={t('webhookVerifyToken')}
                htmlFor="wa-verify-token"
                hint={
                  config?.verify_token && !verifyEdited
                    ? t('webhookVerifyTokenSaved')
                    : t('webhookVerifyTokenHint')
                }
              >
                <div className="relative">
                  <Input
                    id="wa-verify-token"
                    placeholder={t('webhookVerifyTokenPlaceholder')}
                    value={verifyToken}
                    onChange={(e) => {
                      setVerifyToken(e.target.value);
                      setVerifyEdited(true);
                    }}
                    onFocus={() => {
                      if (verifyToken === MASKED_TOKEN) {
                        setVerifyToken('');
                        setVerifyEdited(true);
                      }
                    }}
                    className={cn(
                      monoInputClass,
                      'pr-10',
                      verifyToken === MASKED_TOKEN && 'text-muted-foreground',
                    )}
                  />
                  {verifyToken && verifyToken !== MASKED_TOKEN && (
                    <CopyIconButton value={verifyToken} label={ts('apiKeys.copy')} />
                  )}
                </div>
              </SettingsField>
            </div>
          </SettingsBlock>
          {/* The verify token is saved with the credentials form. */}
          {verifyEdited && saveBar}
        </div>
      )}

      {/* ── Media ──────────────────────────────────────────────── */}
      {view === 'media' && (
        <div>
          <SettingsBlock title={t('mediaTitle')} description={t('mediaDesc')}>
            {config ? (
              <div className="flex flex-col gap-2">
                <StatusCard
                  icon={FileText}
                  title={t('mirrorInbound')}
                  sub={t('mirrorInboundDesc')}
                  chip={
                    mirrorMedia ? (
                      <SettingsChip variant="ok">
                        <Dot tone="good" />
                        {sentenceStart(t('live'))}
                      </SettingsChip>
                    ) : (
                      <SettingsChip variant="warn">
                        <Dot tone="warn" />
                        {sentenceStart(t('notLive'))}
                      </SettingsChip>
                    )
                  }
                  actions={
                    <Switch
                      checked={mirrorMedia}
                      onCheckedChange={handleToggleMirrorMedia}
                      disabled={savingMirror || !canEditSettings}
                      aria-label={t('mirrorInbound')}
                    />
                  }
                />
                {!mirrorMedia && (
                  <p className="text-xs text-status-warning">{t('mirrorInboundOffWarning')}</p>
                )}
                {!canEditSettings && (
                  <p className="text-xs text-muted-foreground">{ts('common.adminOnly')}</p>
                )}
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">{t('notConnectedDesc')}</p>
            )}
          </SettingsBlock>
        </div>
      )}
    </SettingsPanel>
  );
}

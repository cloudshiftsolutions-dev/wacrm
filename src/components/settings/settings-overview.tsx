'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { CURRENCIES } from '@/lib/currency';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

import { SECTION_META, type SettingsSection } from './settings-sections';
import { StatusDot, type StatusDotTone } from './settings-chip';
import { SettingsPanelHead } from './settings-panel-head';
import {
  SettingsIconTile,
  SettingsList,
  SettingsPanel,
  settingsGhostButtonClass,
} from './settings-layout';

interface OverviewCounts {
  members: number | null;
  pendingInvites: number | null;
  templates: number | null;
  templatesPending: number | null;
  tags: number | null;
  customFields: number | null;
}

interface WhatsAppStatus {
  configured: boolean;
  connected: boolean;
}

function upperFirst(s: string): string {
  return s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s;
}

export function SettingsOverview({
  onSelect,
}: {
  onSelect: (section: SettingsSection) => void;
}) {
  const { user, profile, account, accountId, accountRole, defaultCurrency, canManageMembers } =
    useAuth();
  const { mode, theme } = useTheme();
  const t = useTranslations('Settings.overview');
  const tRoles = useTranslations('Settings.roles');
  const tSections = useTranslations('Settings.sections');
  const tAppearance = useTranslations('Settings.appearance');
  const tSettings = useTranslations('Settings');
  const tWhatsapp = useTranslations('Settings.whatsapp');

  const [counts, setCounts] = useState<OverviewCounts | null>(null);
  const [countsLoading, setCountsLoading] = useState(true);
  // WhatsApp status is tracked separately: its health check decrypts the
  // token and pings Meta, which is far slower than the cheap count
  // queries. Gating it independently keeps a slow/flaky Meta round-trip
  // from blanking the rest of the landing.
  const [whatsapp, setWhatsapp] = useState<WhatsAppStatus | null>(null);
  const [whatsappLoading, setWhatsappLoading] = useState(true);

  useEffect(() => {
    if (!user || !accountId) return;
    let cancelled = false;
    const supabase = createClient();
    const acctId = accountId;

    // Cheap counts — resolve fast, render immediately.
    (async () => {
      setCountsLoading(true);
      const [membersRes, invitesRes, templatesTotal, templatesPending, tagsRes, fieldsRes] =
        await Promise.allSettled([
          fetch('/api/account/members', { cache: 'no-store' }).then((r) => r.json()),
          canManageMembers
            ? fetch('/api/account/invitations', { cache: 'no-store' }).then((r) =>
                r.json(),
              )
            : Promise.resolve(null),
          supabase
            .from('message_templates')
            .select('id', { count: 'exact', head: true })
            .eq('account_id', acctId),
          supabase
            .from('message_templates')
            .select('id', { count: 'exact', head: true })
            .eq('account_id', acctId)
            .eq('status', 'PENDING'),
          supabase
            .from('tags')
            .select('id', { count: 'exact', head: true })
            .eq('account_id', acctId),
          supabase.from('custom_fields').select('id', { count: 'exact', head: true }),
        ]);

      if (cancelled) return;

      const members =
        membersRes.status === 'fulfilled' && Array.isArray(membersRes.value?.members)
          ? membersRes.value.members.length
          : null;
      const pendingInvites =
        invitesRes.status === 'fulfilled' &&
        invitesRes.value &&
        Array.isArray(invitesRes.value.invitations)
          ? invitesRes.value.invitations.length
          : null;

      setCounts({
        members,
        pendingInvites,
        templates:
          templatesTotal.status === 'fulfilled'
            ? templatesTotal.value.count ?? null
            : null,
        templatesPending:
          templatesPending.status === 'fulfilled'
            ? templatesPending.value.count ?? null
            : null,
        tags: tagsRes.status === 'fulfilled' ? tagsRes.value.count ?? null : null,
        customFields:
          fieldsRes.status === 'fulfilled' ? fieldsRes.value.count ?? null : null,
      });
      setCountsLoading(false);
    })();

    // WhatsApp connection status — slower, independent.
    (async () => {
      setWhatsappLoading(true);
      const [row, health] = await Promise.allSettled([
        supabase
          .from('whatsapp_config')
          .select('phone_number_id')
          .eq('account_id', acctId)
          .maybeSingle(),
        fetch('/api/whatsapp/config', { cache: 'no-store' }).then((r) => r.json()),
      ]);
      if (cancelled) return;
      setWhatsapp({
        configured: row.status === 'fulfilled' && !!row.value.data?.phone_number_id,
        connected: health.status === 'fulfilled' && !!health.value?.connected,
      });
      setWhatsappLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, accountId, canManageMembers]);

  const displayName = profile?.full_name || profile?.email || t('yourAccount');
  const initials = (() => {
    const source = (profile?.full_name || profile?.email || 'U').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    const letters =
      parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.charAt(0);
    return letters.toUpperCase();
  })();

  const currencyLabel =
    CURRENCIES.find((c) => c.code === defaultCurrency)?.label ?? defaultCurrency;
  const themeName = tAppearance(`themes.${theme}.name`);
  const modeName = tAppearance(`modes.${mode}`);

  // Account card sub line: "email · Role · Account".
  const identityLine = [
    profile?.email,
    accountRole ? tRoles(accountRole) : null,
    account?.name,
  ]
    .filter(Boolean)
    .join(' · ');

  // One row per section: a sub line describing it, and on the right
  // where it stands (dot + short status). `null` counts fall back
  // gracefully so a single failed query never blanks a row.
  const rows: {
    section: SettingsSection;
    loading: boolean;
    sub: ReactNode;
    status: { tone: StatusDotTone; label: ReactNode } | null;
  }[] = [
    {
      section: 'whatsapp',
      loading: whatsappLoading,
      sub: tWhatsapp('title'),
      status: !whatsapp?.configured
        ? { tone: 'muted', label: t('notSetup') }
        : whatsapp.connected
          ? { tone: 'ok', label: t('connected') }
          : { tone: 'warn', label: t('needsReconnecting') },
    },
    {
      section: 'templates',
      loading: countsLoading,
      sub:
        counts?.templates == null
          ? t('manageTemplates')
          : t('templatesCount', { count: counts.templates }),
      status: counts?.templatesPending
        ? { tone: 'warn', label: t('pendingReview', { count: counts.templatesPending }) }
        : null,
    },
    {
      section: 'fields',
      loading: countsLoading,
      sub: t('tagsAndFields'),
      status:
        counts?.tags == null && counts?.customFields == null
          ? null
          : {
              tone: 'muted',
              label: `${t('tagsCount', { count: counts?.tags ?? 0 })} · ${t('fieldsCount', {
                count: counts?.customFields ?? 0,
              })}`,
            },
    },
    {
      section: 'deals',
      loading: false,
      sub: currencyLabel,
      status: { tone: 'muted', label: defaultCurrency },
    },
    {
      section: 'members',
      loading: countsLoading,
      sub:
        counts?.members == null
          ? t('viewTeamMembers')
          : t('membersCount', { count: counts.members }),
      status: counts?.pendingInvites
        ? { tone: 'warn', label: t('pendingInvites', { count: counts.pendingInvites }) }
        : null,
    },
    {
      section: 'appearance',
      loading: false,
      sub: upperFirst(t('appearance', { mode: modeName, theme: themeName })),
      status: {
        tone: 'muted',
        label: upperFirst(modeName),
      },
    },
  ];

  return (
    <SettingsPanel>
      <SettingsPanelHead title={tSections('overview')} description={tSettings('pageDesc')} />

      <div className="pt-6">
        {/* Who you are in this workspace */}
        <div className="mb-6 flex items-center gap-4 rounded-[12px] border border-border bg-card p-4">
          <Avatar className="size-12 shrink-0">
            {profile?.avatar_url ? (
              <AvatarImage src={profile.avatar_url} alt={displayName} />
            ) : null}
            <AvatarFallback className="bg-muted text-base text-muted-foreground">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{displayName}</p>
            {identityLine ? (
              <p className="truncate text-[13px] text-muted-foreground">{identityLine}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onSelect('profile')}
            className={cn(
              settingsGhostButtonClass,
              'hidden h-8 shrink-0 items-center text-sm transition-colors sm:inline-flex',
            )}
          >
            {tSections('profile')}
          </button>
        </div>

        {/* Each setting with where it stands, one row each */}
        <SettingsList>
          {rows.map(({ section, loading, sub, status }) => (
            <button
              key={section}
              type="button"
              onClick={() => onSelect(section)}
              className={cn(
                'group flex w-full items-center gap-3.5 p-4 text-left transition-colors',
                'hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none',
              )}
            >
              <SettingsIconTile icon={SECTION_META[section].icon} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">
                  {tSections(section)}
                </span>
                <span className="block truncate text-[13px] text-muted-foreground">{sub}</span>
              </span>
              {loading ? (
                <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                  <Loader2 className="size-3 animate-spin" />
                  {t('loading')}
                </span>
              ) : status ? (
                <span className="hidden shrink-0 items-center gap-1.5 text-[13px] text-muted-foreground sm:flex">
                  <StatusDot tone={status.tone} />
                  {status.label}
                </span>
              ) : null}
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                strokeWidth={1.5}
              />
            </button>
          ))}
        </SettingsList>
      </div>
    </SettingsPanel>
  );
}

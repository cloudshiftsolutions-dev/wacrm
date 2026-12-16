'use client';

// ============================================================
// MembersTab — Settings → Members
//
// Three tabs (?view=):
//   1. Members     — every member of the account. Admin+ can change a
//                    teammate's role inline and remove them. Owner row
//                    is non-editable everywhere (transfer is its own
//                    separate flow, deferred to a later PR).
//   2. Invitations — admin+ only. Outstanding invite links; revocable.
//                    The plaintext URL is gone after the create dialog
//                    closes, so we surface a "revoke + new link" hint
//                    rather than pretending we can resurface it.
//   3. Roles       — read-only summary of what each role can do.
//
// Role-gating
//   The tab itself is reachable by any member, but mutation buttons
//   are wrapped in `<RequireRole min="admin">` / `useCan` so an
//   agent or viewer sees the roster read-only. The server-side
//   RPCs (set_member_role, remove_account_member) double-check
//   the role anyway.
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Link2,
  Loader2,
  Mail,
  MoreVertical,
  Shield,
  Trash2,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RequireRole } from '@/components/auth/require-role';
import { useAuth } from '@/hooks/use-auth';
import { usePresence } from '@/hooks/use-presence';
import type { AccountRole } from '@/lib/auth/roles';
import { presenceLabel, type PresenceStatus } from '@/lib/presence';
import { cn } from '@/lib/utils';
import { InviteMemberDialog } from './invite-member-dialog';
import { LeaveAccountCard } from './leave-account-card';
import { SettingsPanelHead } from './settings-panel-head';
import { SettingsChip, StatusDot, type StatusDotTone } from './settings-chip';
import {
  SettingsIconTile,
  SettingsList,
  SettingsPanel,
  SettingsTabs,
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
  useSettingsView,
  type SettingsTab,
} from './settings-layout';

interface Member {
  user_id: string;
  full_name: string;
  email: string | null;
  avatar_url: string | null;
  role: AccountRole;
  joined_at: string;
}

interface Invitation {
  id: string;
  role: 'admin' | 'agent' | 'viewer';
  label: string | null;
  created_at: string;
  expires_at: string;
}

// These roles are translated via `useTranslations("Settings.roles")` where they are used.
const EDITABLE_ROLES: { value: AccountRole }[] = [
  { value: 'admin' },
  { value: 'agent' },
  { value: 'viewer' },
];

// Read-only Roles tab order: most to least access.
const ROLE_ORDER: AccountRole[] = ['owner', 'admin', 'agent', 'viewer'];

type MembersView = 'members' | 'invitations' | 'roles';
const VIEWS_ADMIN: readonly MembersView[] = ['members', 'invitations', 'roles'];
const VIEWS_MEMBER: readonly MembersView[] = ['members', 'roles'];

const PRESENCE_TONE: Record<PresenceStatus, StatusDotTone> = {
  online: 'ok',
  away: 'warn',
  offline: 'muted',
};

function upperFirst(s: string): string {
  return s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s;
}

function lowerFirst(s: string): string {
  return s ? s.charAt(0).toLocaleLowerCase() + s.slice(1) : s;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.charAt(0);
  return letters.toUpperCase();
}

function fmtDate(iso: string): string {
  // Match the rest of the dashboard's locale-light formatting.
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function fmtExpiresIn(iso: string, t: (key: string, values?: Record<string, string | number>) => string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return t('expired');
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days >= 1) return t('expiresInDays', { days });
  const hours = Math.max(1, Math.floor(ms / (60 * 60 * 1000)));
  return t('expiresInHours', { hours });
}

export function MembersTab() {
  const t = useTranslations('Settings.members');
  const tRoles = useTranslations('Settings.roles');
  const tViews = useTranslations('Settings.views');
  const tProfile = useTranslations('Settings.profile');
  const { user, canManageMembers } = useAuth();
  const [view, setView] = useSettingsView(canManageMembers ? VIEWS_ADMIN : VIEWS_MEMBER);
  const { getPresence, getRow, now } = usePresence();

  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [removingMember, setRemovingMember] = useState<Member | null>(null);
  const [pendingMemberAction, setPendingMemberAction] = useState<string | null>(
    null,
  );

  const loadEverything = useCallback(async () => {
    try {
      const [mres, ires] = await Promise.all([
        fetch('/api/account/members', { cache: 'no-store' }),
        canManageMembers
          ? fetch('/api/account/invitations', { cache: 'no-store' })
          : Promise.resolve(null),
      ]);

      if (!mres.ok) {
        const payload = await mres.json().catch(() => ({}));
        toast.error(payload.error || t('loadFailed'));
        return;
      }
      const mdata = (await mres.json()) as { members: Member[] };
      setMembers(mdata.members);

      if (ires) {
        if (!ires.ok) {
          const payload = await ires.json().catch(() => ({}));
          toast.error(payload.error || t('loadInvitationsFailed'));
          return;
        }
        const idata = (await ires.json()) as { invitations: Invitation[] };
        setInvitations(idata.invitations);
      } else {
        setInvitations([]);
      }
    } catch (err) {
      console.error('[MembersTab] load error:', err);
      toast.error(t('networkError'));
    } finally {
      setLoading(false);
    }
  }, [canManageMembers, t]);

  useEffect(() => {
    void loadEverything();
  }, [loadEverything]);

  async function handleRoleChange(member: Member, nextRole: AccountRole) {
    if (member.role === nextRole) return;
    // Optimistic update — flip the dropdown immediately so the UI
    // feels snappy. If the server PATCH fails we revert below so
    // the dropdown doesn't lie about the persisted state.
    const previousRole = member.role;
    setPendingMemberAction(member.user_id);
    setMembers((prev) =>
      prev.map((m) =>
        m.user_id === member.user_id ? { ...m, role: nextRole } : m,
      ),
    );
    try {
      const res = await fetch(`/api/account/members/${member.user_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      if (!res.ok) {
        // Revert the optimistic flip. The toast on its own wasn't
        // enough — the dropdown was left showing the new role
        // forever, so the next interaction operated on a wrong
        // baseline (re-trying the same change would no-op via the
        // `member.role === nextRole` guard at the top).
        setMembers((prev) =>
          prev.map((m) =>
            m.user_id === member.user_id ? { ...m, role: previousRole } : m,
          ),
        );
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('updateRoleFailed'));
        return;
      }
      toast.success(t('updatedToast', { name: member.full_name || t('unnamed'), role: tRoles(nextRole) }));
    } catch (err) {
      // Same revert on network failure.
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, role: previousRole } : m,
        ),
      );
      console.error('[MembersTab] role change error:', err);
      toast.error(t('networkError'));
    } finally {
      setPendingMemberAction(null);
    }
  }

  async function handleRemove() {
    if (!removingMember) return;
    setPendingMemberAction(removingMember.user_id);
    try {
      const res = await fetch(
        `/api/account/members/${removingMember.user_id}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('removeFailed'));
        return;
      }
      toast.success(t('removedToast', { name: removingMember.full_name || t('unnamed') }));
      setMembers((prev) =>
        prev.filter((m) => m.user_id !== removingMember.user_id),
      );
      setRemovingMember(null);
    } catch (err) {
      console.error('[MembersTab] remove error:', err);
      toast.error(t('networkError'));
    } finally {
      setPendingMemberAction(null);
    }
  }

  async function handleRevoke(invite: Invitation) {
    try {
      const res = await fetch(`/api/account/invitations/${invite.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('revokeFailed'));
        return;
      }
      toast.success(t('revokedToast'));
      setInvitations((prev) => prev.filter((i) => i.id !== invite.id));
    } catch (err) {
      console.error('[MembersTab] revoke error:', err);
      toast.error(t('networkError'));
    }
  }
  const roleCounts = members.reduce<Record<AccountRole, number>>(
    (acc, m) => {
      acc[m.role] += 1;
      return acc;
    },
    { owner: 0, admin: 0, agent: 0, viewer: 0 },
  );

  const tabs: SettingsTab<MembersView>[] = [
    { id: 'members', label: tViews('members'), icon: UsersRound, count: members.length },
    ...(canManageMembers
      ? [
          {
            id: 'invitations' as const,
            label: tViews('invitations'),
            icon: Link2,
            count: invitations.length,
            attention: invitations.length > 0,
          },
        ]
      : []),
    { id: 'roles', label: tViews('roles'), icon: Shield },
  ];

  return (
    <SettingsPanel>
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
        action={
          <RequireRole min="admin">
            <Button onClick={() => setInviteOpen(true)} className={settingsPrimaryButtonClass}>
              <UserPlus className="size-4" strokeWidth={1.5} />
              {t('inviteMember')}
            </Button>
          </RequireRole>
        }
      />

      <SettingsTabs tabs={tabs} active={view} onChange={setView} />

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : view === 'members' ? (
        <div className="pt-6">
          <SettingsList>
            {members.map((member) => {
              const isSelf = member.user_id === user?.id;
              const isOwnerRow = member.role === 'owner';
              const isBusy = pendingMemberAction === member.user_id;
              const canEdit = canManageMembers && !isOwnerRow && !isSelf;
              const presence = getPresence(member.user_id);
              const presenceRow = getRow(member.user_id);
              const presenceText = presenceLabel(
                presence,
                presenceRow?.last_seen_at ?? null,
                now,
              );
              const name = member.full_name || t('unnamed');

              return (
                <div
                  key={member.user_id}
                  className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-3.5 sm:flex-nowrap"
                >
                  <Avatar className="size-8 shrink-0">
                    {member.avatar_url ? (
                      <AvatarImage src={member.avatar_url} alt={name || t('memberAlt')} />
                    ) : null}
                    <AvatarFallback className="bg-muted text-xs text-muted-foreground">
                      {initials(member.full_name || member.email || 'U')}
                    </AvatarFallback>
                  </Avatar>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {name}
                      {isSelf ? (
                        <span className="font-normal text-muted-foreground">
                          {' '}
                          · {t('you').toLocaleLowerCase()}
                        </span>
                      ) : null}
                    </p>
                    {member.email ? (
                      <p className="truncate text-[13px] text-muted-foreground">
                        {member.email}
                      </p>
                    ) : null}
                  </div>

                  <span title={presenceText} className="shrink-0">
                    <SettingsChip>
                      <StatusDot tone={PRESENCE_TONE[presence]} />
                      {upperFirst(t(presence))}
                    </SettingsChip>
                  </span>

                  {/* Inline role editor: admin+ only, never on the owner
                      row (transfer is its own flow) and never on yourself. */}
                  {canEdit ? (
                    <Select
                      value={member.role}
                      onValueChange={(v) =>
                        // Base UI Select can emit null on clear; guard it.
                        v && handleRoleChange(member, v as AccountRole)
                      }
                    >
                      <SelectTrigger
                        className="h-8 w-[120px] shrink-0 rounded-[8px] border-border bg-card text-sm text-foreground dark:bg-card"
                        disabled={isBusy}
                      >
                        <SelectValue>{tRoles(member.role)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {EDITABLE_ROLES.map((r) => (
                          <SelectItem key={r.value} value={r.value}>
                            {tRoles(r.value)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="flex h-8 w-[120px] shrink-0 items-center rounded-[8px] border border-border px-2.5 text-sm text-muted-foreground">
                      {tRoles(member.role)}
                    </span>
                  )}

                  <span className="hidden w-[120px] shrink-0 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums md:block">
                    {t('joined', { date: fmtDate(member.joined_at) })}
                  </span>

                  {canEdit ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        disabled={isBusy}
                        aria-label={t('remove')}
                        className="grid size-8 shrink-0 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 data-[popup-open]:bg-muted"
                      >
                        <MoreVertical className="size-4" strokeWidth={1.5} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-40 border-border bg-popover">
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => setRemovingMember(member)}
                        >
                          <Trash2 className="size-4" strokeWidth={1.5} />
                          {t('remove')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <span aria-hidden className="hidden size-8 shrink-0 sm:block" />
                  )}
                </div>
              );
            })}
          </SettingsList>

          <LeaveAccountCard memberCount={members.length} className="mt-6" />
        </div>
      ) : view === 'invitations' ? (
        <div className="pt-6">
          {invitations.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[12px] border border-border px-4 py-10 text-center">
              <Mail className="size-4 text-muted-foreground" strokeWidth={1.5} />
              <p className="mt-2 text-sm text-foreground">{t('noPendingTitle')}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {t.rich('noPendingDesc', {
                  bold: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
                })}
              </p>
            </div>
          ) : (
            <>
              <SettingsList>
                {invitations.map((inv) => (
                  <div key={inv.id} className="flex items-center gap-3.5 px-4 py-3.5">
                    <SettingsIconTile icon={Link2} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {inv.label || t('untitledInvite')}
                      </p>
                      <p className="truncate text-[13px] text-muted-foreground">
                        {tRoles(inv.role)} · {lowerFirst(t('created', { date: fmtDate(inv.created_at) }))}{' '}
                        · {fmtExpiresIn(inv.expires_at, t)}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => handleRevoke(inv)}
                      className={cn(settingsGhostButtonClass, 'h-8 shrink-0 font-normal')}
                    >
                      {t('revoke')}
                    </Button>
                  </div>
                ))}
              </SettingsList>
              {/* The plaintext link is gone once the create dialog closes,
                  so say so up front instead of hiding a "copy again". */}
              <p className="mt-1.5 text-xs text-muted-foreground">{t('inviteHint')}</p>
            </>
          )}
        </div>
      ) : (
        <div className="pt-6">
          <div className="max-w-[820px] overflow-hidden rounded-[12px] border border-border">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="bg-muted/40">
                  <th className="border-b border-border px-4 py-2.5 text-left text-[13px] font-normal text-muted-foreground">
                    {tProfile('role')}
                  </th>
                  <th className="border-b border-border px-4 py-2.5 text-left text-[13px] font-normal text-muted-foreground">
                    <span className="sr-only">{tRoles('ownerHint')}</span>
                  </th>
                  <th className="border-b border-border px-4 py-2.5 text-left text-[13px] font-normal text-muted-foreground">
                    {tViews('members')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {ROLE_ORDER.map((role, i) => {
                  const last = i === ROLE_ORDER.length - 1;
                  const cell = cn('px-4 py-3', !last && 'border-b border-border/70');
                  return (
                    <tr key={role}>
                      <td className={cn(cell, 'text-foreground')}>{tRoles(role)}</td>
                      <td className={cn(cell, 'text-muted-foreground')}>
                        {tRoles(`${role}Hint`)}
                      </td>
                      <td className={cn(cell, 'font-mono text-xs text-muted-foreground tabular-nums')}>
                        {roleCounts[role]}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <InviteMemberDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        onCreated={loadEverything}
      />

      <Dialog
        open={removingMember !== null}
        onOpenChange={(open) => {
          if (!open) setRemovingMember(null);
        }}
      >
        <DialogContent className="border-border bg-popover sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-medium text-popover-foreground">
              <AlertTriangle className="size-4 text-status-warning" strokeWidth={1.5} />
              {t('removeDialogTitle')}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t.rich('removeDialogDesc', {
                name: removingMember?.full_name || t('unnamed'),
                bold: (chunks: React.ReactNode) => (
                  <span className="font-medium text-foreground">{chunks}</span>
                ),
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="border-border bg-popover">
            <Button
              variant="outline"
              onClick={() => setRemovingMember(null)}
              className={settingsGhostButtonClass}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleRemove}
              disabled={!!pendingMemberAction}
              className="h-9 rounded-[8px] px-3"
            >
              {pendingMemberAction ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('removing')}
                </>
              ) : (
                t('removeBtn')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsPanel>
  );
}

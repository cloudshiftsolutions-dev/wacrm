'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Bell, CircleAlert, Loader2, Mail, Upload, User } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { mediaProxyUrl } from '@/lib/storage/media-ref';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { useTranslations } from 'next-intl';
import { SettingsPanelHead } from './settings-panel-head';
import { BrowserNotificationsCard } from './browser-notifications-card';
import {
  SettingsBlock,
  SettingsField,
  SettingsPanel,
  SettingsSaveBar,
  SettingsTabs,
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
  useSettingsView,
} from './settings-layout';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

// Rough email shape check — the real validator is Supabase Auth, which
// rejects anything malformed when we call updateUser({ email }). We
// just want to stop obvious typos before making a network call.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ProfileForm() {
  const t = useTranslations('Settings.profile');
  const tv = useTranslations('Settings.views');
  const tc = useTranslations('Settings.common');
  const tS = useTranslations('Settings');
  const [view, setView] = useSettingsView(['details', 'notifications'] as const);
  const { user, profile, refreshProfile } = useAuth();
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [pendingAvatar, setPendingAvatar] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [emailChangePending, setEmailChangePending] = useState(false);

  // Seed form state once the profile loads.
  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name ?? '');
    setEmail(profile.email ?? '');
  }, [profile]);

  // Cleanup object URLs to avoid leaks.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const currentAvatar =
    previewUrl ?? (!removeAvatar ? profile?.avatar_url ?? null : null);

  const initial = (fullName || profile?.full_name || profile?.email || 'U')
    .charAt(0)
    .toUpperCase();

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // reset so the same file can be re-picked
    if (!file) return;

    if (!ALLOWED_MIME.has(file.type)) {
      toast.error(t('unsupportedImage'), {
        description: t('unsupportedImageDesc'),
      });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error(t('imageTooLarge'), {
        description: t('imageTooLargeDesc'),
      });
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingAvatar(file);
    setPreviewUrl(URL.createObjectURL(file));
    setRemoveAvatar(false);
  };

  const onRemoveAvatar = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingAvatar(null);
    setPreviewUrl(null);
    setRemoveAvatar(true);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      toast.error(t('nameRequired'));
      return;
    }
    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      toast.error(t('invalidEmail'));
      return;
    }

    setSaving(true);
    try {
      let nextAvatarUrl: string | null = profile.avatar_url ?? null;

      // Upload a newly-staged image, if any.
      if (pendingAvatar) {
        const ext =
          pendingAvatar.name.split('.').pop()?.toLowerCase() || 'png';
        const path = `${user.id}/avatar-${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(path, pendingAvatar, {
            cacheControl: '3600',
            upsert: true,
            contentType: pendingAvatar.type,
          });
        if (uploadError) {
          throw new Error(t('uploadFailed', { message: uploadError.message }));
        }
        nextAvatarUrl = mediaProxyUrl('avatars', path);
      } else if (removeAvatar) {
        nextAvatarUrl = null;
      }

      // Persist name + avatar to profiles.
      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          full_name: trimmedName,
          avatar_url: nextAvatarUrl,
        })
        .eq('user_id', user.id);
      if (updateError) {
        throw new Error(t('saveFailed', { message: updateError.message }));
      }

      // Email change goes through Supabase Auth, which emails a
      // confirmation to both the old and new addresses. We don't
      // touch profiles.email — Supabase will push the change there
      // after the user clicks the link (handled by the handle_new_user
      // trigger pattern in production deployments).
      let emailSent = false;
      if (trimmedEmail.toLowerCase() !== profile.email.toLowerCase()) {
        const { error: emailError } = await supabase.auth.updateUser({
          email: trimmedEmail,
        });
        if (emailError) {
          // Partial success: name/avatar saved but email didn't.
          toast.success(t('profileSaved'));
          toast.error(t('emailChangeFailed', { message: emailError.message }));
          setSaving(false);
          await refreshProfile();
          return;
        }
        emailSent = true;
      }

      setEmailChangePending(emailSent);
      setPendingAvatar(null);
      setPreviewUrl(null);
      setRemoveAvatar(false);
      await refreshProfile();

      toast.success(
        emailSent
          ? t('profileSavedEmailCheck')
          : t('profileSaved'),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('unknownError');
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const dirty =
    !!profile &&
    (fullName.trim() !== (profile.full_name ?? '') ||
      email.trim().toLowerCase() !== (profile.email ?? '').toLowerCase() ||
      pendingAvatar !== null ||
      removeAvatar);

  const joined = user?.created_at
    ? new Date(user.created_at).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingAvatar(null);
    setPreviewUrl(null);
    setRemoveAvatar(false);
    setFullName(profile?.full_name ?? '');
    setEmail(profile?.email ?? '');
  };

  return (
    <SettingsPanel className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <SettingsTabs
        tabs={[
          { id: 'details', label: tv('details'), icon: User },
          { id: 'notifications', label: tv('notifications'), icon: Bell },
        ]}
        active={view}
        onChange={setView}
      />

      {view === 'details' ? (
        <form onSubmit={onSubmit}>
          <SettingsBlock title={tS('blocks.photo')} description={t('photoHint')}>
            <div className="flex flex-wrap items-center gap-4">
              <Avatar size="lg" className="size-16">
                {currentAvatar ? (
                  <AvatarImage src={currentAvatar} alt={fullName || t('avatarAlt')} />
                ) : null}
                <AvatarFallback className="bg-muted text-xl text-muted-foreground">
                  {initial}
                </AvatarFallback>
              </Avatar>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={onPickFile}
              />
              <Button
                type="button"
                variant="ghost"
                onClick={() => fileInputRef.current?.click()}
                disabled={saving}
                className={settingsGhostButtonClass}
              >
                <Upload className="size-4" strokeWidth={1.5} />
                {currentAvatar ? t('changePhoto') : t('uploadPhoto')}
              </Button>
              {currentAvatar && (
                <button
                  type="button"
                  onClick={onRemoveAvatar}
                  disabled={saving}
                  className="text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                >
                  {t('remove')}
                </button>
              )}
            </div>
          </SettingsBlock>

          <SettingsBlock title={tS('blocks.nameAndEmail')} description={tS('blocks.nameAndEmailDesc')}>
            <div className="flex flex-col gap-5">
              <SettingsField label={t('displayName')} htmlFor="profile-full-name">
                <Input
                  id="profile-full-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t('fullNamePlaceholder')}
                  maxLength={120}
                  disabled={saving}
                  required
                  className={settingsInputClass}
                />
              </SettingsField>
              <SettingsField label={t('email')} htmlFor="profile-email">
                <Input
                  id="profile-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={saving}
                  required
                  className={settingsInputClass}
                />
                {emailChangePending && (
                  <p className="mt-2 flex items-start gap-2 rounded-[8px] border border-status-warning/25 bg-warn-soft px-3 py-2 text-xs text-status-warning">
                    <Mail className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} />
                    <span>
                      {t.rich('emailChangeHint', {
                        oldEmail: profile?.email || '',
                        newEmail: email,
                        bold: (chunks: React.ReactNode) => (
                          <span className="font-medium">{chunks}</span>
                        ),
                      })}
                    </span>
                  </p>
                )}
              </SettingsField>
            </div>
          </SettingsBlock>

          <SettingsBlock title={t('accountDetails')} description={tS('blocks.readOnly')}>
            {!profile ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <CircleAlert className="size-4" strokeWidth={1.5} />
                {t('loading')}
              </p>
            ) : (
              <dl className="grid max-w-[560px] grid-cols-[160px_minmax(0,1fr)] gap-y-3 text-sm">
                <dt className="text-muted-foreground">{t('role')}</dt>
                <dd>
                  <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md border border-border px-2 text-xs text-muted-foreground capitalize">
                    <span className="size-1.5 rounded-full bg-status-good" />
                    {profile.role ?? 'user'}
                  </span>
                </dd>
                <dt className="text-muted-foreground">{t('joined')}</dt>
                <dd className="text-foreground tabular-nums">{joined}</dd>
                <dt className="text-muted-foreground">{t('userId')}</dt>
                <dd className="font-mono text-xs leading-5 break-all text-muted-foreground">
                  {user?.id ?? '—'}
                </dd>
              </dl>
            )}
          </SettingsBlock>

          <SettingsSaveBar>
            <Button
              type="button"
              variant="ghost"
              onClick={resetForm}
              disabled={saving || !dirty}
              className={settingsGhostButtonClass}
            >
              {tc('cancel')}
            </Button>
            <Button
              type="submit"
              disabled={saving || !dirty || !profile}
              className={cn(settingsPrimaryButtonClass, 'shadow-none')}
            >
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('saving')}
                </>
              ) : (
                tc('saveChanges')
              )}
            </Button>
          </SettingsSaveBar>
        </form>
      ) : (
        // Device-scoped, so it lives outside the profile form and its
        // Save button — flipping the switch applies immediately.
        <BrowserNotificationsCard />
      )}
    </SettingsPanel>
  );
}

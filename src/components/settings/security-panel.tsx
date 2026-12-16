'use client';

import { Laptop, Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { PasswordForm } from './password-form';
import { SessionsCard } from './sessions-card';
import { SettingsPanelHead } from './settings-panel-head';
import { SettingsPanel, SettingsTabs, useSettingsView } from './settings-layout';

/**
 * "Login & security" section — password change and sign-out-everywhere,
 * each on its own tab.
 */
export function SecurityPanel() {
  const t = useTranslations('Settings.security');
  const tv = useTranslations('Settings.views');
  const [view, setView] = useSettingsView(['password', 'sessions'] as const);
  return (
    <SettingsPanel className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <SettingsTabs
        tabs={[
          { id: 'password', label: tv('password'), icon: Lock },
          { id: 'sessions', label: tv('sessions'), icon: Laptop },
        ]}
        active={view}
        onChange={setView}
      />
      {view === 'password' ? <PasswordForm /> : <SessionsCard />}
    </SettingsPanel>
  );
}

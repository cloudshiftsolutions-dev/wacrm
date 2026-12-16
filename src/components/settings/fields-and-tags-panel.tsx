'use client';

import { useState } from 'react';
import { LayoutGrid, Tag as TagIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useCan } from '@/hooks/use-can';

import { CustomFieldsSettings } from './custom-fields-settings';
import {
  SettingsPanel,
  SettingsTabs,
  useSettingsView,
  type SettingsTab,
} from './settings-layout';
import { SettingsPanelHead } from './settings-panel-head';
import { TagManager } from './tag-manager';

type FieldsView = 'tags' | 'customFields';

/**
 * "Fields & tags" section: Tags | Custom fields tabs. Tags are visible
 * to everyone; the custom-fields catalogue is account-wide config, so
 * its tab only exists for users who can edit settings. `custom_fields`
 * RLS rejects non-admin writes regardless.
 */
export function FieldsAndTagsPanel() {
  const t = useTranslations('Settings.tagsAndFields');
  const tViews = useTranslations('Settings.views');
  const canEditSettings = useCan('edit-settings');
  const [tagCount, setTagCount] = useState<number | null>(null);

  const views: FieldsView[] = canEditSettings ? ['tags', 'customFields'] : ['tags'];
  const [view, setView] = useSettingsView(views);

  const tabs: SettingsTab<FieldsView>[] = [
    { id: 'tags', label: tViews('tags'), icon: TagIcon, count: tagCount },
  ];
  if (canEditSettings) {
    tabs.push({ id: 'customFields', label: tViews('customFields'), icon: LayoutGrid });
  }

  return (
    <SettingsPanel>
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <SettingsTabs tabs={tabs} active={view} onChange={setView} />
      <div className="pt-6">
        {/* TagManager stays mounted so the tab count is known up front. */}
        <div hidden={view !== 'tags'}>
          <TagManager onCountChange={setTagCount} />
        </div>
        {canEditSettings && view === 'customFields' ? <CustomFieldsSettings /> : null}
      </div>
    </SettingsPanel>
  );
}

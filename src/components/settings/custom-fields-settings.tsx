'use client';

import { useTranslations } from 'next-intl';

import { CustomFieldsPanel } from '@/components/contacts/custom-fields-manager';

/**
 * Settings → Fields & tags → Custom fields tab. Manages the
 * account-wide custom contact field catalogue (the same panel the
 * Contacts page exposes via a dialog). Writes are admin-gated by the
 * caller and enforced by `custom_fields` RLS.
 *
 * CustomFieldsPanel lives in components/contacts and is shared with the
 * Contacts dialog; it is styled to match both places.
 */
export function CustomFieldsSettings() {
  const t = useTranslations('Settings.tagsAndFields');

  return (
    <div className="max-w-[720px]">
      <CustomFieldsPanel />
      <p className="mt-3 text-xs text-muted-foreground">{t('fieldsDesc')}</p>
    </div>
  );
}

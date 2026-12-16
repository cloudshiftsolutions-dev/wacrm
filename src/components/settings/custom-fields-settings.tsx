'use client';

import { useTranslations } from 'next-intl';

import { CustomFieldsPanel } from '@/components/contacts/custom-fields-manager';
import { cn } from '@/lib/utils';

/**
 * Settings → Fields & tags → Custom fields tab. Manages the
 * account-wide custom contact field catalogue (the same panel the
 * Contacts page exposes via a dialog). Writes are admin-gated by the
 * caller and enforced by `custom_fields` RLS.
 *
 * CustomFieldsPanel lives in components/contacts and is shared with the
 * Contacts dialog, so it is not restyled here; this wrapper only nudges
 * its controls toward the settings look (radii, heights).
 */
export function CustomFieldsSettings() {
  const t = useTranslations('Settings.tagsAndFields');

  return (
    <div className="max-w-[720px]">
      <div
        className={cn(
          '[&_[data-slot=input]]:h-9 [&_[data-slot=input]]:rounded-[8px] [&_[data-slot=input]]:border-border',
          '[&_[data-slot=button]]:h-9 [&_[data-slot=button]]:rounded-[8px]',
          '[&_.rounded-md]:rounded-[12px]',
        )}
      >
        <CustomFieldsPanel />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{t('fieldsDesc')}</p>
    </div>
  );
}

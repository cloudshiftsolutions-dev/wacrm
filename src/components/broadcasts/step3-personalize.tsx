'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Contact, CustomField, MessageTemplate } from '@/types';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { extractTemplateVariables } from '@/lib/whatsapp/template-validators';
import { CONTACT_VARIABLE_FIELDS, contactVariableValue } from '@/lib/broadcast-variables';
import { isSendableMediaUrl } from '@/lib/storage/media-ref';
import { settingsInputClass } from '@/components/settings/settings-layout';
import { cn } from '@/lib/utils';

export type VariableType = 'static' | 'field' | 'custom_field';

export interface VariableMapping {
  type: VariableType;
  value: string;
}

export type VariableMappings = Record<string, VariableMapping>;

const MEDIA_HEADER_TYPES = ['image', 'video', 'document'] as const;
export type MediaHeaderType = (typeof MEDIA_HEADER_TYPES)[number];

function isMediaHeaderType(value: unknown): value is MediaHeaderType {
  return MEDIA_HEADER_TYPES.includes(value as MediaHeaderType);
}

const SAMPLE_CONTACT: Contact = {
  id: 'sample',
  user_id: '',
  account_id: '',
  name: 'John Doe',
  phone: '+1234567890',
  email: 'john@example.com',
  company: 'Acme Corp',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const placeholderKey = (placeholder: string) =>
  placeholder.replace(/^\{\{|\}\}$/g, '');

/** Positional {{1}} or named {{customer_name}} placeholders. */
export function getTemplatePlaceholders(template: MessageTemplate | null): string[] {
  if (!template) return [];
  return extractTemplateVariables(template.body_text).map((k) => `{{${k}}}`);
}

/**
 * Templates with an IMAGE/VIDEO/DOCUMENT header need a media URL at
 * send time — Meta requires the media component on every delivery and
 * rejects the broadcast without it. `null` for text-only headers.
 */
export function getMediaHeaderType(template: MessageTemplate | null): MediaHeaderType | null {
  return template && isMediaHeaderType(template.header_type)
    ? template.header_type
    : null;
}

export function getHeaderMediaError(
  template: MessageTemplate | null,
  headerMediaUrl: string,
): 'missing' | 'invalid' | null {
  if (!getMediaHeaderType(template)) return null;
  const value = headerMediaUrl.trim();
  if (!value) return 'missing';
  if (!isSendableMediaUrl(value)) return 'invalid';
  return null;
}

/**
 * A placeholder is "unmapped" if the user hasn't picked either a
 * static value or a field/custom-field source. Blocks Next until
 * every placeholder has something — otherwise the broadcast would
 * ship with empty strings and confuse recipients.
 */
export function getUnmappedPlaceholders(
  template: MessageTemplate | null,
  variables: VariableMappings,
): string[] {
  const missing: string[] = [];
  for (const placeholder of getTemplatePlaceholders(template)) {
    const mapping = variables[placeholderKey(placeholder)];
    if (!mapping || !mapping.value?.trim()) {
      missing.push(placeholder);
    }
  }
  return missing;
}

export interface PersonalizeData {
  customFields: CustomField[];
  loadingFields: boolean;
  firstContact: Contact | null;
  firstContactCustomValues: Map<string, string>;
  loadingPreview: boolean;
}

/**
 * Loads the account's custom fields + a representative contact for the
 * live preview. Lives at the wizard level because the preview panel is
 * visible on every step. Falls back to sample data if no contacts exist.
 */
export function usePersonalizeData(): PersonalizeData {
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [loadingFields, setLoadingFields] = useState(true);
  const [firstContact, setFirstContact] = useState<Contact | null>(null);
  const [firstContactCustomValues, setFirstContactCustomValues] = useState<
    Map<string, string>
  >(new Map());
  const [loadingPreview, setLoadingPreview] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const [fieldsRes, contactRes] = await Promise.all([
        supabase.from('custom_fields').select('*').order('field_name'),
        supabase
          .from('contacts')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (cancelled) return;

      setCustomFields(fieldsRes.data ?? []);
      setLoadingFields(false);

      const contact = contactRes.data ?? null;
      setFirstContact(contact);

      if (contact) {
        const { data: customVals } = await supabase
          .from('contact_custom_values')
          .select('custom_field_id, value')
          .eq('contact_id', contact.id);
        if (!cancelled) {
          const map = new Map<string, string>();
          for (const row of customVals ?? []) {
            map.set(row.custom_field_id, row.value ?? '');
          }
          setFirstContactCustomValues(map);
        }
      }
      setLoadingPreview(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    customFields,
    loadingFields,
    firstContact,
    firstContactCustomValues,
    loadingPreview,
  };
}

/**
 * The template body with placeholders substituted using the first real
 * contact where possible. Placeholders keyed by "{{N}}" or "{{name}}"
 * map to variable key "N" / "name". Each placeholder comes back as a
 * `<mark>` (filled or not) so the preview can highlight it.
 */
export function useTemplatePreview(
  template: MessageTemplate | null,
  variables: VariableMappings,
  data: PersonalizeData,
): { body: ReactNode; previewContactLabel: string | null } {
  const t = useTranslations('Broadcasts.wizard');
  const { firstContact, firstContactCustomValues } = data;

  const body = useMemo<ReactNode>(() => {
    if (!template) return null;
    const placeholders = getTemplatePlaceholders(template);
    if (placeholders.length === 0) return template.body_text;

    const contact = firstContact ?? {
      ...SAMPLE_CONTACT,
      name: t('personalize.sampleName'),
      company: t('personalize.sampleCompany'),
    };
    const customValues = firstContact
      ? firstContactCustomValues
      : new Map<string, string>();

    const replacements = new Map<string, string>();
    for (const placeholder of placeholders) {
      const mapping = variables[placeholderKey(placeholder)];
      let replacement = placeholder;

      if (mapping) {
        if (mapping.type === 'static' && mapping.value) {
          replacement = mapping.value;
        } else if (mapping.type === 'field' && mapping.value) {
          replacement = contactVariableValue(contact, mapping.value) ?? placeholder;
        } else if (mapping.type === 'custom_field' && mapping.value) {
          replacement = customValues.get(mapping.value) || placeholder;
        }
      }
      replacements.set(placeholder, replacement);
    }

    const splitter = new RegExp(
      `(${placeholders.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
      'g',
    );
    return template.body_text.split(splitter).map((part, i) => {
      const replacement = replacements.get(part);
      return replacement === undefined ? (
        part
      ) : (
        <mark key={i}>{replacement}</mark>
      );
    });
  }, [template, variables, firstContact, firstContactCustomValues, t]);

  return {
    body,
    previewContactLabel: firstContact
      ? firstContact.name || firstContact.phone
      : null,
  };
}

const boxClass = 'mb-4 rounded-[12px] border border-border p-4';
const boxTitleClass = 'mb-0.5 block text-sm font-medium text-foreground';
const boxDescClass = 'mb-3 text-[13px] text-muted-foreground';
const controlClass = cn(settingsInputClass, 'w-full min-w-0 data-[size=default]:h-9');

interface Step3Props {
  template: MessageTemplate;
  variables: VariableMappings;
  onUpdate: (variables: VariableMappings) => void;
  /** Media URL for an IMAGE/VIDEO/DOCUMENT header, when the template has one. */
  headerMediaUrl: string;
  onHeaderMediaUrlChange: (url: string) => void;
  /** From `usePersonalizeData`, owned by the wizard. */
  customFields: CustomField[];
  loadingFields: boolean;
}

export function Step3Personalize({
  template,
  variables,
  onUpdate,
  headerMediaUrl,
  onHeaderMediaUrlChange,
  customFields,
  loadingFields,
}: Step3Props) {
  const t = useTranslations('Broadcasts.wizard');

  const placeholders = useMemo(() => getTemplatePlaceholders(template), [template]);

  // The field is hidden for text-only headers.
  const mediaHeaderType = getMediaHeaderType(template);

  // Seed the field with the template's stored sample URL the first time
  // we land on a media-header template, so the common "reuse the
  // approved media" case needs no typing. Only seeds when empty to avoid
  // clobbering a URL the user already edited.
  useEffect(() => {
    if (mediaHeaderType && !headerMediaUrl && template.header_media_url) {
      onHeaderMediaUrlChange(template.header_media_url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaHeaderType, template.header_media_url]);

  const headerMediaError = useMemo(
    () => getHeaderMediaError(template, headerMediaUrl),
    [template, headerMediaUrl],
  );

  const unmappedKeys = useMemo(
    () => getUnmappedPlaceholders(template, variables),
    [template, variables],
  );

  function updateVariable(key: string, patch: Partial<VariableMapping>) {
    const current = variables[key] ?? { type: 'static' as VariableType, value: '' };
    onUpdate({
      ...variables,
      [key]: { ...current, ...patch },
    });
  }

  const typeLabels: Record<VariableType, string> = {
    static: t('personalize.typeStatic'),
    field: t('personalize.typeContact'),
    custom_field: t('personalize.typeCustom'),
  };

  // Named placeholders ({{customer_name}}) need a wider first column
  // than positional ones ({{1}}).
  const wideKeys = placeholders.some((p) => p.length > 7);

  return (
    <div>
      <h2 className="text-lg leading-[26px] font-medium text-foreground">
        {t('personalize.title')}
      </h2>
      <p className="mt-0.5 mb-5 text-sm text-muted-foreground">
        {t('personalize.subtitle')}
      </p>

      {mediaHeaderType && (
        <div className={boxClass}>
          <b className={cn(boxTitleClass, 'flex items-center gap-2')}>
            {t('personalize.headerImage')}
            <span className="inline-flex h-6 items-center rounded-[6px] border border-border px-2 font-mono text-xs font-normal text-muted-foreground">
              {mediaHeaderType}
            </span>
          </b>
          <p className={boxDescClass}>{t('personalize.headerImageDesc')}</p>
          <Input
            type="url"
            aria-label={t('personalize.imageUrl')}
            aria-invalid={headerMediaError !== null}
            value={headerMediaUrl}
            onChange={(e) => onHeaderMediaUrlChange(e.target.value)}
            placeholder={t('personalize.imageUrlPlaceholder')}
            className={cn(controlClass, 'font-mono')}
          />
          {mediaHeaderType === 'image' &&
            headerMediaError === null &&
            headerMediaUrl.trim() && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={headerMediaUrl.trim()}
                alt={t('personalize.headerPreviewAlt')}
                className="mt-3 max-h-40 rounded-[8px] border border-border object-contain"
              />
            )}
          {headerMediaError && (
            <p className="mt-1.5 text-xs text-status-warning">
              {headerMediaError === 'missing'
                ? t('personalize.mediaUrlRequired')
                : t('personalize.mediaUrlInvalid')}
            </p>
          )}
        </div>
      )}

      {placeholders.length === 0 ? (
        mediaHeaderType ? null : (
          <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              {t('personalize.nothingToFill')}
            </p>
          </div>
        )
      ) : (
        <div className={cn(boxClass, 'mb-0')}>
          <b className={boxTitleClass}>{t('personalize.placeholders')}</b>
          <p className={cn(boxDescClass, 'mb-1')}>
            {t('personalize.placeholdersCount', { count: placeholders.length })}
          </p>
          {placeholders.map((placeholder) => {
            const key = placeholderKey(placeholder);
            const mapping = variables[key] ?? { type: 'static', value: '' };
            const valueLabel =
              mapping.type === 'static'
                ? t('personalize.staticValue')
                : mapping.type === 'field'
                  ? t('personalize.contactField')
                  : t('personalize.customField');

            return (
              <div
                key={placeholder}
                className={cn(
                  'grid grid-cols-1 items-center gap-1.5 border-t border-border py-2.5 first-of-type:border-t-0 md:gap-2.5',
                  wideKeys
                    ? 'md:grid-cols-[160px_minmax(0,1fr)_minmax(0,1.3fr)]'
                    : 'md:grid-cols-[64px_minmax(0,1fr)_minmax(0,1.3fr)]',
                )}
              >
                <span
                  title={placeholder}
                  className="inline-flex h-6 w-fit max-w-full items-center rounded-[6px] bg-muted px-2 font-mono text-xs text-foreground"
                >
                  <span className="truncate">{placeholder}</span>
                </span>

                <Select
                  value={mapping.type}
                  onValueChange={(val) =>
                    updateVariable(key, {
                      type: val as VariableType,
                      value: '',
                    })
                  }
                >
                  <SelectTrigger
                    aria-label={`${placeholder} ${t('personalize.type')}`}
                    className={controlClass}
                  >
                    <SelectValue>{typeLabels[mapping.type]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="border-border bg-popover">
                    <SelectItem value="field">{typeLabels.field}</SelectItem>
                    <SelectItem value="custom_field">{typeLabels.custom_field}</SelectItem>
                    <SelectItem value="static">{typeLabels.static}</SelectItem>
                  </SelectContent>
                </Select>

                {mapping.type === 'static' ? (
                  <Input
                    aria-label={`${placeholder} ${valueLabel}`}
                    value={mapping.value}
                    onChange={(e) =>
                      updateVariable(key, { value: e.target.value })
                    }
                    placeholder={t('personalize.enterValue')}
                    className={controlClass}
                  />
                ) : mapping.type === 'field' ? (
                  <Select
                    value={mapping.value || undefined}
                    onValueChange={(val) =>
                      updateVariable(key, { value: val || '' })
                    }
                  >
                    <SelectTrigger
                      aria-label={`${placeholder} ${valueLabel}`}
                      className={controlClass}
                    >
                      {mapping.value &&
                      (CONTACT_VARIABLE_FIELDS as readonly string[]).includes(mapping.value) ? (
                        <SelectValue>
                          {t(`personalize.fieldMap.${mapping.value as (typeof CONTACT_VARIABLE_FIELDS)[number]}`)}
                        </SelectValue>
                      ) : (
                        <SelectValue placeholder={t('personalize.selectContactField')} />
                      )}
                    </SelectTrigger>
                    <SelectContent className="border-border bg-popover">
                      {CONTACT_VARIABLE_FIELDS.map((field) => (
                        <SelectItem key={field} value={field}>
                          {t(`personalize.fieldMap.${field}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Select
                    value={mapping.value || undefined}
                    onValueChange={(val) =>
                      updateVariable(key, { value: val || '' })
                    }
                  >
                    <SelectTrigger
                      aria-label={`${placeholder} ${valueLabel}`}
                      className={controlClass}
                    >
                      {mapping.value &&
                      customFields.some((f) => f.id === mapping.value) ? (
                        <SelectValue>
                          {customFields.find((f) => f.id === mapping.value)?.field_name}
                        </SelectValue>
                      ) : (
                        <SelectValue
                          placeholder={
                            loadingFields
                              ? t('personalize.loadingFields')
                              : customFields.length === 0
                                ? t('personalize.noCustomFields')
                                : t('personalize.selectCustomField')
                          }
                        />
                      )}
                    </SelectTrigger>
                    <SelectContent className="border-border bg-popover">
                      {customFields.map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.field_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            );
          })}
        </div>
      )}

      {unmappedKeys.length > 0 && (
        <div className="mt-3.5 flex gap-2.5 rounded-[10px] border border-status-warning/35 px-3 py-2.5 text-[13px] text-status-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
          <span>
            {t.rich('personalize.unmappedWarning', {
              keys: unmappedKeys.join(', '),
              mono: (chunks) => <span className="font-mono">{chunks}</span>,
            })}
          </span>
        </div>
      )}
    </div>
  );
}

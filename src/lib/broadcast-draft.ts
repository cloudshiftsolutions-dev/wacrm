// What a draft broadcast remembers, and how it round-trips through the
// `broadcasts` row. A draft has no recipients: it is the wizard's state
// parked in `template_variables` and `audience_filter` until the user
// comes back to send it.

import type { AudienceConfig, CustomFieldFilter } from '@/lib/broadcast-audience';
import type { VariableMapping } from '@/hooks/use-broadcast-sending';

export interface DraftState {
  name: string;
  templateName: string;
  templateLanguage: string;
  audience: AudienceConfig;
  variables: Record<string, VariableMapping>;
  headerMediaUrl: string;
}

/** Columns written when saving a draft (insert or update). */
export function draftColumns(state: DraftState) {
  const { audience } = state;
  const headerMediaUrl = state.headerMediaUrl.trim();
  return {
    name: state.name.trim(),
    template_name: state.templateName,
    template_language: state.templateLanguage,
    template_variables: state.variables,
    audience_filter: {
      type: audience.type,
      tagIds: audience.tagIds,
      customField: audience.customField,
      excludeTagIds: audience.excludeTagIds,
      countryCode: audience.countryCode,
      // An uploaded CSV is not stored: it can be thousands of rows of
      // personal data in a JSON column. The draft remembers that a CSV
      // was chosen, and the file is picked again on resume.
      //
      // Only drafts carry this key; the send path rewrites
      // audience_filter without it.
      ...(headerMediaUrl ? { draftHeaderMediaUrl: headerMediaUrl } : {}),
    },
  };
}

const AUDIENCE_TYPES = ['all', 'tags', 'custom_field', 'csv'] as const;
const MAPPING_TYPES = ['static', 'field', 'custom_field'] as const;

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.filter((v): v is string => typeof v === 'string' && v.length > 0);
  return list.length ? list : undefined;
}

/**
 * Rebuild wizard state from a stored draft row. Everything in the row
 * is treated as untrusted JSON: unknown shapes fall back to a safe
 * default instead of reaching the wizard.
 */
export function draftFromRow(row: {
  name?: unknown;
  template_name?: unknown;
  template_language?: unknown;
  template_variables?: unknown;
  audience_filter?: unknown;
}): DraftState {
  const filter =
    row.audience_filter && typeof row.audience_filter === 'object'
      ? (row.audience_filter as Record<string, unknown>)
      : {};

  const type = (AUDIENCE_TYPES as readonly unknown[]).includes(filter.type)
    ? (filter.type as AudienceConfig['type'])
    : 'all';
  const customField =
    filter.customField && typeof filter.customField === 'object'
      ? (filter.customField as CustomFieldFilter)
      : undefined;

  const variables: Record<string, VariableMapping> = {};
  if (row.template_variables && typeof row.template_variables === 'object') {
    for (const [key, raw] of Object.entries(row.template_variables as Record<string, unknown>)) {
      const mapping = raw as { type?: unknown; value?: unknown } | null;
      if (
        mapping &&
        (MAPPING_TYPES as readonly unknown[]).includes(mapping.type) &&
        typeof mapping.value === 'string'
      ) {
        variables[key] = { type: mapping.type, value: mapping.value } as VariableMapping;
      }
    }
  }

  return {
    name: typeof row.name === 'string' ? row.name : '',
    templateName: typeof row.template_name === 'string' ? row.template_name : '',
    templateLanguage:
      typeof row.template_language === 'string' ? row.template_language : 'en_US',
    audience: {
      type,
      tagIds: stringList(filter.tagIds),
      customField,
      excludeTagIds: stringList(filter.excludeTagIds),
      countryCode: typeof filter.countryCode === 'string' ? filter.countryCode : undefined,
    },
    variables,
    headerMediaUrl:
      typeof filter.draftHeaderMediaUrl === 'string' ? filter.draftHeaderMediaUrl : '',
  };
}

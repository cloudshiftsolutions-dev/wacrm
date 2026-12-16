'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  countAudience,
  previewAudience,
  type AudiencePreviewPerson,
  type AudienceConfig,
  type AudienceType,
  type CustomFieldFilter,
  type CustomFieldOperator,
} from '@/lib/broadcast-audience';
import { parseBroadcastCsv } from '@/lib/broadcast-csv';
import { CustomField, Tag } from '@/types';
import { PhoneCountrySelect } from '@/components/contacts/phone-country-select';
import { settingsInputClass } from '@/components/settings/settings-layout';
import { toast } from 'sonner';
import {
  Users,
  Tags,
  Filter,
  Upload,
  FileText,
  Loader2,
  Check,
  X,
  Search,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { wizardCardClass, WizardCardCheck } from './step1-choose-template';

/** Names are listed for audiences up to this size; past it, only the count. */
export const PREVIEW_MAX_AUDIENCE = 2000;
/** Rows shown in the list; the rest are summed up as "and N more". */
const PREVIEW_SHOWN = 100;
/** The tag search box appears once there are more tags than this. */
const TAG_SEARCH_MIN = 12;

export interface AudienceEstimate {
  /** `null` when the count could not be worked out. */
  estimatedCount: number | null;
  /** Names of the people the broadcast will reach; `null` when not listed. */
  people: AudiencePreviewPerson[] | null;
  loadingCount: boolean;
}

/** Whether the chosen audience method has everything it needs. */
export function isAudienceValid(audience: AudienceConfig): boolean {
  return (
    audience.type === 'all' ||
    (audience.type === 'tags' && !!audience.tagIds && audience.tagIds.length > 0) ||
    (audience.type === 'custom_field' &&
      !!audience.customField?.fieldId &&
      audience.customField.value.length > 0) ||
    (audience.type === 'csv' &&
      !!audience.csvContacts &&
      audience.csvContacts.length > 0)
  );
}

/**
 * Counts the audience and, when it is small enough, loads the names.
 * Lives at the wizard level so the rail, the summary panel, this step
 * and the review step all show the same number. `refreshKey` forces a
 * recount (the wizard bumps it on the review step).
 */
export function useAudienceEstimate(
  audience: AudienceConfig,
  refreshKey: unknown = null,
): AudienceEstimate {
  const [estimatedCount, setEstimatedCount] = useState<number | null>(null);
  const [loadingCount, setLoadingCount] = useState(false);
  // Names of the people the broadcast will reach, loaded with the count.
  const [people, setPeople] = useState<AudiencePreviewPerson[] | null>(null);

  const estimateSeq = useRef(0);
  const fetchEstimatedCount = useCallback(async () => {
    const seq = ++estimateSeq.current;
    setLoadingCount(true);
    let count: number | null;
    let names: AudiencePreviewPerson[] | null = null;
    const config: AudienceConfig = {
      type: audience.type,
      tagIds: audience.tagIds,
      customField: audience.customField,
      csvContacts: audience.csvContacts,
      excludeTagIds: audience.excludeTagIds,
      countryCode: audience.countryCode,
    };
    try {
      const db = createClient();
      count = await countAudience(db, config);
      // Only list names when there is an audience; a large one is capped below.
      if (count !== null && count > 0 && count <= PREVIEW_MAX_AUDIENCE) {
        names = await previewAudience(db, config).catch(() => null);
      }
    } catch {
      count = null;
    }
    if (seq !== estimateSeq.current) return;
    setEstimatedCount(count);
    setPeople(names);
    setLoadingCount(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    audience.type,
    audience.tagIds,
    audience.customField,
    audience.csvContacts,
    audience.excludeTagIds,
    audience.countryCode,
    refreshKey,
  ]);

  useEffect(() => {
    fetchEstimatedCount();
  }, [fetchEstimatedCount]);

  return { estimatedCount, people, loadingCount };
}

const boxClass = 'mb-4 rounded-[12px] border border-border p-4';
const boxTitleClass = 'mb-0.5 block text-sm font-medium text-foreground';
const boxDescClass = 'mb-3 text-[13px] text-muted-foreground';
const nativeSelectClass = cn(
  settingsInputClass,
  'w-full min-w-0 border outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
);

interface Step2Props {
  audience: AudienceConfig;
  onUpdate: (audience: AudienceConfig) => void;
  /** From `useAudienceEstimate`, owned by the wizard. */
  estimate: AudienceEstimate;
}

export function Step2SelectAudience({ audience, onUpdate, estimate }: Step2Props) {
  const t = useTranslations('Broadcasts.wizard');
  const { estimatedCount, people, loadingCount } = estimate;

  const OPERATOR_OPTIONS = useMemo<{ value: CustomFieldOperator; label: string }[]>(() => [
    { value: 'is', label: t('selectAudience.operatorIs') },
    { value: 'is_not', label: t('selectAudience.operatorIsNot') },
    { value: 'contains', label: t('selectAudience.operatorContains') },
  ], [t]);

  const audienceOptions = useMemo<{
    type: AudienceType;
    label: string;
    description: string;
    icon: typeof Users;
  }[]>(() => [
    {
      type: 'all',
      label: t('selectAudience.method.all'),
      description: t('selectAudience.allDescLoading'),
      icon: Users,
    },
    {
      type: 'tags',
      label: t('selectAudience.method.tags'),
      description: t('selectAudience.tagDesc'),
      icon: Tags,
    },
    {
      type: 'custom_field',
      label: t('selectAudience.method.customField'),
      description: t('selectAudience.customFieldDesc'),
      icon: Filter,
    },
    {
      type: 'csv',
      label: t('selectAudience.method.csv'),
      description: t('selectAudience.csvDesc'),
      icon: Upload,
    },
  ], [t]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [loadingFields, setLoadingFields] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const [excludeSearch, setExcludeSearch] = useState('');
  // The picked file's name, shown back to the user. The parsed rows
  // themselves live on `audience.csvContacts` (owned by the wizard) so
  // they survive stepping forward and back.
  const [pickedCsvName, setPickedCsvName] = useState<string | null>(null);
  // Rows the last picked file had to leave out (bad phone numbers).
  const [pickedCsvInvalid, setPickedCsvInvalid] = useState(0);
  const [draggingCsv, setDraggingCsv] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const csvCount = audience.csvContacts?.length ?? 0;
  // Only meaningful while the rows it produced are still in play —
  // picking another audience type wipes `csvContacts`.
  const csvFileName = csvCount > 0 ? pickedCsvName : null;
  const csvInvalid = csvCount > 0 ? pickedCsvInvalid : 0;

  // Tags are used both by the primary "Filter by Tags" audience type
  // AND by the exclude-list below — so always load once on mount.
  useEffect(() => {
    async function fetchTags() {
      setLoadingTags(true);
      try {
        const supabase = createClient();
        const { data } = await supabase.from('tags').select('*').order('name');
        setTags(data ?? []);
      } finally {
        setLoadingTags(false);
      }
    }
    fetchTags();
  }, []);

  // Lazy-load custom fields only when that audience type is active.
  useEffect(() => {
    if (audience.type !== 'custom_field') return;
    async function fetchFields() {
      setLoadingFields(true);
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from('custom_fields')
          .select('*')
          .order('field_name');
        setCustomFields(data ?? []);
      } finally {
        setLoadingFields(false);
      }
    }
    fetchFields();
  }, [audience.type]);

  /** Parses a picked or dropped file. Returns false when it was refused. */
  async function loadCsvFile(selected: File): Promise<boolean> {
    const result = parseBroadcastCsv(await selected.text());

    if (!result.ok) {
      toast.error(
        result.error === 'missing_phone_column'
          ? t('selectAudience.errorCsvMissingPhone')
          : t('selectAudience.errorCsvParse'),
      );
      setPickedCsvName(null);
      setPickedCsvInvalid(0);
      onUpdate({ ...audience, csvContacts: undefined });
      return false;
    }

    // Rows without a leading `+` and country code were refused (issue
    // #586). Say so, or a spreadsheet export that stripped the `+` looks
    // like a mysteriously smaller audience.
    if (result.invalid > 0) {
      toast.warning(
        t('selectAudience.csvInvalidPhones', { count: result.invalid }),
      );
    }

    setPickedCsvName(selected.name);
    setPickedCsvInvalid(result.invalid);
    onUpdate({ ...audience, csvContacts: result.contacts });
    return true;
  }

  async function handleCsvChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const selected = input.files?.[0];
    if (!selected) return;
    const ok = await loadCsvFile(selected);
    // Clear the input so re-picking the same corrected file still
    // fires `change` (the browser suppresses it for an identical value).
    if (!ok) input.value = '';
  }

  function handleCsvDrop(e: React.DragEvent<HTMLButtonElement>) {
    e.preventDefault();
    setDraggingCsv(false);
    const dropped = e.dataTransfer.files?.[0];
    if (!dropped) return;
    // A dropped file never went through the input, so reset it: picking
    // that same file afterwards must still fire `change`.
    if (csvInputRef.current) csvInputRef.current.value = '';
    void loadCsvFile(dropped);
  }

  function toggleTag(tagId: string) {
    const current = audience.tagIds ?? [];
    const updated = current.includes(tagId)
      ? current.filter((id) => id !== tagId)
      : [...current, tagId];
    onUpdate({ ...audience, tagIds: updated });
  }

  function toggleExcludeTag(tagId: string) {
    const current = audience.excludeTagIds ?? [];
    const updated = current.includes(tagId)
      ? current.filter((id) => id !== tagId)
      : [...current, tagId];
    onUpdate({ ...audience, excludeTagIds: updated });
  }

  function updateCustomField(patch: Partial<CustomFieldFilter>) {
    const prev = audience.customField ?? {
      fieldId: '',
      operator: 'is' as CustomFieldOperator,
      value: '',
    };
    onUpdate({ ...audience, customField: { ...prev, ...patch } });
  }

  /** Toggle chips for the include and the exclude list. */
  function renderTagChips({
    selectedIds,
    onToggle,
    search,
    onSearch,
    searchPlaceholder,
    SelectedIcon,
  }: {
    selectedIds: string[] | undefined;
    onToggle: (tagId: string) => void;
    search: string;
    onSearch: (value: string) => void;
    searchPlaceholder: string;
    SelectedIcon: typeof Check;
  }) {
    if (loadingTags) {
      return (
        <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
      );
    }
    if (tags.length === 0) {
      return (
        <p className="text-xs text-muted-foreground">{t('selectAudience.noTagsFound')}</p>
      );
    }
    const query = search.trim().toLowerCase();
    const shown = query
      ? tags.filter((tag) => tag.name.toLowerCase().includes(query))
      : tags;
    return (
      <>
        {tags.length > TAG_SEARCH_MIN && (
          <div className="relative mb-3 max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.5}
            />
            <input
              type="search"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className={cn(nativeSelectClass, 'pl-9')}
            />
          </div>
        )}
        {shown.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('selectAudience.noTagsMatch')}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {shown.map((tag) => {
              const isOn = selectedIds?.includes(tag.id) ?? false;
              return (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={isOn}
                  onClick={() => onToggle(tag.id)}
                  className={cn(
                    'inline-flex h-[30px] items-center gap-1.5 rounded-[8px] border px-2.5 text-[13px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                    isOn
                      ? 'border-foreground bg-muted text-foreground'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {isOn ? (
                    <SelectedIcon className="size-4" strokeWidth={1.5} />
                  ) : (
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                  )}
                  {tag.name}
                </button>
              );
            })}
          </div>
        )}
      </>
    );
  }

  const optionalMark = (
    <span className="font-normal text-muted-foreground">
      {' · '}
      {t('selectAudience.optional')}
    </span>
  );

  // "All N contacts" is only true while nothing narrows the list.
  const allIsUnfiltered =
    !audience.countryCode && !(audience.excludeTagIds?.length);

  return (
    <div>
      <h2 className="text-lg leading-[26px] font-medium text-foreground">
        {t('selectAudience.title')}
      </h2>
      <p className="mt-0.5 mb-5 text-sm text-muted-foreground">
        {t('selectAudience.subtitle')}
      </p>

      <div className="mb-5 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        {audienceOptions.map((option: { type: AudienceType; label: string; description: string; icon: typeof Users }) => {
          const isSelected = audience.type === option.type;
          const Icon = option.icon;
          return (
            <button
              key={option.type}
              type="button"
              aria-pressed={isSelected}
              onClick={() =>
                onUpdate({
                  ...audience,
                  type: option.type,
                  // Wipe shape fields from other types to avoid stale
                  // config leaking across selections.
                  tagIds: option.type === 'tags' ? audience.tagIds : undefined,
                  customField:
                    option.type === 'custom_field'
                      ? audience.customField
                      : undefined,
                  csvContacts:
                    option.type === 'csv' ? audience.csvContacts : undefined,
                })
              }
              className={cn(wizardCardClass(isSelected), 'p-3')}
            >
              {isSelected && <WizardCardCheck />}
              <span className="grid size-8 place-items-center rounded-[8px] bg-muted text-muted-foreground">
                <Icon className="size-4" strokeWidth={1.5} />
              </span>
              <span className="text-sm font-medium text-foreground">{option.label}</span>
              <span className="line-clamp-3 text-[13px] text-muted-foreground">
                {option.description}
              </span>
            </button>
          );
        })}
      </div>

      {audience.type === 'all' && (
        <div className={boxClass}>
          <b className={boxTitleClass}>{t('selectAudience.method.all')}</b>
          <p className={cn(boxDescClass, 'mb-0')}>
            {allIsUnfiltered && !loadingCount && estimatedCount !== null
              ? t('selectAudience.allDesc', { count: estimatedCount.toLocaleString() })
              : t('selectAudience.allDescLoading')}
          </p>
        </div>
      )}

      {audience.type === 'tags' && (
        <div className={boxClass}>
          <b className={boxTitleClass}>{t('selectAudience.includeTags')}</b>
          <p className={boxDescClass}>{t('selectAudience.includeTagsDesc')}</p>
          {renderTagChips({
            selectedIds: audience.tagIds,
            onToggle: toggleTag,
            search: tagSearch,
            onSearch: setTagSearch,
            searchPlaceholder: t('selectAudience.searchTags'),
            SelectedIcon: Check,
          })}
        </div>
      )}

      {audience.type === 'custom_field' && (
        <div className={boxClass}>
          <b className={boxTitleClass}>{t('selectAudience.customFieldRule')}</b>
          <p className={boxDescClass}>{t('selectAudience.customFieldRuleDesc')}</p>
          {loadingFields ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
          ) : customFields.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('selectAudience.errorLoadFields')}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[1.2fr_1fr_1.2fr]">
              <select
                aria-label={t('selectAudience.field')}
                value={audience.customField?.fieldId ?? ''}
                onChange={(e) => updateCustomField({ fieldId: e.target.value })}
                className={nativeSelectClass}
              >
                <option value="">{t('selectAudience.selectField')}</option>
                {customFields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.field_name}
                  </option>
                ))}
              </select>
              <select
                aria-label={t('selectAudience.operator')}
                value={audience.customField?.operator ?? 'is'}
                onChange={(e) =>
                  updateCustomField({
                    operator: e.target.value as CustomFieldOperator,
                  })
                }
                className={nativeSelectClass}
              >
                {OPERATOR_OPTIONS.map((op: { value: CustomFieldOperator; label: string }) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label={t('selectAudience.value')}
                value={audience.customField?.value ?? ''}
                onChange={(e) => updateCustomField({ value: e.target.value })}
                placeholder={t('selectAudience.valuePlaceholder')}
                className={nativeSelectClass}
              />
            </div>
          )}
        </div>
      )}

      {audience.type === 'csv' && (
        <div className={boxClass}>
          <b className={boxTitleClass}>{t('selectAudience.uploadCsv')}</b>
          <p className={boxDescClass}>{t('selectAudience.csvFormatDesc')}</p>

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingCsv(true);
            }}
            onDragLeave={() => setDraggingCsv(false)}
            onDrop={handleCsvDrop}
            className={cn(
              'flex w-full flex-col items-center rounded-[12px] border border-dashed p-7 text-center text-[13px] text-muted-foreground transition-colors outline-none hover:border-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
              draggingCsv ? 'border-foreground bg-muted' : 'border-border',
            )}
          >
            {csvFileName ? (
              <FileText className="size-4" strokeWidth={1.5} />
            ) : (
              <Upload className="size-4" strokeWidth={1.5} />
            )}
            <b className="mt-2 mb-0.5 block text-sm font-medium text-foreground">
              {csvFileName ?? t('selectAudience.csvDrop')}
            </b>
            {csvCount > 0 && (
              <span>{t('selectAudience.csvContactsFound', { count: csvCount })}</span>
            )}
          </button>
          {csvInvalid > 0 && (
            <p className="mt-2 text-xs text-status-warning">
              {t('selectAudience.csvInvalidPhones', { count: csvInvalid })}
            </p>
          )}

          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvChange}
            className="hidden"
          />
        </div>
      )}

      {/* Exclude list — applies regardless of audience type */}
      <div className={boxClass}>
        <b className={boxTitleClass}>
          {t('selectAudience.excludeTagsLabel')}
          {optionalMark}
        </b>
        <p className={boxDescClass}>{t('selectAudience.excludeTagsDesc')}</p>
        {renderTagChips({
          selectedIds: audience.excludeTagIds,
          onToggle: toggleExcludeTag,
          search: excludeSearch,
          onSearch: setExcludeSearch,
          searchPlaceholder: t('selectAudience.searchExcludeTags'),
          SelectedIcon: X,
        })}
      </div>

      <div className={boxClass}>
        <b className={boxTitleClass}>
          {t('selectAudience.countryTitle')}
          {optionalMark}
        </b>
        <p className={boxDescClass}>{t('selectAudience.countryDesc')}</p>
        <PhoneCountrySelect
          value={audience.countryCode ?? null}
          onChange={(next) =>
            onUpdate({ ...audience, countryCode: next ?? undefined })
          }
          className="h-9 w-full rounded-[8px] bg-card data-[size=default]:h-9 sm:w-80 dark:bg-card"
        />
      </div>

      {/* Recipients: the count also sits in the summary panel. */}
      <div className={cn(boxClass, 'mb-0')}>
        <b className={boxTitleClass}>{t('selectAudience.recipientList')}</b>
        {loadingCount ? (
          <div className="mt-2 flex items-center gap-2">
            <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
            <span className="text-[13px] text-muted-foreground">{t('selectAudience.calculating')}</span>
          </div>
        ) : estimatedCount !== null ? (
          <>
            <p className="text-[13px] text-muted-foreground">
              <span className="font-mono tabular-nums text-foreground">
                {estimatedCount.toLocaleString()}
              </span>{' '}
              {t('selectAudience.estimatedRecipients')}
            </p>
            {people && people.length > 0 ? (
              <ul
                aria-label={t('selectAudience.recipientList')}
                className="mt-3 max-h-56 divide-y divide-border overflow-y-auto rounded-[12px] border border-border"
              >
                {people.slice(0, PREVIEW_SHOWN).map((person, i) => (
                  <li key={`${person.phone}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                    <span className="min-w-0 truncate text-foreground">
                      {person.name ?? t('selectAudience.noName')}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{person.phone}</span>
                  </li>
                ))}
                {people.length > PREVIEW_SHOWN && (
                  <li className="px-3 py-2 text-xs text-muted-foreground">
                    {t('selectAudience.andMore', { count: people.length - PREVIEW_SHOWN })}
                  </li>
                )}
              </ul>
            ) : estimatedCount > PREVIEW_MAX_AUDIENCE ? (
              <p className="mt-2 text-xs text-muted-foreground">{t('selectAudience.tooManyToList')}</p>
            ) : null}
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            {t('selectAudience.selectTypeForEstimate')}
          </p>
        )}
      </div>
    </div>
  );
}

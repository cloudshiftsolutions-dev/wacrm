'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { toast } from 'sonner';
import { MessageTemplate } from '@/types';
import { Button } from '@/components/ui/button';
import { Step1ChooseTemplate } from '@/components/broadcasts/step1-choose-template';
import {
  Step2SelectAudience,
  isAudienceValid,
  useAudienceEstimate,
} from '@/components/broadcasts/step2-select-audience';
import {
  Step3Personalize,
  getHeaderMediaError,
  getMediaHeaderType,
  getTemplatePlaceholders,
  getUnmappedPlaceholders,
  usePersonalizeData,
  useTemplatePreview,
  type VariableMappings,
} from '@/components/broadcasts/step3-personalize';
import { Step4ScheduleSend } from '@/components/broadcasts/step4-schedule-send';
import { TemplateBubble } from '@/components/broadcasts/template-bubble';
import { useBroadcastSending } from '@/hooks/use-broadcast-sending';
import type { AudienceConfig } from '@/lib/broadcast-audience';
import { draftColumns, draftFromRow } from '@/lib/broadcast-draft';
import { phoneCountryOptions } from '@/lib/contacts/phone-country';
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import { cn } from '@/lib/utils';
import { ArrowLeft, Check, Loader2, Send } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

const steps = [
  { label: 'template', key: 'template' },
  { label: 'audience', key: 'audience' },
  { label: 'personalize', key: 'personalize' },
  { label: 'send', key: 'send' },
] as const;

const chipClass =
  'inline-flex h-6 items-center gap-1.5 rounded-[6px] border border-border px-2 text-xs whitespace-nowrap text-muted-foreground';

// `useSearchParams` (for `?draft=`) needs a Suspense boundary or the
// production build fails on this page.
export default function NewBroadcastPage() {
  return (
    <Suspense fallback={null}>
      <NewBroadcastWizard />
    </Suspense>
  );
}

function NewBroadcastWizard() {
  const router = useRouter();
  /** Set when the wizard was opened from a saved draft (`?draft=<id>`). */
  const draftId = useSearchParams().get('draft');
  const [draftLoaded, setDraftLoaded] = useState(!draftId);
  const t = useTranslations('Broadcasts.new');
  const tw = useTranslations('Broadcasts.wizard');
  const locale = useLocale();
  const { accountId } = useAuth();
  const { createAndSendBroadcast, isProcessing, progress } = useBroadcastSending();

  const [currentStep, setCurrentStep] = useState(0);
  const [template, setTemplate] = useState<MessageTemplate | null>(null);
  const [audience, setAudience] = useState<AudienceConfig>({ type: 'all' });
  const [variables, setVariables] = useState<VariableMappings>({});
  const [headerMediaUrl, setHeaderMediaUrl] = useState('');
  const [name, setName] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  // Loaded here, not in the steps, because the rail and the preview /
  // summary panel show them on every step. The count is taken again on
  // the review step so the number confirmed is fresh.
  const estimate = useAudienceEstimate(audience, currentStep === 3);
  const personalizeData = usePersonalizeData();
  const preview = useTemplatePreview(template, variables, personalizeData);

  const placeholders = getTemplatePlaceholders(template);
  const unmapped = getUnmappedPlaceholders(template, variables);
  const headerMediaError = getHeaderMediaError(template, headerMediaUrl);
  const mediaHeaderType = getMediaHeaderType(template);

  // Same rules the steps' own Next buttons used to apply.
  const stepValid = [
    !!template,
    isAudienceValid(audience),
    !!template && unmapped.length === 0 && headerMediaError === null,
    !!name.trim(),
  ];
  /** A step can be opened once every step before it is complete. */
  const canOpen = (index: number) => stepValid.slice(0, index).every(Boolean);

  const mobileScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    mobileScrollRef.current?.scrollTo({ top: 0 });
    bodyScrollRef.current?.scrollTo({ top: 0 });
  }, [currentStep]);

  // Reopen a saved draft: put its choices back and land on the first
  // step that still needs something (a CSV audience needs its file
  // again; a template may have been deleted or un-approved since).
  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: row, error } = await supabase
        .from('broadcasts')
        .select('id, status, name, template_name, template_language, template_variables, audience_filter')
        .eq('id', draftId)
        .maybeSingle();
      if (cancelled) return;
      if (error || !row || row.status !== 'draft') {
        toast.error(t('toastDraftGone'));
        router.replace('/broadcasts');
        return;
      }
      const draft = draftFromRow(row);
      const { data: found } = await supabase
        .from('message_templates')
        .select('*')
        .eq('name', draft.templateName)
        .eq('language', draft.templateLanguage)
        .eq('status', 'APPROVED')
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      const restored = (found as MessageTemplate | null) ?? null;

      setName(draft.name);
      setAudience(draft.audience);
      setTemplate(restored);
      if (restored) {
        setVariables(draft.variables);
        setHeaderMediaUrl(draft.headerMediaUrl);
      } else {
        toast.warning(t('toastDraftTemplateMissing', { name: draft.templateName }));
      }
      const valid = [
        !!restored,
        isAudienceValid(draft.audience),
        !!restored &&
          getUnmappedPlaceholders(restored, draft.variables).length === 0 &&
          getHeaderMediaError(restored, draft.headerMediaUrl) === null,
      ];
      const firstOpen = valid.findIndex((ok) => !ok);
      setCurrentStep(firstOpen === -1 ? steps.length - 1 : firstOpen);
      setDraftLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
    // Runs once per draft id; `t` and `router` are stable enough here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId]);

  function goToStep(index: number) {
    if (isProcessing || !canOpen(index)) return;
    setCurrentStep(index);
  }

  async function handleSend() {
    if (!template) return;

    try {
      const { broadcastId, interruption } = await createAndSendBroadcast({
        name,
        template,
        audience: {
          type: audience.type,
          tagIds: audience.tagIds,
          customField: audience.customField,
          csvContacts: audience.csvContacts,
          excludeTagIds: audience.excludeTagIds,
          countryCode: audience.countryCode,
        },
        variables,
        headerMediaUrl,
        draftId: draftId ?? undefined,
      });
      if (interruption === 'lease_lost') toast.warning(t('toastSendTakenOver'));
      if (interruption === 'lease_error') toast.error(t('toastSendInterrupted'));
      router.push(`/broadcasts/${broadcastId}`);
    } catch (err) {
      // Previously swallowed with console.error — the wizard would
      // just no-op, leaving the user confused. Surface the reason.
      const message = err instanceof Error ? err.message : t('broadcastFailed');
      console.error('Broadcast failed:', err);
      toast.error(message);
    }
  }

  /**
   * Writes a draft broadcast row — no recipients, no sending. The user
   * can revisit it via the list page to finish the flow later. We
   * don't persist the in-progress audience/variable config here
   * because the current schema doesn't carry it past `audience_filter`
   * and `template_variables`; those are enough for the user to
   * recognize the draft but not to exactly round-trip into the wizard.
   * A full resume-draft UX is a future polish.
   */
  async function handleSaveDraft() {
    if (!template || !name.trim()) {
      toast.error(t('toastGiveName'));
      return;
    }
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      toast.error(t('toastNotSignedIn'));
      return;
    }
    if (!accountId) {
      toast.error(t('toastNotLinked'));
      return;
    }

    const columns = draftColumns({
      name,
      templateName: template.name,
      templateLanguage: template.language ?? 'en_US',
      audience,
      variables,
      headerMediaUrl,
    });

    let errorMessage: string | null = null;
    if (draftId) {
      // Saving again updates the same draft. Guarded on status so a
      // draft that was sent from another tab is not rewritten.
      const { data, error } = await supabase
        .from('broadcasts')
        .update(columns)
        .eq('id', draftId)
        .eq('status', 'draft')
        .select('id');
      errorMessage = error?.message ?? (data?.length ? null : t('toastDraftGone'));
    } else {
      const { error } = await supabase.from('broadcasts').insert({
        user_id: user.id,
        account_id: accountId,
        ...columns,
        status: 'draft',
        total_recipients: 0,
        sent_count: 0,
        delivered_count: 0,
        read_count: 0,
        replied_count: 0,
        failed_count: 0,
      });
      errorMessage = error?.message ?? null;
    }

    if (errorMessage) {
      toast.error(t('toastFailedDraft', { error: errorMessage }));
      return;
    }
    toast.success(t('toastDraftSaved'));
    router.push('/broadcasts');
  }

  const audienceLabel =
    audience.type === 'all'
      ? tw('scheduleSend.audienceAll')
      : audience.type === 'tags'
        ? tw('scheduleSend.audienceTags')
        : audience.type === 'csv'
          ? tw('scheduleSend.audienceCsv')
          : tw('scheduleSend.audienceField');

  const countryLabel = audience.countryCode
    ? phoneCountryOptions(locale).find(
        (option) => option.callingCode === audience.countryCode,
      )?.label
    : undefined;

  const reachText = estimate.loadingCount
    ? null
    : estimate.estimatedCount !== null
      ? estimate.estimatedCount.toLocaleString()
      : '—';

  const railSummary = [
    template ? template.name : t('railNoTemplate'),
    estimate.loadingCount
      ? tw('selectAudience.calculating')
      : estimate.estimatedCount !== null
        ? t('railRecipients', { count: estimate.estimatedCount })
        : '—',
    template ? t('railPlaceholders', { count: placeholders.length }) : '—',
    name.trim() || t('railNotNamed'),
  ];

  const isLastStep = currentStep === steps.length - 1;
  const stepName = (index: number) => t(`steps.${steps[index].label}`);

  // Rendered twice: under the step on md+, pinned under the scroll area below md.
  const footer = (
    <>
      {currentStep > 0 && (
        <Button
          variant="ghost"
          onClick={() => setCurrentStep(currentStep - 1)}
          disabled={isProcessing}
          className={cn(settingsGhostButtonClass, 'flex-1 gap-2 font-normal md:flex-none')}
        >
          <ArrowLeft className="size-4" strokeWidth={1.5} />
          {tw('back')}
        </Button>
      )}
      <span className="hidden flex-1 md:block" />
      {!isLastStep && (
        <span className="hidden truncate text-[13px] text-muted-foreground md:block">
          {t('nextHint', { name: stepName(currentStep + 1) })}
        </span>
      )}
      {isLastStep ? (
        <Button
          onClick={() => setShowConfirm(true)}
          disabled={!name.trim() || isProcessing}
          className={cn(
            settingsPrimaryButtonClass,
            'flex-1 gap-2 font-normal shadow-none md:flex-none',
          )}
        >
          {isProcessing ? (
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Send className="size-4" strokeWidth={1.5} />
          )}
          {tw('scheduleSend.sendNow')}
        </Button>
      ) : (
        <Button
          onClick={() => goToStep(currentStep + 1)}
          disabled={!stepValid[currentStep]}
          className={cn(
            settingsPrimaryButtonClass,
            'flex-1 font-normal shadow-none md:flex-none',
          )}
        >
          {tw('next')}
        </Button>
      )}
    </>
  );

  const summaryRows: { label: string; value: React.ReactNode; mono?: boolean }[] = [
    { label: t('side.template'), value: template?.name ?? '—', mono: true },
    { label: t('side.language'), value: template ? (template.language ?? 'en_US') : '—', mono: true },
    {
      label: t('side.audience'),
      value: countryLabel ? `${audienceLabel} · ${countryLabel}` : audienceLabel,
    },
    {
      label: t('side.reach'),
      value:
        reachText ?? (
          <Loader2
            className="ml-auto size-4 animate-spin text-muted-foreground"
            strokeWidth={1.5}
            aria-label={tw('selectAudience.calculating')}
          />
        ),
      mono: true,
    },
    {
      label: t('side.placeholders'),
      value: !template
        ? '—'
        : placeholders.length === 0
          ? t('side.none')
          : t('side.filled', {
              filled: placeholders.length - unmapped.length,
              total: placeholders.length,
            }),
    },
  ];

  // The image shown in the bubble: the URL being sent once it is valid,
  // otherwise the one stored with the template.
  const bubbleImageUrl =
    mediaHeaderType === 'image'
      ? headerMediaUrl.trim() && headerMediaError === null
        ? headerMediaUrl.trim()
        : template?.header_media_url || undefined
      : undefined;

  if (!draftLoaded) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-card dark:bg-background">
        <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card dark:bg-background">
      {/* Top bar */}
      <div className="flex flex-none items-center gap-2.5 border-b border-border px-4 py-3 sm:px-6 lg:px-8">
        <Link
          href="/broadcasts"
          aria-label={t('backToList')}
          className="grid size-9 flex-none place-items-center rounded-[8px] text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft className="size-4" strokeWidth={1.5} />
        </Link>
        <h1 className="hidden text-base font-medium text-foreground md:block">{draftId ? t('titleDraft') : t('title')}</h1>
        <span className={cn(chipClass, 'min-w-0 lg:hidden')}>
          <span className="truncate">
            {t('stepChip', {
              current: currentStep + 1,
              total: steps.length,
              name: stepName(currentStep),
            })}
          </span>
        </span>
        <span className="flex-1" />
        <Button
          variant="ghost"
          onClick={handleSaveDraft}
          disabled={isProcessing}
          className={cn(settingsGhostButtonClass, 'flex-none font-normal')}
        >
          {t('saveDraft')}
        </Button>
      </div>

      {/* Below md this whole area scrolls as one column (step, then
          preview and summary); from md up each column scrolls on its own. */}
      <div
        ref={mobileScrollRef}
        className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_300px] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden lg:grid-cols-[200px_minmax(0,1fr)_320px] xl:grid-cols-[240px_minmax(0,1fr)_360px]"
      >
        {/* Step rail */}
        <nav
          aria-label={t('stepsLabel')}
          className="hidden min-h-0 overflow-y-auto border-r border-border px-4 py-6 lg:block"
        >
          {steps.map((step, index) => {
            const isActive = index === currentStep;
            const isCompleted = index < currentStep;
            const reachable = canOpen(index);

            return (
              <button
                key={step.key}
                type="button"
                onClick={() => goToStep(index)}
                disabled={!reachable || isProcessing}
                aria-current={isActive ? 'step' : undefined}
                className="relative flex w-full gap-3 rounded-[10px] px-2 py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                {index > 0 && (
                  <span
                    aria-hidden
                    className="absolute -top-3.5 left-[19.5px] h-6 w-px bg-border"
                  />
                )}
                <span
                  className={cn(
                    'relative z-10 grid size-6 flex-none place-items-center rounded-full border font-mono text-xs tabular-nums',
                    isActive
                      ? 'border-foreground bg-foreground text-background'
                      : isCompleted
                        ? 'border-transparent bg-primary-soft text-foreground'
                        : 'border-border bg-card text-muted-foreground dark:bg-background',
                  )}
                >
                  {isCompleted ? <Check className="size-3" strokeWidth={2} /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      'block text-sm font-medium',
                      isActive || isCompleted ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {stepName(index)}
                  </span>
                  <span
                    className={cn(
                      'block truncate text-xs text-muted-foreground',
                      (index === 0 && template) || index === 1 || index === 2
                        ? 'font-mono tabular-nums'
                        : undefined,
                    )}
                  >
                    {railSummary[index]}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        {/* Step content */}
        <div className="flex min-w-0 flex-col md:min-h-0">
          <div
            ref={bodyScrollRef}
            aria-busy={isProcessing}
            className={cn(
              'px-4 py-4 sm:px-6 md:min-h-0 md:flex-1 md:overflow-y-auto md:py-5 lg:px-8 lg:py-7',
              isProcessing && 'pointer-events-none',
            )}
          >
            {currentStep === 0 && (
              <Step1ChooseTemplate selectedTemplate={template} onSelect={setTemplate} />
            )}
            {currentStep === 1 && (
              <Step2SelectAudience
                audience={audience}
                onUpdate={setAudience}
                estimate={estimate}
              />
            )}
            {currentStep === 2 && template && (
              <Step3Personalize
                template={template}
                variables={variables}
                onUpdate={setVariables}
                headerMediaUrl={headerMediaUrl}
                onHeaderMediaUrlChange={setHeaderMediaUrl}
                customFields={personalizeData.customFields}
                loadingFields={personalizeData.loadingFields}
              />
            )}
            {currentStep === 3 && template && (
              <Step4ScheduleSend
                name={name}
                onNameChange={setName}
                template={template}
                estimate={estimate}
                onSend={handleSend}
                confirmOpen={showConfirm}
                onConfirmOpenChange={setShowConfirm}
                isProcessing={isProcessing}
                progress={progress}
              />
            )}
          </div>
          <div className="hidden flex-none items-center gap-2 border-t border-border px-6 py-3 md:flex lg:px-8 lg:py-3.5">
            {footer}
          </div>
        </div>

        {/* Preview and summary */}
        <aside className="border-t border-border bg-card-2 p-4 md:min-h-0 md:overflow-y-auto md:border-t-0 md:border-l md:p-6">
          <h2 className="mb-2.5 text-[13px] font-medium text-muted-foreground">
            {t('side.preview')}
          </h2>
          {template ? (
            <>
              <TemplateBubble
                headerImageUrl={bubbleImageUrl}
                hasImageHeader={mediaHeaderType !== null}
                body={
                  template.header_type === 'text' && template.header_content ? (
                    <>
                      <b className="font-medium">{template.header_content}</b>
                      {'\n'}
                      {preview.body}
                    </>
                  ) : (
                    preview.body
                  )
                }
                footer={template.footer_text || undefined}
                buttons={template.buttons?.map((button) => button.text)}
              />
              <p className="mt-2.5 mb-5 flex items-center gap-2 text-xs text-muted-foreground">
                {preview.previewContactLabel
                  ? t('side.previewFor', { name: preview.previewContactLabel })
                  : t('side.sampleHint')}
                {personalizeData.loadingPreview && (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={1.5} />
                )}
              </p>
            </>
          ) : (
            <div className="mb-5 rounded-[12px] border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground">
              {tw('personalize.noPreview')}
            </div>
          )}

          <h2 className="mb-2.5 text-[13px] font-medium text-muted-foreground">
            {t('side.summary')}
          </h2>
          <dl className="divide-y divide-border rounded-[12px] border border-border bg-card">
            {summaryRows.map((row) => (
              <div
                key={row.label}
                className="flex justify-between gap-3 px-3.5 py-2.5 text-[13px]"
              >
                <dt className="flex-none text-muted-foreground">{row.label}</dt>
                <dd
                  className={cn(
                    'min-w-0 truncate text-right text-foreground',
                    row.mono && 'font-mono tabular-nums',
                  )}
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>

      {/* Below md the footer stays pinned under the scrolling column. */}
      <div className="flex flex-none items-center gap-2 border-t border-border bg-card px-4 py-3 md:hidden dark:bg-background">
        {footer}
      </div>
    </div>
  );
}

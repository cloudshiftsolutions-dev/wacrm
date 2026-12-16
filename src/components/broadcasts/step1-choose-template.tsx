'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MessageTemplate } from '@/types';
import { Check, FileText, ImageIcon, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

export const wizardChipClass =
  'inline-flex h-6 items-center gap-1.5 rounded-[6px] border border-border px-2 text-xs text-muted-foreground';

/** A selectable card: ink border, soft ring and a check badge when chosen. */
export const wizardCardClass = (selected: boolean) =>
  cn(
    'relative flex flex-col gap-1.5 rounded-[12px] border p-3.5 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
    selected
      ? 'border-foreground ring-3 ring-foreground/10'
      : 'border-border hover:border-muted-foreground/50',
  );

export function WizardCardCheck() {
  return (
    <span className="absolute top-3 right-3 grid size-[18px] place-items-center rounded-full bg-foreground text-background">
      <Check className="size-3" strokeWidth={2} />
    </span>
  );
}

interface Step1Props {
  selectedTemplate: MessageTemplate | null;
  onSelect: (template: MessageTemplate) => void;
}

export function Step1ChooseTemplate({ selectedTemplate, onSelect }: Step1Props) {
  const t = useTranslations('Broadcasts.wizard');
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchTemplates() {
      try {
        const supabase = createClient();
        // Only APPROVED templates can be sent via Meta — anything else
        // would 400 at broadcast time. Hide them rather than letting
        // the user pick a template that will fail.
        const { data, error: fetchError } = await supabase
          .from('message_templates')
          .select('*')
          .eq('status', 'APPROVED')
          .order('created_at', { ascending: false });

        if (fetchError) throw fetchError;
        setTemplates(data ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : t('chooseTemplate.errorLoad'));
      } finally {
        setLoading(false);
      }
    }

    fetchTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <h2 className="text-lg leading-[26px] font-medium text-foreground">
        {t('chooseTemplate.title')}
      </h2>
      <p className="mt-0.5 mb-5 text-sm text-muted-foreground">
        {t('chooseTemplate.subtitle')}
      </p>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
        </div>
      ) : error ? (
        <div className="rounded-[12px] border border-destructive/30 px-6 py-10 text-center">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      ) : templates.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center">
          <FileText className="mx-auto mb-2 size-4 text-muted-foreground" strokeWidth={1.5} />
          <p className="text-sm font-medium text-foreground">{t('chooseTemplate.noTemplates')}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{t('chooseTemplate.createFirst')}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {templates.map((template) => {
              const isSelected = selectedTemplate?.id === template.id;
              const headerType =
                template.header_type === 'image' ||
                template.header_type === 'video' ||
                template.header_type === 'document'
                  ? template.header_type
                  : null;
              const buttonCount = template.buttons?.length ?? 0;

              return (
                <button
                  key={template.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelect(template)}
                  className={wizardCardClass(isSelected)}
                >
                  {isSelected && <WizardCardCheck />}
                  <span className="block truncate pr-6 font-mono text-sm font-medium text-foreground">
                    {template.name}
                  </span>
                  <span className="line-clamp-2 text-[13px] text-muted-foreground">
                    {template.body_text}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    <span className={wizardChipClass}>{template.category}</span>
                    <span className={cn(wizardChipClass, 'font-mono')}>
                      {template.language ?? 'en_US'}
                    </span>
                    {headerType && (
                      <span className={wizardChipClass}>
                        <ImageIcon className="size-3.5" strokeWidth={1.5} />
                        {t(`chooseTemplate.headerChip.${headerType}`)}
                      </span>
                    )}
                    {buttonCount > 0 && (
                      <span className={wizardChipClass}>
                        {t('chooseTemplate.buttonCount', { count: buttonCount })}
                      </span>
                    )}
                    {/* Status is omitted on purpose — every template
                        shown here is already filtered to APPROVED,
                        so the chip carried no information. */}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-3.5 text-xs text-muted-foreground">
            {t('chooseTemplate.missingHint')}
          </p>
        </>
      )}
    </div>
  );
}

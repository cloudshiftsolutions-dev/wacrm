'use client';

import { useCallback, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

/*
 * Shared building blocks for every settings section, matching
 * design/settings-full-mockup.html:
 *
 *   <SettingsPanel>
 *     <SettingsPanelHead title description action />
 *     <SettingsTabs ... />            (optional)
 *     <SettingsBlock title description>…fields…</SettingsBlock>
 *     <SettingsSaveBar note>…buttons…</SettingsSaveBar>
 *   </SettingsPanel>
 *
 * Colours come from theme tokens only, so light and dark both work.
 */

export function SettingsPanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('max-w-[1040px] pb-10', className)}>{children}</section>
  );
}

/**
 * Which tab of a section is open. Stored in `?view=` so a tab can be
 * deep-linked; unknown values fall back to the first tab.
 */
export function useSettingsView<T extends string>(views: readonly T[]) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = searchParams.get('view');
  const view = (views as readonly string[]).includes(raw ?? '')
    ? (raw as T)
    : views[0];
  const setView = useCallback(
    (next: T) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set('view', next);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );
  return [view, setView] as const;
}

export interface SettingsTab<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  /** Small mono count after the label. */
  count?: number | null;
  /** Amber count, for things that need attention. */
  attention?: boolean;
}

export function SettingsTabs<T extends string>({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: SettingsTab<T>[];
  active: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        'mt-5 flex h-[52px] items-stretch gap-7 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {tabs.map((tab) => {
        const on = tab.id === active;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(tab.id)}
            className={cn(
              '-mb-px flex shrink-0 items-center gap-2 border-b-2 text-sm whitespace-nowrap transition-colors',
              on
                ? 'border-foreground text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {Icon ? <Icon className="size-4" strokeWidth={1.5} /> : null}
            {tab.label}
            {tab.count != null ? (
              <span
                className={cn(
                  'font-mono text-[11px] tabular-nums',
                  tab.attention ? 'text-status-warning' : 'text-muted-foreground',
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * One row of a settings section: label and description on the left,
 * the controls on the right. Rows are split by hairlines.
 */
export function SettingsBlock({
  title,
  description,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid gap-x-10 gap-y-4 border-b border-border py-7 last:border-b-0 lg:grid-cols-[280px_minmax(0,1fr)]',
        className,
      )}
    >
      <div>
        <h3 className="text-[15px] leading-[22px] font-medium text-foreground">{title}</h3>
        {description ? (
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Label + control + hint, stacked. */
export function SettingsField({
  label,
  optionalLabel,
  hint,
  children,
  htmlFor,
}: {
  label: ReactNode;
  /** e.g. t('common.optional'); rendered muted after the label. */
  optionalLabel?: string;
  hint?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="max-w-[520px]">
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] text-muted-foreground">
        {label}
        {optionalLabel ? (
          <span className="text-muted-foreground/70"> · {optionalLabel}</span>
        ) : null}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Sticky footer for sections with a Save action. */
export function SettingsSaveBar({
  note,
  children,
}: {
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-card py-4 dark:bg-background">
      <span className="mr-auto text-[13px] text-muted-foreground">{note}</span>
      {children}
    </div>
  );
}

/** Bordered list container with hairline rows (members, keys, tags…). */
export function SettingsList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'divide-y divide-border/70 overflow-hidden rounded-[12px] border border-border',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Square icon tile used at the start of list rows. */
export function SettingsIconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-muted text-muted-foreground">
      <Icon className="size-4" strokeWidth={1.5} />
    </span>
  );
}

/* Shared class strings, so controls look the same in every panel. */
export const settingsInputClass =
  'h-9 rounded-[8px] border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground dark:bg-card';
export const settingsPrimaryButtonClass =
  'h-9 rounded-[8px] bg-foreground px-3 text-background hover:bg-foreground/90';
export const settingsGhostButtonClass =
  'h-9 rounded-[8px] border border-border bg-transparent px-3 text-muted-foreground hover:bg-muted hover:text-foreground';

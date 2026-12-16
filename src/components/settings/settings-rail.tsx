'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Building2, UserRound } from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  RAIL_GROUPS,
  SECTION_META,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from './settings-sections';

// Width at/above which the rail is a vertical column (already in view, so
// no auto-scroll needed). Mirrors the Tailwind `lg:` breakpoint that
// drives the row→column switch in the markup below — keep the two in sync.
const RAIL_DESKTOP_MIN_PX = 1024;

/**
 * The settings left rail — grouped, vertical on desktop and a
 * horizontal scroller on narrow screens (mirrors the mockup's ≤920px
 * behaviour). The active item auto-scrolls into view when the rail is
 * horizontal so a deep-linked section is never off-screen.
 */
export function SettingsRail({
  active,
  onSelect,
  hints,
}: {
  active: SettingsSection;
  onSelect: (section: SettingsSection) => void;
  hints?: Partial<Record<SettingsSection, ReactNode>>;
}) {
  const t = useTranslations('Settings');
  const activeRef = useRef<HTMLButtonElement>(null);

  // When horizontal (mobile), keep the active chip in view. On desktop
  // the rail is a static column, so skip.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia(`(min-width: ${RAIL_DESKTOP_MIN_PX}px)`).matches) return;
    activeRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [active]);

  const GROUP_ICON = { account: UserRound, workspace: Building2 } as const;

  const item = (s: SettingsSection, inTree: boolean) => {
    const meta = SECTION_META[s];
    const Icon = meta.icon;
    const isActive = s === active;
    return (
      <button
        key={s}
        ref={isActive ? activeRef : undefined}
        type="button"
        onClick={() => onSelect(s)}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'relative flex h-9 shrink-0 items-center gap-2.5 rounded-[8px] px-2.5 text-left text-sm whitespace-nowrap transition-colors lg:w-full',
          isActive
            ? 'bg-muted text-foreground'
            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
          inTree &&
            isActive &&
            'lg:before:absolute lg:before:top-2.5 lg:before:bottom-2.5 lg:before:-left-[9px] lg:before:w-0.5 lg:before:rounded-full lg:before:bg-primary',
        )}
      >
        {/* Icons only where there's no tree line to anchor the row. */}
        <Icon
          className={cn('size-4 shrink-0', inTree && 'lg:hidden', isActive && 'text-primary lg:text-current')}
          strokeWidth={1.5}
        />
        <span className="flex-1">{t(`sections.${s}`)}</span>
        {hints?.[s] != null ? (
          <span className="hidden items-center gap-1.5 text-xs text-muted-foreground tabular-nums lg:inline-flex">
            {hints[s]}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <nav
      aria-label={t('sectionsNav')}
      className={cn(
        'flex gap-1 overflow-x-auto border-b border-border px-4 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        'lg:flex-col lg:gap-0 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:px-4 lg:py-5',
      )}
    >
      {RAIL_GROUPS.map(({ group }) => {
        const items = SETTINGS_SECTIONS.filter((s) => SECTION_META[s].group === group);
        if (group === 'top') {
          return (
            <div key={group} className="flex shrink-0 gap-1 lg:mb-3 lg:flex-col">
              {items.map((s) => item(s, false))}
            </div>
          );
        }
        const GroupIcon = GROUP_ICON[group];
        return (
          <div key={group} className="flex shrink-0 gap-1 lg:flex-col lg:gap-0">
            <div className="hidden h-9 items-center gap-2.5 px-2 text-sm font-medium text-foreground lg:flex">
              <GroupIcon className="size-4 text-muted-foreground" strokeWidth={1.5} />
              {t(`groups.${group}`)}
            </div>
            <div className="flex gap-1 lg:mt-1 lg:mb-4 lg:ml-[15px] lg:flex-col lg:gap-0.5 lg:border-l lg:border-border lg:pl-2">
              {items.map((s) => item(s, true))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

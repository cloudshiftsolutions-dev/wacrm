import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * Section header at the top of every settings panel: a title, a
 * one-line description, and optional right-aligned actions (e.g.
 * "New template", "Invite member"). Tabs, when a section has them,
 * sit directly under it.
 */
export function SettingsPanelHead({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 pt-7 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="text-[22px] leading-7 font-medium tracking-[-0.01em] text-foreground">
          {title}
        </h2>
        {description ? (
          <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

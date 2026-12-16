import { cn } from '@/lib/utils';
import type { DocumentKind } from '@/lib/documents/model';

const KIND_TEXT: Record<DocumentKind, string> = {
  pdf: 'text-destructive',
  image: 'text-plum',
  spreadsheet: 'text-status-good',
  document: 'text-info',
  audio: 'text-status-warning',
  video: 'text-plum',
  other: 'text-muted-foreground',
};

/** Solid swatch colours for the storage bar, matching the tile text. */
export const KIND_BG: Record<DocumentKind, string> = {
  pdf: 'bg-destructive',
  image: 'bg-plum',
  spreadsheet: 'bg-status-good',
  document: 'bg-info',
  audio: 'bg-status-warning',
  video: 'bg-plum/60',
  other: 'bg-muted-foreground',
};

function extLabel(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1) : '';
  return (ext || 'file').slice(0, 4).toUpperCase();
}

/** Square badge showing the file extension, tinted by kind. */
export function FileTile({
  name,
  kind,
  className,
}: {
  name: string;
  kind: DocumentKind;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-[8px] bg-muted font-mono text-[10px] leading-none font-medium',
        KIND_TEXT[kind],
        className,
      )}
    >
      {extLabel(name)}
    </span>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export const ICON_BUTTON =
  'grid size-8 shrink-0 place-items-center rounded-[8px] text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground';
export const CHIP =
  'inline-flex h-6 max-w-full items-center gap-1.5 rounded-[6px] px-2 text-xs whitespace-nowrap';
export const SELECT =
  'h-9 w-full rounded-[8px] border border-border bg-card px-2.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50';

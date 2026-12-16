import type { ReactNode } from 'react';
import { ImageIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TemplateBubbleProps {
  /** Shown at the top of the bubble when set. */
  headerImageUrl?: string;
  /** Draws a neutral image placeholder when there is no `headerImageUrl`. */
  hasImageHeader?: boolean;
  /** Message text. Wrap filled placeholders in `<mark>` to highlight them. */
  body: ReactNode | string;
  footer?: string;
  /** Button labels, one block per button under the bubble. */
  buttons?: string[];
  /** Clock text in the bubble's corner. */
  time?: string;
  className?: string;
}

/**
 * A WhatsApp-style preview of a template message.
 *
 * The hex colours are WhatsApp's own chat colours (wallpaper, incoming
 * bubble, link blue) so the preview reads as WhatsApp in both modes.
 * They are the one deliberate exception to the theme-tokens-only rule.
 */
export function TemplateBubble({
  headerImageUrl,
  hasImageHeader = false,
  body,
  footer,
  buttons,
  time = '10:24',
  className,
}: TemplateBubbleProps) {
  return (
    <div
      className={cn(
        'rounded-[14px] bg-[#efeae2] p-3.5 dark:bg-[#0b141a]',
        className,
      )}
    >
      <div className="max-w-[270px] rounded-[10px] rounded-tl-none bg-white px-2 pt-1.5 pb-1 text-[13.5px] leading-[19px] text-[#111b21] shadow-[0_1px_0.5px_rgba(0,0,0,0.13)] dark:bg-[#1f2c34] dark:text-[#e9edef]">
        {headerImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={headerImageUrl}
            alt=""
            className="mb-1.5 max-h-40 w-full rounded-[6px] object-cover"
          />
        ) : hasImageHeader ? (
          <div className="mb-1.5 grid h-[120px] place-items-center rounded-[6px] bg-[#d9dee2] text-[#7d8a93] dark:bg-[#2a3942] dark:text-[#8696a0]">
            <ImageIcon className="size-4" strokeWidth={1.5} />
          </div>
        ) : null}
        <div className="break-words whitespace-pre-wrap [&_mark]:rounded-[3px] [&_mark]:bg-primary/50 [&_mark]:px-0.5 [&_mark]:text-inherit">
          {body}
        </div>
        {footer ? (
          <div className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
            {footer}
          </div>
        ) : null}
        <time className="block text-right font-mono text-[11px] tabular-nums text-[#667781] dark:text-[#8696a0]">
          {time}
        </time>
      </div>
      {buttons?.map((label, i) => (
        <div
          key={`${label}-${i}`}
          className="mt-0.5 max-w-[270px] rounded-[10px] bg-white p-2 text-center text-[13.5px] text-[#027eb5] shadow-[0_1px_0.5px_rgba(0,0,0,0.13)] dark:bg-[#1f2c34] dark:text-[#53bdeb]"
        >
          {label}
        </div>
      ))}
    </div>
  );
}

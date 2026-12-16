import type { ReactNode } from 'react';
import Link from 'next/link';
import { MessageSquare } from 'lucide-react';

import { InboxScreen } from '@/components/marketing/product-screens';
import { BRAND } from '@/lib/brand';

/**
 * Two-column frame for the sign-in and sign-up screens: the form on the
 * left, the product on a field of the accent colour on the right. Below
 * the `lg` breakpoint the product panel is dropped and the form fills
 * the screen.
 */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="lp grid min-h-svh bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex min-h-svh flex-col px-6 py-5 sm:px-10">
        <Link
          href="/"
          aria-label={`${BRAND} home`}
          className="lp-brand w-fit text-foreground"
        >
          <span className="lp-brand-mark" aria-hidden="true">
            <MessageSquare size={16} />
          </span>
          {BRAND}
        </Link>

        <main className="flex flex-1 items-center py-10">
          <div className="mx-auto w-full max-w-sm">
            <h1 className="text-3xl font-semibold tracking-tight text-balance text-foreground sm:text-4xl">
              {title}
            </h1>
            {description ? (
              <p className="mt-3 text-base text-muted-foreground">{description}</p>
            ) : null}
            <div className="mt-8">{children}</div>
            {footer ? (
              <p className="mt-8 text-sm text-muted-foreground">{footer}</p>
            ) : null}
          </div>
        </main>
      </div>

      <div className="lp-auth-panel hidden lg:block">
        <InboxScreen />
      </div>
    </div>
  );
}

/** Shared field and button sizing, so every auth form lines up. */
export const authInputClass =
  'h-11 border-input bg-card text-base text-foreground placeholder:text-muted-foreground';
export const authButtonClass = 'h-11 w-full text-base font-semibold';

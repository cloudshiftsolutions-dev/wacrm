'use client';

// ============================================================
// OpenSignalsItem — the "Closer Signals" row in the sidebar
//
// Shown only when this deployment has a SIGNALS_URL and the account
// has turned Signals on (GET /api/signals/token). A click asks for a
// fresh five-minute token and opens Signals in a new tab with it.
//
// The new tab is opened before the request, inside the click, because
// a tab opened after an `await` is treated as a pop-up and blocked.
// It is pointed at Signals once the token arrives, and closed again if
// no token comes back.
// ============================================================

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, Radar } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { signalsOpenUrl } from '@/lib/signals/open';

export function OpenSignalsItem({
  collapsed,
  hideOnRail,
}: {
  collapsed: boolean;
  hideOnRail: string;
}) {
  const t = useTranslations('Sidebar');
  const [configured, setConfigured] = useState(false);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/signals/token', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { configured: false }))
      .then((body: { configured?: unknown }) => {
        if (!cancelled) setConfigured(body.configured === true);
      })
      .catch(() => {
        if (!cancelled) setConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!configured) return null;

  async function open() {
    if (opening) return;
    setOpening(true);
    const tab = window.open('', '_blank');
    try {
      const res = await fetch('/api/signals/token', { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        token?: string | null;
        url?: string | null;
      };
      if (!res.ok || !body.configured || !body.token || !body.url) {
        tab?.close();
        toast.error(t('signalsUnavailable'));
        return;
      }
      const target = signalsOpenUrl(body.url, body.token);
      if (tab) {
        tab.opener = null;
        tab.location.href = target;
      } else {
        window.location.href = target;
      }
    } catch {
      tab?.close();
      toast.error(t('signalsUnavailable'));
    } finally {
      setOpening(false);
    }
  }

  const label = t('signals');
  return (
    <li>
      <button
        type="button"
        onClick={open}
        disabled={opening}
        aria-label={collapsed ? label : undefined}
        title={collapsed ? label : t('signalsHint')}
        className={cn(
          'text-muted-foreground hover:bg-muted/60 hover:text-foreground relative flex h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors disabled:opacity-60 lg:h-9',
          collapsed && 'lg:justify-center lg:px-0'
        )}
      >
        <Radar className="h-4 w-4 shrink-0" strokeWidth={1.75} />
        <span className={cn('flex-1 truncate', hideOnRail)}>{label}</span>
        <ArrowUpRight
          aria-hidden
          className={cn(
            'text-muted-foreground h-3.5 w-3.5 shrink-0',
            hideOnRail
          )}
          strokeWidth={1.75}
        />
      </button>
    </li>
  );
}

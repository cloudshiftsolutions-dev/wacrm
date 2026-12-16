'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { SECTION_META, SETTINGS_SECTIONS } from './settings-sections';

/**
 * Settings search in the top bar: filters the settings sections by name
 * and jumps to the chosen one. Ctrl/Cmd+K focuses it.
 */
export function SettingsSearch({ className }: { className?: string }) {
  const t = useTranslations('Settings');
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SETTINGS_SECTIONS.map((id) => ({
      id,
      label: t(`sections.${id}`),
      group:
        SECTION_META[id].group === 'top' ? '' : t(`groups.${SECTION_META[id].group}`),
      Icon: SECTION_META[id].icon,
    })).filter((r) => !q || r.label.toLowerCase().includes(q) || r.id.includes(q));
  }, [query, t]);

  function go(id: string) {
    router.push(`/settings?tab=${id}`);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  }

  return (
    <div className={cn('relative w-full max-w-[420px]', className)}>
      <div className="flex h-9 items-center gap-2 rounded-[8px] border border-border bg-card px-2.5 text-muted-foreground focus-within:border-ring dark:bg-card">
        <Search className="size-4 shrink-0" strokeWidth={1.5} />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setCursor((c) => Math.min(c + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setCursor((c) => Math.max(c - 1, 0));
            } else if (e.key === 'Enter' && results[cursor]) {
              go(results[cursor].id);
            } else if (e.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder={t('search.placeholder')}
          aria-label={t('search.placeholder')}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <kbd className="hidden rounded border border-b-2 border-border px-1.5 font-mono text-[11px] leading-4 text-muted-foreground sm:inline">
          Ctrl K
        </kbd>
      </div>
      {open && query.trim() ? (
        <div className="absolute top-full right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-[12px] border border-border bg-popover p-1 shadow-lg">
          {results.length === 0 ? (
            <p className="px-3 py-2.5 text-sm text-muted-foreground">{t('search.noResults')}</p>
          ) : (
            results.map((r, i) => (
              <button
                key={r.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(r.id)}
                onMouseEnter={() => setCursor(i)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-sm',
                  i === cursor ? 'bg-muted text-foreground' : 'text-muted-foreground',
                )}
              >
                <r.Icon className="size-4" strokeWidth={1.5} />
                <span className="flex-1 text-foreground">{r.label}</span>
                <span className="text-xs text-muted-foreground">{r.group}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

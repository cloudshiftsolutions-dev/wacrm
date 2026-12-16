'use client';

import { useEffect, useState } from 'react';
import { IndianRupee, Loader2, Plus, User } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { CHIP } from './file-tile';

export interface LinkTarget {
  type: 'contact' | 'deal';
  id: string;
  label: string;
}

/** Characters with meaning in a PostgREST filter; dropped from the search term. */
const clean = (q: string) => q.replace(/[,()%*\\"]/g, ' ').trim().slice(0, 60);

/** "Link to a contact or deal" chip that opens a small search box. */
export function LinkPicker({
  label,
  exclude,
  onPick,
}: {
  label: string;
  exclude: string[];
  onPick: (target: LinkTarget) => void;
}) {
  const t = useTranslations('Documents.picker');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Results remember which search they answer, so "loading" is derived.
  const [found, setFound] = useState<{ query: string; items: LinkTarget[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const supabase = createClient();
      const q = clean(query);
      let contacts = supabase.from('contacts').select('id, name, phone').limit(6);
      let deals = supabase.from('deals').select('id, title').limit(6);
      if (q) {
        contacts = contacts.or(`name.ilike.%${q}%,phone.ilike.%${q}%`);
        deals = deals.ilike('title', `%${q}%`);
      } else {
        contacts = contacts.order('created_at', { ascending: false });
        deals = deals.order('created_at', { ascending: false });
      }
      const [c, d] = await Promise.all([contacts, deals]);
      if (cancelled) return;
      const items: LinkTarget[] = [
        ...(c.data ?? []).map((r) => ({
          type: 'contact' as const,
          id: r.id as string,
          label: (r.name as string | null) || (r.phone as string),
        })),
        ...(d.data ?? []).map((r) => ({
          type: 'deal' as const,
          id: r.id as string,
          label: r.title as string,
        })),
      ];
      setFound({ query, items });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const loading = found?.query !== query;
  const visible = (found?.items ?? []).filter((r) => !exclude.includes(r.id));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          CHIP,
          'border border-border text-muted-foreground hover:bg-muted hover:text-foreground',
        )}
      >
        <Plus className="size-3" strokeWidth={1.5} />
        {label}
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-[280px] rounded-[10px] p-2">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('search')}
          aria-label={t('search')}
          className="h-9 w-full rounded-[8px] border border-border bg-card px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        />
        <div className="mt-1 max-h-[240px] overflow-y-auto">
          {loading && !visible.length ? (
            <div className="grid h-16 place-items-center">
              <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
            </div>
          ) : !visible.length ? (
            <p className="px-2 py-4 text-center text-[13px] text-muted-foreground">
              {t('noResults')}
            </p>
          ) : (
            visible.map((r) => (
              <button
                key={`${r.type}-${r.id}`}
                type="button"
                onClick={() => {
                  onPick(r);
                  setOpen(false);
                  setQuery('');
                }}
                className="flex h-[34px] w-full items-center gap-2.5 rounded-[6px] px-2.5 text-left text-sm text-foreground hover:bg-muted"
              >
                {r.type === 'contact' ? (
                  <User className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                ) : (
                  <IndianRupee className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                )}
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                <span className="text-xs text-muted-foreground">{t(r.type)}</span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

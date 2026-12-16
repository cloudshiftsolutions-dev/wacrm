'use client';

import { useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useGenesis, useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis } from '@/lib/genesis/client';
import { ago, toPaise } from '@/lib/genesis/format';
import type { Catalogue as CatalogueData, CatalogueItem } from '@/lib/genesis/types';
import { cn } from '@/lib/utils';
import { ErrorNote, PageHeader, Skeleton, TableFrame, ToneBadge } from './parts';

const LOW_STOCK = 5;

function NumberCell({
  label,
  value,
  prefix,
  parse,
  invalid,
  busy,
  onSave,
}: {
  label: string;
  value: string;
  prefix?: string;
  parse: (text: string) => number | null;
  invalid: string;
  busy: boolean;
  onSave: (value: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const changed = draft !== null && draft.trim() !== value;
  const parsed = draft === null ? null : parse(draft);
  return (
    <form
      className="flex items-center justify-end gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!changed || busy) return;
        if (parsed === null) toast.error(invalid);
        else void onSave(parsed).then(() => setDraft(null));
      }}
    >
      {changed && (
        <Button type="submit" size="sm" disabled={busy}>
          Save
        </Button>
      )}
      {prefix && <span className="text-muted-foreground">{prefix}</span>}
      <Input
        aria-label={label}
        aria-invalid={changed && parsed === null}
        inputMode="decimal"
        className="w-20 text-right tabular-nums"
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setDraft(null)}
      />
    </form>
  );
}

const parseStock = (text: string) => (/^\d{1,6}$/.test(text.trim()) ? Number(text) : null);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'your website';
  }
}

export function Catalogue() {
  const { can } = useGenesis();
  const [q, setQ] = useState('');
  const { data, error, reload } = useGenesisQuery<CatalogueData>('/catalogue');
  const { run, pending } = useGenesisAction();

  const save = (item: CatalogueItem, what: 'stock' | 'price', body: Record<string, number>) =>
    run(async () => {
      await genesis(`/catalogue/${encodeURIComponent(item.sku)}/${what}`, { method: 'PUT', body });
      toast.success(`${item.product} ${item.size}: ${what} updated`);
      reload();
    });

  const syncWebsite = () =>
    run(async () => {
      await genesis('/channels/website/sync', { method: 'POST' });
      toast.success('Website sync started. Refresh in a minute.');
    });

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const found = new Map<string, CatalogueItem[]>();
    for (const item of data?.items ?? []) {
      const text = `${item.product} ${item.sku} ${item.category} ${item.size}`.toLowerCase();
      if (needle && !text.includes(needle)) continue;
      found.set(item.category, [...(found.get(item.category) ?? []), item]);
    }
    return [...found];
  }, [data, q]);

  const website = data?.master === 'website' ? data : null;

  return (
    <>
      <PageHeader
        title="Catalogue"
        subtitle="The products, prices and stock the WhatsApp agent sells from"
        actions={
          website && (
            <div className="flex gap-2">
              {can('oms:users') && (
                <Button variant="outline" disabled={pending} onClick={() => void syncWebsite()}>
                  <RefreshCw /> Sync now
                </Button>
              )}
              {/^https?:\/\//.test(website.website_admin_url) && (
                <a
                  href={website.website_admin_url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: 'outline' })}
                >
                  Edit on website <ExternalLink />
                </a>
              )}
            </div>
          )
        }
      />

      {website && (
        <div className="mb-4 rounded-2xl border border-border bg-card shadow-card px-4 py-3 text-sm">
          <p className="font-medium">Managed on {hostOf(website.website_admin_url)}</p>
          <p className="mt-0.5 text-muted-foreground">
            Change prices and stock there. Genesis reads them every {website.website_sync.every_minutes}{' '}
            minutes (last read: {ago(website.website_sync.last_sync_at)}).
          </p>
          {website.website_sync.last_error && (
            <p className="mt-2 text-destructive">{website.website_sync.last_error}</p>
          )}
        </div>
      )}

      <div className="relative mb-4 max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-8"
          aria-label="Search the catalogue"
          placeholder="Product, size or SKU"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <Skeleton className="h-72" />}
      {data && groups.length === 0 && (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {q ? 'No products match your search.' : 'There are no products yet.'}
        </p>
      )}
      <div className="space-y-6">
        {groups.map(([category, items]) => (
          <section key={category} aria-label={category}>
            <h3 className="mb-2 text-sm font-semibold capitalize">{category}</h3>
            <TableFrame>
              {/* Fixed columns, so every category's table lines up with the next. */}
              <Table className="min-w-[720px] table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[34%]">Product</TableHead>
                    <TableHead className="text-right">Available</TableHead>
                    <TableHead className="text-right">Held for orders</TableHead>
                    <TableHead className="text-right">In stock</TableHead>
                    <TableHead className="w-[20%] text-right">Price</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((i) => (
                    <TableRow key={i.sku} className={cn(!i.active && 'opacity-60')}>
                      <TableCell className="whitespace-normal">
                        <div className="font-medium">
                          {i.product} <span className="font-normal text-muted-foreground">{i.size}</span>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {i.sku}
                          {!i.active && ' · not for sale'}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <span className="inline-flex items-center gap-2">
                          {i.active && i.available <= LOW_STOCK && (
                            <ToneBadge tone={i.available <= 0 ? 'critical' : 'warning'}>
                              {i.available <= 0 ? 'Out' : 'Low'}
                            </ToneBadge>
                          )}
                          <span className="font-semibold">{i.available}</span>
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">
                        {i.reserved}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {data?.can_edit_stock ? (
                          <NumberCell
                            label={`Stock of ${i.product} ${i.size}`}
                            value={String(i.on_hand)}
                            parse={parseStock}
                            invalid="Enter stock as a whole number"
                            busy={pending}
                            onSave={(on_hand) => save(i, 'stock', { on_hand })}
                          />
                        ) : (
                          i.on_hand
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {data?.can_edit_price ? (
                          <NumberCell
                            label={`Price of ${i.product} ${i.size} in rupees`}
                            prefix="₹"
                            value={String(i.price.paise / 100)}
                            parse={(text) => toPaise(text) || null}
                            invalid="Enter a price above zero, like 300 or 299.50"
                            busy={pending}
                            onSave={(price_paise) => save(i, 'price', { price_paise })}
                          />
                        ) : (
                          i.price.display
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          </section>
        ))}
      </div>
    </>
  );
}

'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useGenesis, useGenesisQuery } from '@/hooks/use-genesis';
import { orderHref } from '@/lib/genesis/client';
import { CHANNEL_LABELS, channelLabel, dateTime } from '@/lib/genesis/format';
import type { OrderList } from '@/lib/genesis/types';
import { cn } from '@/lib/utils';
import { ErrorNote, PageHeader, Skeleton, StatusBadge, TableFrame } from './parts';

const STATUSES = [
  { label: 'All statuses', value: 'all' },
  { label: 'Awaiting payment', value: 'AWAITING_PAYMENT,PAYMENT_VERIFICATION_PENDING' },
  { label: 'To process', value: 'PAID,ORDER_CONFIRMED,PROCESSING,PACKED' },
  { label: 'Ready to dispatch', value: 'READY_TO_DISPATCH' },
  { label: 'In shipping', value: 'DISPATCHED,IN_TRANSIT,OUT_FOR_DELIVERY' },
  { label: 'Delivered', value: 'DELIVERED' },
  { label: 'On hold or exception', value: 'ON_HOLD,EXCEPTION' },
  { label: 'Cancelled', value: 'CANCELLED' },
  { label: 'Returns', value: 'RETURN_REQUESTED,RETURNED,REFUND_PENDING,REFUNDED' },
];
const PAGE_SIZE = 25;

export function Orders() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useGenesis();
  const status = params.get('status') ?? 'all';
  const channel = params.get('channel') ?? 'all';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);

  function update(next: Record<string, string | null>) {
    const merged = new URLSearchParams(params);
    if (!('page' in next)) merged.delete('page');
    for (const [key, value] of Object.entries(next)) {
      if (!value || value === 'all') merged.delete(key);
      else merged.set(key, value);
    }
    router.replace(`/genesis/orders${merged.size ? `?${merged}` : ''}`, { scroll: false });
  }

  const query = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
  if (status !== 'all') query.set('status', status);
  if (channel !== 'all') query.set('channel', channel);
  if (q) query.set('q', q);
  const { data, error, loading, reload } = useGenesisQuery<OrderList>(`/orders?${query}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle={data ? `${data.total} ${data.total === 1 ? 'order' : 'orders'}` : undefined}
        actions={
          can('oms:write') && (
            <Link href="/genesis/orders/new" className={buttonVariants({ size: 'lg' })}>
              <Plus /> New order
            </Link>
          )
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <form
          key={q} // a search arriving from a link or Back resets the box
          role="search"
          className="relative w-full sm:w-auto sm:min-w-56 sm:flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: String(new FormData(e.currentTarget).get('q') ?? '').trim() || null });
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            name="q"
            defaultValue={q}
            className="pl-8"
            aria-label="Search orders"
            placeholder="Order number, customer name or phone"
          />
        </form>
        <Select
          value={STATUSES.some((s) => s.value === status) ? status : 'all'}
          onValueChange={(v) => update({ status: v })}
        >
          <SelectTrigger className="flex-1 sm:w-48 sm:flex-none" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={channel} onValueChange={(v) => update({ channel: v })}>
          <SelectTrigger className="flex-1 sm:w-40 sm:flex-none" aria-label="Channel">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All channels</SelectItem>
            {Object.entries(CHANNEL_LABELS).map(([code, label]) => (
              <SelectItem key={code} value={code}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <Skeleton className="h-72" />}
      {data && (
        <TableFrame>
          <Table aria-busy={loading} className={cn(loading && 'opacity-60')}>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Placed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.orders.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    {status !== 'all' || channel !== 'all' || q
                      ? 'No orders match. Try another filter or search.'
                      : 'No orders yet.'}
                  </TableCell>
                </TableRow>
              )}
              {data.orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <Link
                      href={orderHref(o.id)}
                      className="font-medium text-primary tabular-nums hover:underline"
                    >
                      {o.id}
                    </Link>
                    {o.external_order_id && (
                      <div className="text-xs text-muted-foreground">#{o.external_order_id}</div>
                    )}
                    {/* On a phone the status column is scrolled out of view. */}
                    <div className="mt-1 sm:hidden">
                      <StatusBadge status={o.oms_status} />
                    </div>
                  </TableCell>
                  <TableCell>
                    <div>{o.customer.name || 'No name'}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">{o.customer.phone}</div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <StatusBadge status={o.oms_status} />
                    {o.external_status && (
                      <div className="mt-1 text-xs text-muted-foreground">{o.external_status}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {o.total.display}
                    <div className="text-xs text-muted-foreground">
                      {o.lines} {o.lines === 1 ? 'item' : 'items'}
                    </div>
                  </TableCell>
                  <TableCell>{channelLabel(o.channel)}</TableCell>
                  <TableCell className="text-muted-foreground">{dateTime(o.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      )}

      {data && pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-3 text-sm text-muted-foreground">
          <span>
            Page {page} of {pages}
          </span>
          <Button variant="outline" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>
            Previous
          </Button>
          <Button
            variant="outline"
            disabled={page >= pages}
            onClick={() => update({ page: String(page + 1) })}
          >
            Next
          </Button>
        </div>
      )}
    </>
  );
}

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useGenesis, useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis, orderPath } from '@/lib/genesis/client';
import { channelLabel, dateTime, SOURCE_LABELS, statusLabel } from '@/lib/genesis/format';
import type { OrderDetail as Order } from '@/lib/genesis/types';
import { InvoiceCard } from './invoice-card';
import { PrintLabel } from './print-label';
import { AmountRow, ErrorNote, Skeleton, StatusBadge } from './parts';
import { PaymentsCard } from './payments-card';
import { ShipmentCard } from './shipment-card';

export function OrderDetail({ orderId }: { orderId: string }) {
  const { can } = useGenesis();
  const { data, error, reload } = useGenesisQuery<Order>(orderPath(orderId));
  const canWrite = can('oms:write');
  // Moving between orders: never show the previous one under this address.
  const o = data?.id === orderId ? data : null;

  return (
    <>
      <Link
        href="/genesis/orders"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="size-4" /> Orders
      </Link>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!o && !error && <Skeleton className="h-96" />}
      {o && (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-xl font-semibold tabular-nums">{o.id}</h2>
            <StatusBadge status={o.oms_status} />
            <span className="text-sm text-muted-foreground">
              {channelLabel(o.channel)}
              {o.external_order_id ? ` #${o.external_order_id}` : ''}, placed {dateTime(o.created_at)}
              {o.created_by ? ` by ${o.created_by}` : ''}
            </span>
          </div>

          <div className="grid items-start gap-5 xl:grid-cols-3">
            <div className="min-w-0 space-y-5 xl:col-span-2">
              <Items order={o} />
              <Timeline order={o} />
              <Notes order={o} canWrite={canWrite} onChange={reload} />
            </div>
            <div className="min-w-0 space-y-5">
              {canWrite && <Progress key={o.oms_status} order={o} onChange={reload} />}
              <Customer order={o} />
              <PaymentsCard order={o} onChange={reload} />
              <ShipmentCard key={JSON.stringify(o.shipment ?? null)} order={o} onChange={reload} />
              <InvoiceCard key={o.payment_status} order={o} />
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Items({ order: o }: { order: Order }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Items</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {o.items.map((it) => (
              <TableRow key={it.sku}>
                <TableCell className="whitespace-normal">
                  <div className="font-medium">
                    {it.product || it.sku}{' '}
                    {it.size && <span className="font-normal text-muted-foreground">{it.size}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">{it.sku}</div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{it.qty}</TableCell>
                <TableCell className="text-right tabular-nums">{it.unit_price.display}</TableCell>
                <TableCell className="text-right tabular-nums">{it.line_total.display}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="mt-4 ml-auto w-full max-w-64 space-y-1.5 pr-2">
          <AmountRow label="Subtotal" value={o.totals.subtotal.display} />
          {!!o.totals.discount?.paise && (
            <AmountRow label="Discount" value={`−${o.totals.discount.display}`} />
          )}
          <AmountRow label="Delivery" value={o.totals.shipping.paise ? o.totals.shipping.display : 'Free'} />
          <AmountRow strong label="Total" value={o.totals.total.display} />
        </div>
      </CardContent>
    </Card>
  );
}

function Timeline({ order: o }: { order: Order }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Timeline</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {o.timeline.map((t, i) => (
            <li key={i}>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={t.to_status} />
                <span className="text-xs text-muted-foreground">{dateTime(t.at)}</span>
              </div>
              <p className="mt-1 text-muted-foreground">
                {SOURCE_LABELS[t.source] ?? t.source}
                {t.actor ? ` · ${t.actor}` : ''}
                {t.external_status ? ` · channel says “${t.external_status}”` : ''}
                {t.note ? `: ${t.note}` : ''}
              </p>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function Notes({ order: o, canWrite, onChange }: { order: Order; canWrite: boolean; onChange: () => void }) {
  const [text, setText] = useState('');
  const { run, pending } = useGenesisAction();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Internal notes</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {canWrite && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              void run(async () => {
                await genesis(`${orderPath(o.id)}/notes`, { method: 'POST', body: { text: text.trim() } });
                setText('');
                onChange();
              });
            }}
          >
            <Textarea
              aria-label="New note"
              placeholder="Only staff see this"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!text.trim() || pending}>
              Add note
            </Button>
          </form>
        )}
        {o.notes.length === 0 && <p className="text-muted-foreground">No notes yet.</p>}
        {o.notes.map((n) => (
          <div key={n.id} className="rounded-lg bg-muted/60 p-3">
            <p className="break-words whitespace-pre-wrap">{n.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {n.author}, {dateTime(n.at)}
            </p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Progress({ order: o, onChange }: { order: Order; onChange: () => void }) {
  const [next, setNext] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [assignee, setAssignee] = useState(o.assigned_to ?? '');
  const { run, pending } = useGenesisAction();

  const move = (to: string) =>
    run(async () => {
      await genesis(`${orderPath(o.id)}/status`, {
        method: 'POST',
        body: { to_status: to, note: note.trim() || null },
      });
      toast.success(`Moved to ${statusLabel(to)}`);
      onChange();
    });
  const assign = () =>
    run(async () => {
      await genesis(`${orderPath(o.id)}/assign`, {
        method: 'POST',
        body: { assigned_to: assignee.trim() || null },
      });
      toast.success(assignee.trim() ? `Assigned to ${assignee.trim()}` : 'Assignment removed');
      onChange();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Update order</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {o.next_statuses.length === 0 ? (
          <p className="text-muted-foreground">
            {o.payment_status === 'pending_payment'
              ? 'Waiting for payment. The order moves on when the customer pays, or when a payment is recorded below.'
              : 'There is no next step from this status.'}
          </p>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (next) void move(next);
            }}
          >
            <Select value={next} onValueChange={setNext}>
              <SelectTrigger className="w-full" aria-label="Next status">
                <SelectValue placeholder="Move to…" />
              </SelectTrigger>
              <SelectContent>
                {o.next_statuses.map((s) => (
                  <SelectItem key={s} value={s}>
                    {statusLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label="Note for the timeline"
              placeholder="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button type="submit" className="w-full" disabled={!next || pending}>
              Update status
            </Button>
          </form>
        )}
        <form
          className="flex gap-2 border-t border-border pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void assign();
          }}
        >
          <Input
            aria-label="Assigned to"
            placeholder="Assign to a staff member"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={assignee.trim() === (o.assigned_to ?? '') || pending}
          >
            Assign
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Customer({ order: o }: { order: Order }) {
  const a = o.shipping_address;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Customer</CardTitle>
        {a && (
          <CardAction>
            <PrintLabel order={o} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <div>
          <div className="font-medium">{o.customer.name || 'No name'}</div>
          <div className="text-muted-foreground tabular-nums">{o.customer.phone ?? 'No phone number'}</div>
        </div>
        {a ? (
          <address className="border-t border-border pt-3 not-italic">
            {a.name && <div>{a.name}</div>}
            <div>{a.line1}</div>
            {a.line2 && <div>{a.line2}</div>}
            <div>
              {a.city} {a.pincode}
            </div>
          </address>
        ) : (
          <p className="text-muted-foreground">No delivery address.</p>
        )}
      </CardContent>
    </Card>
  );
}

'use client';

import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useGenesis, useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis, orderPath } from '@/lib/genesis/client';
import { dateTime } from '@/lib/genesis/format';
import type { Courier, OrderDetail } from '@/lib/genesis/types';
import { Field, ToneBadge } from './parts';

const CAN_DISPATCH_FROM = new Set([
  'PAID',
  'ORDER_CONFIRMED',
  'PROCESSING',
  'PACKED',
  'READY_TO_DISPATCH',
  'ON_HOLD',
]);

type SaveResult = { dispatched: boolean; notified: boolean; mocked?: boolean; notify_error?: string };

export function ShipmentCard({ order: o, onChange }: { order: OrderDetail; onChange: () => void }) {
  const { can } = useGenesis();
  const [editing, setEditing] = useState(false);
  const s = o.shipment?.tracking_id ? o.shipment : null;
  const canWrite = can('oms:write');

  return (
    <Card>
      <CardHeader>
        <CardTitle>Shipment</CardTitle>
        <CardAction>
          <ToneBadge tone={s ? 'good' : 'neutral'}>{s ? 'Tracking added' : 'Not shipped'}</ToneBadge>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {s && !editing && (
          <>
            <div>
              <div className="font-medium">{s.courier_name}</div>
              <div className="break-words tabular-nums">{s.tracking_id}</div>
              {s.shipped_at && <div className="text-xs text-muted-foreground">Shipped {dateTime(s.shipped_at)}</div>}
            </div>
            <div className="flex gap-2">
              {s.tracking_url && /^https?:\/\//.test(s.tracking_url) && (
                <a
                  href={s.tracking_url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: 'outline', className: 'flex-1' })}
                >
                  <ExternalLink /> Track
                </a>
              )}
              {canWrite && (
                <Button variant="outline" className="flex-1" onClick={() => setEditing(true)}>
                  Edit
                </Button>
              )}
            </div>
          </>
        )}
        {!s && !editing && (
          <>
            <p className="text-muted-foreground">No courier or tracking number yet.</p>
            {canWrite && (
              <Button variant="outline" className="w-full" onClick={() => setEditing(true)}>
                Add tracking
              </Button>
            )}
          </>
        )}
        {editing && (
          <ShipmentForm
            order={o}
            onCancel={() => setEditing(false)}
            onDone={() => {
              setEditing(false);
              onChange();
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}

function ShipmentForm({
  order: o,
  onCancel,
  onDone,
}: {
  order: OrderDetail;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { data } = useGenesisQuery<{ couriers: Courier[] }>('/couriers');
  const couriers = data?.couriers ?? [];
  const [picked, setPicked] = useState(o.shipment?.courier ?? null);
  const courier = picked ?? couriers[0]?.code ?? null;
  const [trackingId, setTrackingId] = useState(o.shipment?.tracking_id ?? '');
  const [link, setLink] = useState(o.shipment?.custom_tracking_url ?? '');
  const [dispatch, setDispatch] = useState(true);
  const [notify, setNotify] = useState(true);
  const [message, setMessage] = useState('');
  const { run, pending } = useGenesisAction();

  const paid = o.payment_status === 'paid';
  const canDispatch = paid && CAN_DISPATCH_FROM.has(o.oms_status);
  const tell = notify && !!o.customer.phone;
  const ok = !!courier && trackingId.trim().length >= 3;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        void run(async () => {
          const r = await genesis<SaveResult>(`${orderPath(o.id)}/shipment`, {
            method: 'POST',
            body: {
              courier,
              tracking_id: trackingId.trim(),
              tracking_url: link.trim() || null,
              mark_dispatched: canDispatch && dispatch,
              notify_customer: tell,
              message: message.trim() || null,
            },
          });
          const saved = r.dispatched ? 'Order dispatched' : 'Tracking saved';
          if (!tell) toast.success(saved);
          else if (!r.notified) {
            toast.warning(`${saved}, but the customer was not told: ${r.notify_error ?? 'unknown error'}`);
          } else if (r.mocked) toast.info(`${saved}. WhatsApp is in test mode, so nothing was sent.`);
          else toast.success(`${saved} and the customer was told on WhatsApp`);
          onDone();
        });
      }}
    >
      <div className="space-y-1">
        <span className="text-xs font-medium text-muted-foreground">Courier</span>
        <Select value={courier} onValueChange={setPicked}>
          <SelectTrigger className="w-full" aria-label="Courier">
            <SelectValue placeholder="Choose a courier" />
          </SelectTrigger>
          <SelectContent>
            {couriers.map((c) => (
              <SelectItem key={c.code} value={c.code}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Field label="Tracking number">
        <Input value={trackingId} onChange={(e) => setTrackingId(e.target.value)} />
      </Field>
      <Field label="Tracking link (optional)" hint="Only if the courier's normal link doesn't work.">
        <Input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
      </Field>
      {canDispatch ? (
        <label className="flex items-center gap-2">
          <Checkbox checked={dispatch} onCheckedChange={(on) => setDispatch(on === true)} />
          Mark the order as dispatched
        </label>
      ) : (
        !paid && (
          <p className="text-xs text-muted-foreground">
            The order isn&apos;t paid, so this saves the tracking without dispatching it.
          </p>
        )
      )}
      {o.customer.phone && (
        <label className="flex items-center gap-2">
          <Checkbox checked={notify} onCheckedChange={(on) => setNotify(on === true)} />
          Send the tracking on WhatsApp
        </label>
      )}
      {tell && (
        <Textarea
          rows={3}
          aria-label="Message with the tracking"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Leave empty for the standard message with courier, number and link"
        />
      )}
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" disabled={!ok || pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  );
}

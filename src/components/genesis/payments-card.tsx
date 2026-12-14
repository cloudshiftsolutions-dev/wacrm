'use client';

import { useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useGenesis, useGenesisAction } from '@/hooks/use-genesis';
import { genesis, orderPath } from '@/lib/genesis/client';
import { dateTime, statusLabel, toPaise } from '@/lib/genesis/format';
import type { OrderDetail, PaymentLinkResult } from '@/lib/genesis/types';
import { Field, ToneBadge } from './parts';

const METHODS = [
  { code: 'upi', label: 'UPI', refRequired: true, refLabel: 'UPI transaction ID (UTR)' },
  { code: 'cash', label: 'Cash', refRequired: false, refLabel: 'Receipt number (optional)' },
  { code: 'bank_transfer', label: 'Bank transfer', refRequired: true, refLabel: 'Bank reference (UTR)' },
  { code: 'other', label: 'Other', refRequired: false, refLabel: 'Reference (optional)' },
];

type Payment = OrderDetail['payments'][number];

function paymentLabel(p: Payment): string {
  if (p.kind === 'offline') return METHODS.find((m) => m.code === p.method)?.label ?? 'Offline';
  return p.kind === 'qr' ? 'UPI QR' : 'Payment link';
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error('Could not copy. Select the text and copy it yourself.');
  }
}

export function PaymentsCard({ order: o, onChange }: { order: OrderDetail; onChange: () => void }) {
  const { can } = useGenesis();
  const [form, setForm] = useState<'link' | 'record' | null>(null);
  const [now] = useState(() => Date.now());
  const unpaid = o.payment_status === 'pending_payment' || o.payment_status === 'expired';
  const held = !o.reserved_until || new Date(o.reserved_until).getTime() > now;
  const canLink =
    can('oms:write') && o.payment_status === 'pending_payment' && held && !!o.customer.phone;
  const canRecord = can('oms:payments') && unpaid;
  const hasOpenLink = o.payments.some((p) => p.kind === 'link' && p.status === 'created');
  const done = () => {
    setForm(null);
    onChange();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Payment</CardTitle>
        <CardAction>
          {o.payment_status === 'paid' ? (
            <ToneBadge tone="good">Paid</ToneBadge>
          ) : (
            unpaid && (
              <ToneBadge tone="warning">{o.payment_status === 'expired' ? 'Expired' : 'Unpaid'}</ToneBadge>
            )
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {o.paid_at && <p className="text-muted-foreground">Paid {dateTime(o.paid_at)}</p>}
        {o.payment_status === 'pending_payment' && o.reserved_until && (
          <p className="text-muted-foreground">Stock is held until {dateTime(o.reserved_until)}</p>
        )}
        {o.payments.length === 0 && <p className="text-muted-foreground">No payment has been requested.</p>}
        <ul className="divide-y divide-border">
          {o.payments.map((p) => (
            <li key={p.id} className="py-2.5 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{paymentLabel(p)}</span>
                <span className="tabular-nums">{p.amount.display}</span>
              </div>
              <div className="text-xs break-words text-muted-foreground">
                {p.status === 'created' ? 'Waiting for the customer' : statusLabel(p.status)}
                {p.reference ? ` · Ref ${p.reference}` : ''}
                {p.gateway_payment_id ? ` · ${p.gateway_payment_id}` : ''}
                {p.recorded_by ? ` · recorded by ${p.recorded_by}` : ''}
              </div>
              {p.short_url && p.status === 'created' && (
                <div className="mt-1 flex gap-1">
                  <a
                    href={p.short_url}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonVariants({ variant: 'outline', size: 'xs' })}
                  >
                    <ExternalLink /> Open
                  </a>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => void copy(p.short_url ?? '', 'Payment link copied')}
                  >
                    <Copy /> Copy link
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>

        {form === null && (canLink || canRecord) && (
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            {canLink && (
              <Button variant="outline" className="flex-1" onClick={() => setForm('link')}>
                {hasOpenLink ? 'Resend link' : 'Send payment link'}
              </Button>
            )}
            {canRecord && (
              <Button variant="outline" className="flex-1" onClick={() => setForm('record')}>
                Record payment
              </Button>
            )}
          </div>
        )}
        {form === 'link' && <LinkForm order={o} onCancel={() => setForm(null)} onDone={done} />}
        {form === 'record' && <RecordForm order={o} onCancel={() => setForm(null)} onDone={done} />}
      </CardContent>
    </Card>
  );
}

type FormProps = { order: OrderDetail; onCancel: () => void; onDone: () => void };

function LinkForm({ order: o, onCancel, onDone }: FormProps) {
  const [message, setMessage] = useState('');
  const { run, pending } = useGenesisAction();
  return (
    <form
      className="space-y-3 border-t border-border pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const r = await genesis<PaymentLinkResult>(`${orderPath(o.id)}/payment-link`, {
            method: 'POST',
            body: { send: true, message: message.trim() || null },
          });
          if (!r.sent) toast.warning(r.send_error ?? 'The link was created but not sent');
          else if (r.mocked) toast.info('Link created. WhatsApp is in test mode, so nothing was sent.');
          else toast.success('Payment link sent on WhatsApp');
          onDone();
        });
      }}
    >
      <Field label={`WhatsApp message to ${o.customer.phone}`}>
        <Textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Leave empty for the standard message with items, total and link"
        />
      </Field>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" disabled={pending}>
          {pending ? 'Sending…' : 'Send link'}
        </Button>
      </div>
    </form>
  );
}

function RecordForm({ order: o, onCancel, onDone }: FormProps) {
  const total = o.totals.total;
  const [code, setCode] = useState('upi');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState((total.paise / 100).toFixed(2));
  const [note, setNote] = useState('');
  const { run, pending } = useGenesisAction();
  const method = METHODS.find((m) => m.code === code) ?? METHODS[0];
  const amountOk = toPaise(amount) === total.paise;
  const ok = amountOk && (!method.refRequired || reference.trim() !== '');

  return (
    <form
      className="space-y-3 border-t border-border pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        void run(async () => {
          const r = await genesis<{ stock_short: string[] }>(`${orderPath(o.id)}/record-payment`, {
            method: 'POST',
            body: {
              method: code,
              reference: reference.trim() || null,
              amount_paise: total.paise,
              note: note.trim() || null,
            },
          });
          toast.success('Payment recorded. The order is paid.');
          if (r.stock_short?.length) {
            toast.warning(`Not enough stock for ${r.stock_short.join(', ')}. Check the catalogue.`);
          }
          onDone();
        });
      }}
    >
      <p className="text-muted-foreground">
        For money received outside Razorpay. The order becomes paid and any open link is cancelled.
      </p>
      <div className="space-y-1">
        <span className="text-xs font-medium text-muted-foreground">Method</span>
        <Select value={code} onValueChange={(v) => v && setCode(v)}>
          <SelectTrigger className="w-full" aria-label="Payment method">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {METHODS.map((m) => (
              <SelectItem key={m.code} value={m.code}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Field label={method.refLabel}>
        <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={128} />
      </Field>
      <Field
        label="Amount received (₹)"
        error={amountOk ? null : `It must match the order total, ${total.display}`}
      >
        <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
      </Field>
      <Field label="Note (optional)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" disabled={!ok || pending}>
          {pending ? 'Saving…' : 'Mark as paid'}
        </Button>
      </div>
    </form>
  );
}

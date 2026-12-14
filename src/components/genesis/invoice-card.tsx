'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useGenesis, useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis, genesisBlob, orderPath } from '@/lib/genesis/client';
import { dateTime } from '@/lib/genesis/format';
import type { InvoiceSummary, OrderDetail } from '@/lib/genesis/types';
import { AmountRow, ErrorNote, Field, Skeleton, ToneBadge } from './parts';

export function InvoiceCard({ order: o }: { order: OrderDetail }) {
  const { can } = useGenesis();
  const path = `${orderPath(o.id)}/invoice`;
  const { data: inv, error, reload } = useGenesisQuery<InvoiceSummary>(path);
  const pdf = useGenesisAction();
  const send = useGenesisAction();
  const [preview, setPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const openPreview = () =>
    pdf.run(async () => setPreview(URL.createObjectURL(await genesisBlob(`${path}.pdf`))));

  const download = () =>
    pdf.run(async () => {
      const url = URL.createObjectURL(await genesisBlob(`${path}.pdf`));
      const a = document.createElement('a');
      a.href = url;
      a.download = inv?.file_name || `Draft-${o.id}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });

  const issue = () =>
    send.run(async () => {
      try {
        const r = await genesis<{ number: string; mocked: boolean }>(`${path}/send`, {
          method: 'POST',
          body: { message: message.trim() || null },
        });
        if (r.mocked) toast.info(`Invoice ${r.number} issued. WhatsApp is in test mode, so nothing was sent.`);
        else toast.success(`Invoice ${r.number} sent on WhatsApp`);
        setSending(false);
        setMessage('');
      } finally {
        reload(); // a failed send may still have issued the number
      }
    });

  const blocked = !inv
    ? null
    : inv.missing_config.length > 0
      ? `Genesis is missing these invoice details: ${inv.missing_config.join(', ')}`
      : !inv.can_issue
        ? 'You can send the invoice once the order is paid.'
        : !o.customer.phone
          ? 'The customer has no phone number.'
          : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>GST invoice</CardTitle>
        {inv && (
          <CardAction>
            <ToneBadge tone={inv.issued ? 'good' : 'neutral'}>{inv.issued ? 'Issued' : 'Not issued'}</ToneBadge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <ErrorNote message={error} onRetry={reload} />}
        {!inv && !error && <Skeleton className="h-24" />}
        {inv && (
          <>
            {inv.issued && (
              <div>
                <div className="font-medium">{inv.number}</div>
                <div className="text-xs text-muted-foreground">
                  Issued {dateTime(inv.issued_at)}
                  {inv.issued_by ? ` by ${inv.issued_by}` : ''}
                </div>
                {inv.sent_at && (
                  <div className="text-xs text-muted-foreground">
                    Sent {dateTime(inv.sent_at)}
                    {inv.sent_count > 1 ? `, ${inv.sent_count} times in all` : ''}
                  </div>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <AmountRow label="Taxable value" value={inv.totals.taxable.display} />
              <AmountRow label={`GST ${inv.gst_rate}%, included`} value={inv.totals.tax.display} />
              <AmountRow strong label="Invoice total" value={inv.totals.total.display} />
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                disabled={pdf.pending}
                onClick={() => void openPreview()}
              >
                Preview
              </Button>
              <Button variant="outline" className="flex-1" disabled={pdf.pending} onClick={() => void download()}>
                Download
              </Button>
            </div>
            {can('oms:invoices') && (
              <>
                <Button className="w-full" disabled={!!blocked} onClick={() => setSending(true)}>
                  {inv.issued ? 'Send again' : 'Issue and send'}
                </Button>
                {blocked && <p className="text-xs text-muted-foreground">{blocked}</p>}
              </>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="flex h-[90vh] flex-col sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{inv?.issued ? `Invoice ${inv.number}` : 'Draft invoice'}</DialogTitle>
            <DialogDescription>
              {inv?.issued
                ? 'This is the invoice the customer receives.'
                : 'The invoice number is added when you send it.'}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <iframe title="Invoice" src={preview} className="min-h-0 w-full flex-1 rounded-lg bg-white" />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={sending} onOpenChange={(open) => !send.pending && setSending(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{inv?.issued ? `Send invoice ${inv.number} again?` : 'Issue and send the invoice?'}</DialogTitle>
            <DialogDescription>
              The PDF goes to {o.customer.name || 'the customer'} on WhatsApp ({o.customer.phone}).
              {!inv?.issued && ' This uses the next invoice number and cannot be undone.'}
            </DialogDescription>
          </DialogHeader>
          <Field label="Message with the PDF">
            <Textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Leave empty for the standard thank-you message"
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" disabled={send.pending} onClick={() => setSending(false)}>
              Cancel
            </Button>
            <Button disabled={send.pending} onClick={() => void issue()}>
              {send.pending ? 'Sending…' : inv?.issued ? 'Send again' : 'Issue and send'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

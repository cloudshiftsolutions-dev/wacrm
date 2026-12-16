'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Minus, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useGenesis, useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis, orderHref } from '@/lib/genesis/client';
import { isIndianMobile, toPaise } from '@/lib/genesis/format';
import type { Catalogue, CreatedOrder, Quote } from '@/lib/genesis/types';
import { cn } from '@/lib/utils';
import { AmountRow, ErrorNote, Field, PageHeader } from './parts';

type Line = { sku: string; qty: number };
const MAX_QTY = 1000;
const NO_ADDRESS = { name: '', line1: '', line2: '', city: '', pincode: '' };

const clampQty = (n: number) => Math.max(0, Math.min(MAX_QTY, Math.floor(n) || 0));

function useDebounced(value: string, ms = 350): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function NewOrder() {
  const router = useRouter();
  const { can } = useGenesis();
  const { data: catalogue, error: catalogueError, reload } = useGenesisQuery<Catalogue>('/catalogue');
  const { run, pending } = useGenesisAction();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [withAddress, setWithAddress] = useState(true);
  const [addr, setAddr] = useState(NO_ADDRESS);
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState('');
  const [discountType, setDiscountType] = useState<'amount' | 'percent'>('amount');
  const [discount, setDiscount] = useState('');
  /** null = the shop's standard delivery charge */
  const [delivery, setDelivery] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sendLink, setSendLink] = useState(true);
  const [message, setMessage] = useState('');

  const items = useMemo(() => catalogue?.items.filter((i) => i.active) ?? [], [catalogue]);
  const needle = search.trim().toLowerCase();
  const matches = needle
    ? items
        .filter((i) => `${i.product} ${i.size} ${i.sku} ${i.category}`.toLowerCase().includes(needle))
        .slice(0, 8)
    : [];

  const discountPaise = discount.trim() ? toPaise(discount) : 0;
  const discountOk =
    discountPaise !== null && (discountType === 'amount' || discountPaise <= 100 * 100);
  const deliveryPaise = delivery === null ? null : toPaise(delivery);
  const deliveryOk = delivery === null || deliveryPaise !== null;
  const ordered = lines.filter((l) => l.qty > 0);

  const draft = {
    items: ordered,
    // Genesis takes the discount in rupees or as a percentage.
    discount: discountOk && discountPaise ? { type: discountType, value: discountPaise / 100 } : null,
    shipping_paise: deliveryPaise,
  };
  const draftKey = JSON.stringify(draft);
  const settledKey = useDebounced(draftKey);
  const canQuote = ordered.length > 0 && discountOk && deliveryOk;
  const {
    data: lastQuote,
    error: quoteError,
    loading: quoting,
  } = useGenesisQuery<Quote>(canQuote && settledKey === draftKey ? '/orders/quote' : null, {
    body: settledKey,
  });
  const quote = canQuote ? lastQuote : null;
  // Only a price worked out for exactly what is on screen may be submitted.
  const fresh = canQuote && settledKey === draftKey && !quoting && !quoteError;

  function add(sku: string) {
    setLines((ls) =>
      ls.some((l) => l.sku === sku)
        ? ls.map((l) => (l.sku === sku ? { ...l, qty: clampQty(l.qty + 1) } : l))
        : [...ls, { sku, qty: 1 }]
    );
    setSearch('');
  }
  const setQty = (sku: string, qty: number) =>
    setLines((ls) => ls.map((l) => (l.sku === sku ? { ...l, qty: clampQty(qty) } : l)));

  const phoneOk = isIndianMobile(phone);
  const addrOk =
    !withAddress ||
    (addr.line1.trim().length >= 3 && addr.city.trim().length >= 2 && /^\d{6}$/.test(addr.pincode));

  const todo =
    ordered.length === 0
      ? 'Add at least one item.'
      : name.trim().length < 2 || !phoneOk
        ? "Enter the customer's name and WhatsApp number."
        : !addrOk
          ? 'Complete the address, or untick delivery.'
          : !discountOk
            ? 'Check the discount.'
            : !deliveryOk
              ? 'Check the delivery fee.'
              : quoteError
                ? 'The total could not be worked out.'
                : !fresh
                  ? 'Updating the total…'
                  : !quote?.ok
                    ? 'Fix the items marked in red.'
                    : null;

  function create() {
    void run(async () => {
      const r = await genesis<CreatedOrder>('/orders', {
        method: 'POST',
        body: {
          ...draft,
          customer: { name: name.trim(), phone: phone.trim() },
          address: withAddress
            ? {
                name: addr.name.trim() || null,
                line1: addr.line1.trim(),
                line2: addr.line2.trim() || null,
                city: addr.city.trim(),
                pincode: addr.pincode,
              }
            : null,
          note: note.trim() || null,
          send_payment_link: sendLink,
          message: message.trim() || null,
        },
      });
      const link = r.payment_link;
      if (!sendLink) toast.success(`Order ${r.id} created for ${r.total.display}`);
      else if (link?.sent) {
        toast.success(
          link.mocked
            ? `Order ${r.id} created. WhatsApp is in test mode, so nothing was sent.`
            : `Order ${r.id} created and payment link sent`
        );
      } else {
        toast.warning(
          `Order ${r.id} created, but the payment link was not sent: ${link?.send_error ?? 'unknown error'}`
        );
      }
      router.push(orderHref(r.id));
    });
  }

  if (!can('oms:write')) return <ErrorNote message="Your role can't create orders." />;

  return (
    <>
      <Link
        href="/genesis/orders"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="size-4" /> Orders
      </Link>
      <PageHeader
        title="New order"
        subtitle="For phone, bulk and offline orders. Stock is held while you wait for payment."
      />
      {catalogueError && <ErrorNote message={catalogueError} onRetry={reload} />}

      <form
        className="grid items-start gap-5 xl:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!todo) create();
        }}
      >
        <div className="space-y-5 xl:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Customer</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Person or company" />
              </Field>
              <Field
                label="WhatsApp number"
                error={phone && !phoneOk ? 'Enter a 10-digit Indian mobile number' : null}
              >
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="98400 12345"
                  inputMode="tel"
                />
              </Field>
              <label className="flex w-fit items-center gap-2 sm:col-span-2">
                <Checkbox checked={withAddress} onCheckedChange={(on) => setWithAddress(on === true)} />
                Deliver to an address
              </label>
              {withAddress && (
                <>
                  <Field label="Recipient (optional)">
                    <Input
                      value={addr.name}
                      onChange={(e) => setAddr({ ...addr, name: e.target.value })}
                      placeholder="Same as customer"
                    />
                  </Field>
                  <Field label="Address line 1">
                    <Input
                      value={addr.line1}
                      onChange={(e) => setAddr({ ...addr, line1: e.target.value })}
                      placeholder="Door number, street"
                    />
                  </Field>
                  <Field label="Address line 2 (optional)">
                    <Input
                      value={addr.line2}
                      onChange={(e) => setAddr({ ...addr, line2: e.target.value })}
                      placeholder="Area, landmark"
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="City">
                      <Input value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
                    </Field>
                    <Field label="Pincode">
                      <Input
                        value={addr.pincode}
                        onChange={(e) =>
                          setAddr({ ...addr, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })
                        }
                        inputMode="numeric"
                      />
                    </Field>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* overflow-visible: the search results hang below the card's edge */}
          <Card className="overflow-visible">
            <CardHeader>
              <CardTitle>Items</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-8"
                  aria-label="Find a product to add"
                  placeholder="Find a product by name, size or SKU"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setSearch('');
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    if (matches[0]) add(matches[0].sku);
                  }}
                />
                {needle && (
                  <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
                    {matches.length === 0 && (
                      <p className="px-3 py-2 text-muted-foreground">
                        {catalogue ? 'No product matches.' : 'Loading products…'}
                      </p>
                    )}
                    {matches.map((m) => (
                      <button
                        type="button"
                        key={m.sku}
                        onClick={() => add(m.sku)}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                      >
                        <span>
                          <span className="font-medium">{m.product}</span>{' '}
                          <span className="text-muted-foreground">{m.size}</span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          {m.price.display}
                          <span
                            className={cn(
                              'block text-xs',
                              m.available > 0 ? 'text-muted-foreground' : 'text-destructive'
                            )}
                          >
                            {m.available} available
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {lines.length === 0 && (
                <p className="py-4 text-center text-muted-foreground">No items yet.</p>
              )}
              <ul className="divide-y divide-border">
                {lines.map((l) => {
                  const item = items.find((i) => i.sku === l.sku);
                  const priced = quote?.lines.find((x) => x.sku === l.sku);
                  const problem = quote?.problems.find((p) => p.sku === l.sku);
                  const label = item ? `${item.product} ${item.size}` : l.sku;
                  return (
                    <li key={l.sku} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-44 flex-1">
                        <div className="font-medium">{label}</div>
                        <div className="text-xs text-muted-foreground">
                          {item?.price.display} each, {item?.available ?? 0} available
                        </div>
                        {problem && <div className="text-xs text-destructive">{problem.message}</div>}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label={`One less ${label}`}
                          disabled={l.qty <= 1}
                          onClick={() => setQty(l.sku, l.qty - 1)}
                        >
                          <Minus />
                        </Button>
                        <Input
                          className="w-16 text-center tabular-nums"
                          inputMode="numeric"
                          aria-label={`Quantity of ${label}`}
                          value={l.qty || ''}
                          onChange={(e) => setQty(l.sku, Number(e.target.value.replace(/\D/g, '')))}
                        />
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label={`One more ${label}`}
                          onClick={() => setQty(l.sku, l.qty + 1)}
                        >
                          <Plus />
                        </Button>
                      </div>
                      <div className="w-24 text-right tabular-nums">{priced?.line_total.display ?? '—'}</div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${label}`}
                        onClick={() => setLines((ls) => ls.filter((x) => x.sku !== l.sku))}
                      >
                        <Trash2 />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Internal note</CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                aria-label="Internal note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Only staff see this"
              />
            </CardContent>
          </Card>
        </div>

        <Card className="xl:sticky xl:top-0">
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-[1fr_auto] items-start gap-2">
              <Field
                label="Discount"
                error={discountOk ? null : discountType === 'percent' ? 'Enter 0 to 100' : 'Enter an amount like 50'}
              >
                <Input
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
              <Select value={discountType} onValueChange={(v) => v && setDiscountType(v)}>
                <SelectTrigger className="mt-5 w-16" aria-label="Discount in rupees or percent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="amount">₹</SelectItem>
                  <SelectItem value="percent">%</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Field
                label="Delivery fee (₹)"
                hint={delivery === null ? 'Standard rate. Type to change it.' : 'Enter 0 for free delivery.'}
                error={deliveryOk ? null : 'Enter an amount like 60'}
              >
                <Input
                  value={delivery ?? (quote ? String(quote.shipping.paise / 100) : '')}
                  onChange={(e) => setDelivery(e.target.value)}
                  inputMode="decimal"
                  placeholder="Added with the items"
                />
              </Field>
              {delivery !== null && (
                <Button variant="link" size="xs" className="px-0" onClick={() => setDelivery(null)}>
                  Use the standard rate
                </Button>
              )}
            </div>

            <div className={cn('space-y-1.5 border-t border-border pt-3', !fresh && 'opacity-60')} aria-live="polite">
              <AmountRow label="Subtotal" value={quote?.subtotal.display ?? '—'} />
              {!!quote?.discount.paise && <AmountRow label="Discount" value={`−${quote.discount.display}`} />}
              <AmountRow
                label="Delivery"
                value={quote ? (quote.shipping.paise ? quote.shipping.display : 'Free') : '—'}
              />
              <AmountRow strong label="Total" value={quote?.total.display ?? '—'} />
            </div>
            {quoteError && <p className="text-xs text-destructive">{quoteError}</p>}

            <div className="space-y-2 border-t border-border pt-3">
              <label className="flex items-center gap-2">
                <Checkbox checked={sendLink} onCheckedChange={(on) => setSendLink(on === true)} />
                Send a payment link on WhatsApp
              </label>
              {sendLink ? (
                <Textarea
                  rows={3}
                  aria-label="Message with the payment link"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Leave empty for the standard message with items, total and link"
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  You can send the link or record a payment later, on the order page.
                </p>
              )}
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={!!todo || pending}>
              {pending ? 'Creating…' : sendLink ? 'Create order and send link' : 'Create order'}
            </Button>
            {todo && <p className="text-center text-xs text-muted-foreground">{todo}</p>}
          </CardContent>
        </Card>
      </form>
    </>
  );
}

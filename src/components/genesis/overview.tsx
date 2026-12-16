'use client';

import Link from 'next/link';
import {
  Ban,
  CircleCheckBig,
  Clock,
  IndianRupee,
  PackageCheck,
  PackageOpen,
  ShoppingBag,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useGenesisQuery } from '@/hooks/use-genesis';
import { orderHref } from '@/lib/genesis/client';
import { ago, channelLabel, SOURCE_LABELS } from '@/lib/genesis/format';
import type { Dashboard } from '@/lib/genesis/types';
import { ErrorNote, PageHeader, Skeleton, StatusBadge } from './parts';

function Kpi({
  label,
  icon: Icon,
  value,
  hint,
  status,
}: {
  label: string;
  icon: LucideIcon;
  value: string | number;
  hint?: string;
  /** Order statuses to open; "" opens every order. Omit for a plain tile. */
  status?: string;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card-2 text-muted-foreground">
          <Icon className="size-4" aria-hidden />
        </span>
        {label}
      </div>
      <div className="mt-4 text-[28px] leading-none font-semibold tracking-tight text-foreground tabular-nums">
        {value}
      </div>
      {hint && <div className="mt-2 text-xs text-muted-foreground">{hint}</div>}
    </>
  );
  const surface = 'block h-full rounded-2xl bg-card p-5 shadow-card ring-1 ring-border';
  return status === undefined ? (
    <div className={surface}>{body}</div>
  ) : (
    <Link
      href={`/genesis/orders${status ? `?status=${status}` : ''}`}
      className={`${surface} transition-colors outline-none hover:bg-card-2 hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {body}
    </Link>
  );
}

export function Overview() {
  const { data, error, reload } = useGenesisQuery<Dashboard>('/dashboard', { refreshMs: 60_000 });
  if (!data) {
    if (error) return <ErrorNote message={error} onRetry={reload} />;
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-busy="true">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    );
  }
  const k = data.kpis;
  const most = Math.max(1, ...data.by_channel.map((c) => c.orders));

  return (
    <>
      <PageHeader title="Overview" subtitle="Orders from every channel" />
      {error && <ErrorNote message={error} onRetry={reload} />}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Kpi label="Sales, all time" icon={IndianRupee} value={k.sales.display} hint="Paid and in fulfilment" />
        <Kpi label="Orders today" icon={ShoppingBag} value={k.orders_today} hint={`${k.total_orders} in total`} status="" />
        <Kpi
          label="Awaiting payment"
          icon={Clock}
          value={k.awaiting_payment}
          status="AWAITING_PAYMENT,PAYMENT_VERIFICATION_PENDING"
        />
        <Kpi label="To process" icon={PackageOpen} value={k.to_process} status="PAID,ORDER_CONFIRMED,PROCESSING,PACKED" />
        <Kpi label="Ready to dispatch" icon={PackageCheck} value={k.ready_to_dispatch} status="READY_TO_DISPATCH" />
        <Kpi label="In shipping" icon={Truck} value={k.in_shipping} status="DISPATCHED,IN_TRANSIT,OUT_FOR_DELIVERY" />
        <Kpi label="Delivered" icon={CircleCheckBig} value={k.delivered} status="DELIVERED" />
        <Kpi label="Cancelled" icon={Ban} value={k.cancelled} hint={`${k.returns} returns`} status="CANCELLED" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-5">
        <Card className="self-start xl:col-span-2">
          <CardHeader>
            <CardTitle>Orders by channel</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {data.by_channel.length === 0 && <p className="text-muted-foreground">No orders yet.</p>}
            {data.by_channel.map((c) => (
              <div key={c.channel}>
                <div className="flex justify-between gap-3">
                  <span>{channelLabel(c.channel)}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {c.orders} · {c.sales.display}
                  </span>
                </div>
                <div className="mt-2 h-2.5 rounded-full bg-chart-2" aria-hidden>
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${(c.orders / most) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          <CardContent>
            {data.recent_activity.length === 0 && <p className="text-muted-foreground">Nothing yet.</p>}
            <ul className="-mx-2">
              {data.recent_activity.map((a, i) => (
                <li key={`${a.order_id}-${a.at}-${i}`}>
                  <Link
                    href={orderHref(a.order_id)}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2.5 hover:bg-muted/60"
                  >
                    <span className="font-medium text-primary tabular-nums">{a.order_id}</span>
                    <StatusBadge status={a.to_status} />
                    <span className="text-xs text-muted-foreground">
                      {SOURCE_LABELS[a.source] ?? a.source}
                      {a.actor ? ` · ${a.actor}` : ''}
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground">{ago(a.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

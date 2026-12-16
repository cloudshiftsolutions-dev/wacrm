'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { genesis } from '@/lib/genesis/client';
import { ago, dateTime } from '@/lib/genesis/format';
import type { Chat } from '@/lib/genesis/types';
import { ErrorNote, PageHeader, Skeleton, ToneBadge } from './parts';

type Tab = 'open' | 'resolved';

export function Chats() {
  const [tab, setTab] = useState<Tab>('open');
  const [phone, setPhone] = useState('');
  const { data, error, loading, reload } = useGenesisQuery<{ chats: Chat[]; paused_count: number }>(
    `/chats?status=${tab}`,
    { refreshMs: 30_000 }
  );
  const { run, pending } = useGenesisAction();
  // While the other tab loads, `data` still holds the previous tab's chats.
  const chats = data?.chats.filter((c) => c.status === tab) ?? [];

  const handBack = (id: string) =>
    run(async () => {
      const r = await genesis<{ released: boolean }>(`/chats/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        body: {},
      });
      toast.success(r.released ? 'Chat handed back to the agent' : 'Marked as handled');
      reload();
    });

  const unpause = () =>
    run(async () => {
      const r = await genesis<{ released: boolean }>('/chats/release', {
        method: 'POST',
        body: { phone: phone.trim() },
      });
      if (r.released) toast.success('The agent is replying to this customer again');
      else toast.info('This chat was not paused');
      setPhone('');
      reload();
    });

  return (
    <>
      <PageHeader
        title="Paused chats"
        subtitle="Customers the agent passed to a person. It stays silent until you hand the chat back."
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <TabsList>
            <TabsTrigger value="open" className="px-3">
              Needs a person
            </TabsTrigger>
            <TabsTrigger value="resolved" className="px-3">
              Handled
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (phone.trim()) void unpause();
          }}
        >
          <Input
            className="w-52"
            inputMode="tel"
            aria-label="Unpause a chat by phone number"
            placeholder="Unpause by phone number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={!phone.trim() || pending}>
            Unpause
          </Button>
        </form>
      </div>

      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && chats.length === 0 && <Skeleton className="h-28" />}
      {!loading && !error && chats.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {tab === 'open'
            ? 'No one is waiting. The agent is handling every chat.'
            : 'No chats have been handled yet.'}
        </p>
      )}
      <ul className="space-y-3">
        {chats.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-start justify-between gap-4 rounded-2xl bg-card p-5 text-sm shadow-card ring-1 ring-border"
          >
            <div className="min-w-0 flex-1 basis-72">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{c.customer.name || 'Customer'}</span>
                <span className="text-muted-foreground tabular-nums">{c.customer.phone}</span>
                {c.status === 'open' && (
                  <ToneBadge tone={c.paused ? 'warning' : 'good'}>
                    {c.paused ? 'Agent paused' : 'Agent replying'}
                  </ToneBadge>
                )}
              </div>
              <p className="mt-1">{c.reason_label}</p>
              {c.context && (
                <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 break-words whitespace-pre-wrap">
                  {c.context}
                </p>
              )}
              {c.cart && <p className="mt-2 text-muted-foreground">Cart: {c.cart}</p>}
              <p className="mt-2 text-xs text-muted-foreground">
                {c.status === 'open'
                  ? `Waiting since ${ago(c.created_at)}`
                  : `Handled ${dateTime(c.updated_at)}${c.resolved_by ? ` by ${c.resolved_by}` : ''}`}
              </p>
            </div>
            {c.status === 'open' && (
              <Button onClick={() => void handBack(c.id)} disabled={pending}>
                Hand back to agent
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

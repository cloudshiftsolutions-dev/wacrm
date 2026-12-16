'use client';

import { useState } from 'react';
import { ArrowLeft, MessageSquare, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { ChatOwnerSwitch } from '@/components/inbox/chat-owner-switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useGenesisAction, useGenesisQuery } from '@/hooks/use-genesis';
import { parseChatContext } from '@/lib/genesis/chat-context';
import { genesis } from '@/lib/genesis/client';
import { ago, dateTime } from '@/lib/genesis/format';
import type { Chat } from '@/lib/genesis/types';
import { cn } from '@/lib/utils';
import { ErrorNote, Skeleton, ToneBadge } from './parts';

type Tab = 'open' | 'resolved';

const nameOf = (c: Chat) => c.customer.name || c.customer.phone || 'Customer';

function Avatar({ chat, size }: { chat: Chat; size: 'list' | 'head' }) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary',
        size === 'list' ? 'h-11 w-11' : 'h-10 w-10'
      )}
    >
      {nameOf(chat).charAt(0).toUpperCase()}
    </div>
  );
}

/** Paused chats, laid out like the inbox: the list on the left, one chat on the right. */
export function Chats() {
  const [tab, setTab] = useState<Tab>('open');
  const [phone, setPhone] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, error, loading, reload } = useGenesisQuery<{ chats: Chat[]; paused_count: number }>(
    `/chats?status=${tab}`,
    { refreshMs: 30_000 }
  );
  const { run, pending } = useGenesisAction();
  // While the other tab loads, `data` still holds the previous tab's chats.
  const chats = data?.chats.filter((c) => c.status === tab) ?? [];
  const selected = chats.find((c) => c.id === selectedId) ?? null;

  const handBack = (id: string) =>
    run(async () => {
      const r = await genesis<{ released: boolean }>(`/chats/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        body: {},
      });
      toast.success(r.released ? 'Chat handed back to the agent' : 'Marked as handled');
      setSelectedId(null);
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
    <div className="flex h-[calc(100dvh-13rem)] min-h-[30rem] overflow-hidden rounded-2xl bg-card ring-1 ring-border">
      {/* The list. On a phone it gives way to the open chat. */}
      <div
        className={cn(
          'w-full flex-col border-border lg:flex lg:w-80 lg:shrink-0 lg:border-r',
          selected ? 'hidden' : 'flex'
        )}
      >
        <div className="space-y-3 border-b border-border p-3">
          <div>
            <h2 className="text-[15px] font-semibold text-foreground">Paused chats</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Customers the agent passed to a person.
            </p>
          </div>
          <Tabs
            value={tab}
            onValueChange={(v) => {
              setTab(v as Tab);
              setSelectedId(null);
            }}
          >
            <TabsList className="w-full">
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
              className="min-w-0 flex-1"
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

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {error && <ErrorNote message={error} onRetry={reload} />}
          {loading && chats.length === 0 && <Skeleton className="h-20" />}
          {!loading && !error && chats.length === 0 && (
            <p className="px-3 py-10 text-center text-sm text-muted-foreground">
              {tab === 'open'
                ? 'No one is waiting. The agent is handling every chat.'
                : 'No chats have been handled yet.'}
            </p>
          )}
          <ul className="space-y-0.5">
            {chats.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  aria-current={c.id === selectedId ? 'true' : undefined}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors',
                    c.id === selectedId ? 'bg-primary-soft' : 'hover:bg-muted/60'
                  )}
                >
                  <Avatar chat={c} size="list" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-foreground">{nameOf(c)}</span>
                      {c.status === 'open' && (
                        <span
                          className={cn(
                            'h-2 w-2 shrink-0 rounded-full',
                            c.paused ? 'bg-status-warning' : 'bg-status-good'
                          )}
                          title={c.paused ? 'Agent paused' : 'Agent replying'}
                        />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-end justify-between gap-2">
                      <p className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">
                        {c.reason_label}
                      </p>
                      <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                        {ago(c.status === 'open' ? c.created_at : c.updated_at)}
                      </span>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* The open chat. */}
      <div className={cn('min-w-0 flex-1 flex-col lg:flex', selected ? 'flex' : 'hidden')}>
        {selected ? (
          <ChatPane
            chat={selected}
            pending={pending}
            onBack={() => setSelectedId(null)}
            onHandBack={() => void handBack(selected.id)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <MessageSquare className="size-8 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">Pick a chat to see what the customer asked.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function ChatPane({
  chat: c,
  pending,
  onBack,
  onHandBack,
}: {
  chat: Chat;
  pending: boolean;
  onBack: () => void;
  onHandBack: () => void;
}) {
  const { said, notes, summary } = parseChatContext(c.context);
  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <Avatar chat={c} size="head" />
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold text-foreground">{nameOf(c)}</h2>
            <p className="truncate text-xs text-muted-foreground tabular-nums">{c.customer.phone}</p>
          </div>
          {c.status === 'open' && (
            <span className="hidden sm:block">
              <ToneBadge tone={c.paused ? 'warning' : 'good'}>
                {c.paused ? 'Agent paused' : 'Agent replying'}
              </ToneBadge>
            </span>
          )}
        </div>
        <ChatOwnerSwitch phone={c.customer.phone} />
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-muted/30 px-4 py-5 sm:px-6">
        <p className="mx-auto w-fit max-w-full rounded-lg bg-card px-3 py-1.5 text-center text-xs text-muted-foreground">
          {c.reason_label}
        </p>
        {notes.map((note) => (
          <p
            key={note}
            className="mx-auto w-fit max-w-full rounded-lg bg-card px-3 py-1.5 text-center text-xs break-words text-muted-foreground"
          >
            {note}
          </p>
        ))}
        {said.map((text, i) => (
          <p
            key={`${i}-${text}`}
            className="w-fit max-w-[78%] rounded-2xl rounded-bl-md bg-bubble-in px-3.5 py-2 text-sm break-words whitespace-pre-wrap text-foreground"
          >
            {text}
          </p>
        ))}
        {summary && (
          <div className="rounded-xl bg-card px-4 py-3 text-sm">
            <p className="text-xs font-medium text-muted-foreground">Summary so far</p>
            <p className="mt-1 break-words whitespace-pre-wrap text-foreground">{summary}</p>
          </div>
        )}
        {said.length === 0 && !summary && notes.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Genesis kept no messages for this chat.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1 basis-60 text-sm">
          {c.cart && (
            <p className="flex items-start gap-2 text-foreground">
              <ShoppingCart className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="break-words">{c.cart}</span>
            </p>
          )}
          <p className={cn('text-xs text-muted-foreground', c.cart && 'mt-1')}>
            {c.status === 'open'
              ? `Waiting since ${ago(c.created_at)}`
              : `Handled ${dateTime(c.updated_at)}${c.resolved_by ? ` by ${c.resolved_by}` : ''}`}
          </p>
        </div>
        {c.status === 'open' && (
          <Button onClick={onHandBack} disabled={pending}>
            Hand back to agent
          </Button>
        )}
      </div>
    </>
  );
}
